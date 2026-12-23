import express from 'express';
import { z } from 'zod';
import db, { DEFAULT_MIN_BREAK, SCHEDULE_BASE } from '../db.js';
import { requireAuth } from '../auth.js';
import { comTrabalho } from '../jobs.js';
import { activeWindow, getSettings } from '../summary.js';
import { isDateKey } from '../time.js';

const router = express.Router();
router.use(requireAuth, comTrabalho);

/**
 * Configurações e, junto, o primeiro dia que conta no banco de horas
 * (`active_since`, null sem nenhum ponto): a tela de jornada usa para dizer
 * quantos dias já contados uma edição vai recalcular.
 */
function resposta(userId, jobId) {
  const settings = getSettings(userId, undefined, jobId);
  const { start } = activeWindow(userId, settings, new Date().toISOString());
  return { ...settings, active_since: start };
}

router.get('/', (req, res) => {
  res.json(resposta(req.user.id, req.job.id));
});

/** Fuso que o Intl aceita — um valor inválido quebraria todo cálculo de data. */
function fusoValido(tz) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Liga/desliga como o SQLite guarda: 0 ou 1. */
const liga = z.union([z.literal(0), z.literal(1)]);

/** Data de início de uma versão da jornada: um dia real ou "desde o início". */
const scheduleFrom = z.string().refine((v) => v === SCHEDULE_BASE || isDateKey(v), 'data inválida');

const daySchema = z.object({
  expected: z.number().int().min(0).max(1440),
  break: z.number().int().min(0).max(1440),
});

router.put('/', (req, res) => {
  const schema = z.object({
    tolerance_minutes: z.number().int().min(0).max(240),
    timezone: z.string().min(1).max(64).refine(fusoValido, 'fuso horário inválido'),
    week_start: z.union([z.literal(0), z.literal(1)]),
    // 0 = sem checagem de intervalo mínimo
    min_break_minutes: z.number().int().min(0).max(480).optional(),
    // Considera o intervalo mínimo ainda não cumprido na previsão de saída.
    predict_min_break: liga.optional(),
    // Avisos push. Opcionais e no mesmo 0/1 que o GET devolve, para o app poder
    // reenviar o objeto inteiro que recebeu.
    notify_end_of_day: liga.optional(),
    notify_end_lead_minutes: z.number().int().min(0).max(120).optional(),
    notify_break_done: liga.optional(),
    schedule: z.record(z.string(), daySchema),
    // A partir de quando `schedule` vale. Ausente = a versão que vale hoje
    // (clientes antigos, que reenviam o objeto inteiro sem esse campo).
    schedule_from: scheduleFrom.optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });

  const { tolerance_minutes, timezone, week_start, schedule } = parsed.data;
  const minBreak = parsed.data.min_break_minutes ?? DEFAULT_MIN_BREAK;
  // Campo ausente mantém o que já estava salvo.
  const atual = getSettings(req.user.id, undefined, req.job.id);
  const manter = (v, antes) => (v === undefined ? (antes ? 1 : 0) : v);

  // A jornada "desde o início" mora em settings.schedule; qualquer outra data é
  // uma mudança em schedule_versions, e os dias antes dela ficam como estavam.
  const from = parsed.data.schedule_from ?? atual.schedule_from;
  const base = from === SCHEDULE_BASE ? schedule : atual.schedules[0].schedule;

  const gravar = db.transaction(() => {
    db.prepare(
      `INSERT INTO settings (user_id, tolerance_minutes, timezone, week_start, min_break_minutes,
                             predict_min_break, notify_end_of_day, notify_end_lead_minutes,
                             notify_break_done, schedule)
       VALUES (@uid, @tol, @tz, @ws, @minb, @predb, @nEnd, @nLead, @nBreak, @sch)
       ON CONFLICT(user_id) DO UPDATE SET
         timezone = @tz, week_start = @ws, predict_min_break = @predb, notify_end_of_day = @nEnd,
         notify_end_lead_minutes = @nLead, notify_break_done = @nBreak`
    ).run({
      uid: req.user.id,
      tol: tolerance_minutes,
      tz: timezone,
      ws: week_start,
      minb: minBreak,
      predb: manter(parsed.data.predict_min_break, atual.predict_min_break),
      nEnd: manter(parsed.data.notify_end_of_day, atual.notify_end_of_day),
      nLead: parsed.data.notify_end_lead_minutes ?? atual.notify_end_lead_minutes,
      nBreak: manter(parsed.data.notify_break_done, atual.notify_break_done),
      sch: JSON.stringify(base),
    });
    db.prepare('UPDATE jobs SET tolerance_minutes = ?, min_break_minutes = ?, schedule = ? WHERE id = ?')
      .run(tolerance_minutes, minBreak, JSON.stringify(base), req.job.id);
    if (from !== SCHEDULE_BASE) {
      db.prepare(
        `INSERT INTO schedule_versions (user_id, job_id, effective_from, schedule) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, job_id, effective_from) DO UPDATE SET schedule = excluded.schedule`
      ).run(req.user.id, req.job.id, from, JSON.stringify(schedule));
    }
  });
  gravar();
  res.json(resposta(req.user.id, req.job.id));
});

/** Desfaz uma mudança de jornada: os dias dela voltam a seguir a anterior. */
router.delete('/schedules/:from', (req, res) => {
  const { from } = req.params;
  if (from === SCHEDULE_BASE) return res.status(400).json({ error: 'a jornada inicial não pode ser removida' });
  if (!isDateKey(from)) return res.status(400).json({ error: 'data inválida' });
  const info = db
    .prepare('DELETE FROM schedule_versions WHERE user_id = ? AND job_id = ? AND effective_from = ?')
    .run(req.user.id, req.job.id, from);
  if (info.changes === 0) return res.status(404).json({ error: 'não encontrado' });
  res.json(resposta(req.user.id, req.job.id));
});

export default router;
