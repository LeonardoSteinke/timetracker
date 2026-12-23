import express from 'express';
import { z } from 'zod';
import db from '../db.js';
import { requireAuth } from '../auth.js';
import { comTrabalho } from '../jobs.js';
import { isDateKey, localDateKey, isoFromLocal, truncMinute, shortBreakAround } from '../time.js';
import { getSettings, rangeSummaries, totalBalance, addDays } from '../summary.js';
import { normalizeDay } from '../normalize.js';

const router = express.Router();
router.use(requireAuth);

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Data+hora locais (edição manual de dias passados) ou ISO direto. */
const tsSchema = z
  .string()
  .datetime()
  .refine((v) => isDateKey(v.slice(0, 10)), 'data inválida');

const localTimeFields = {
  date: z.string().refine(isDateKey).optional(),
  time: z.string().regex(TIME_RE).optional(),
};

/** Resolve o instante ISO a partir de `ts` ou do par `date`+`time` locais. */
function resolveTs(data, timezone) {
  const iso = data.date && data.time ? isoFromLocal(data.date, data.time, timezone) : data.ts || null;
  // sempre no minuto cheio: o app mostra 'HH:MM' e a conta tem que bater com isso
  return iso ? truncMinute(iso) : null;
}

/** Pontos de um trabalho num dia local (para simular o dia antes de gravar). */
function punchesOfDay(userId, jobId, dateKey, timezone) {
  return db
    .prepare('SELECT id, ts FROM punches WHERE user_id = ? AND job_id = ? AND ts >= ? AND ts < ? ORDER BY ts, id')
    .all(userId, jobId, addDays(dateKey, -1) + 'T00:00:00.000Z', addDays(dateKey, 2) + 'T00:00:00.000Z')
    .filter((p) => localDateKey(p.ts, timezone) === dateKey);
}

/**
 * Recusa (409) um ponto que deixaria um intervalo menor que o mínimo — a menos
 * que venha `force`, que é o "registrar assim mesmo" do aviso na tela. A
 * checagem roda sobre o dia simulado, antes de gravar, para não precisar
 * desfazer nada.
 */
function shortBreakBlock(res, userId, ts, settings, force, ignoreId = null) {
  const minimo = settings.min_break_minutes;
  if (force || !minimo) return false;
  const { timezone } = settings;
  const dia = punchesOfDay(userId, settings.job_id, localDateKey(ts, timezone), timezone).filter((p) => p.id !== ignoreId);
  const min = shortBreakAround([...dia, { ts }], ts, minimo);
  if (min == null) return false;
  res.status(409).json({
    code: 'short_break',
    breakMinutes: min,
    minBreakMinutes: minimo,
    error: `Intervalo de ${min} min — o mínimo é ${minimo} min.`,
  });
  return true;
}

/** Estado atual + resumo do dia (para o Dashboard "Hoje"). */
router.get('/today', comTrabalho, (req, res) => {
  const settings = getSettings(req.user.id, undefined, req.job.id);
  const nowIso = new Date().toISOString();
  const todayKey = localDateKey(nowIso, settings.timezone);
  const [day] = rangeSummaries(req.user.id, todayKey, todayKey, settings, nowIso);
  const total = totalBalance(req.user.id, settings, nowIso);
  res.json({
    today: day,
    totalBalance: total.totalBalance,
    now: nowIso,
    timezone: settings.timezone,
    // o app precisa do mínimo para avisar do intervalo curto mesmo offline
    minBreakMinutes: settings.min_break_minutes,
    // se a previsão de saída deve somar o intervalo mínimo ainda não cumprido
    predictMinBreak: !!settings.predict_min_break,
  });
});

/**
 * Registra um ponto no instante atual, num ISO informado ou em data+hora
 * locais. O tipo não vem do cliente: entrada e saída se alternam pela ordem dos
 * horários do dia, então quem decide é a `normalizeDay`.
 *
 * `clientId` (opcional) vem da fila offline do app: reenviar o mesmo ponto
 * devolve o registro já gravado em vez de duplicá-lo.
 */
router.post('/', comTrabalho, (req, res) => {
  const schema = z.object({
    ts: tsSchema.optional(),
    note: z.string().max(200).optional(),
    clientId: z.string().min(8).max(64).optional(),
    force: z.boolean().optional(),
    ...localTimeFields,
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });

  const clientId = parsed.data.clientId || null;
  if (clientId) {
    const existente = db
      .prepare('SELECT id, ts, kind FROM punches WHERE user_id = ? AND client_id = ?')
      .get(req.user.id, clientId);
    if (existente) return res.json({ ...existente, duplicate: true });
  }

  const settings = getSettings(req.user.id, undefined, req.job.id);
  const ts = resolveTs(parsed.data, settings.timezone) || truncMinute(new Date().toISOString());
  if (shortBreakBlock(res, req.user.id, ts, settings, parsed.data.force)) return;

  const info = db
    .prepare("INSERT INTO punches (user_id, job_id, ts, kind, note, client_id) VALUES (?,?,?,'clock_in',?,?)")
    .run(req.user.id, req.job.id, ts, parsed.data.note || null, clientId);

  normalizeDay(req.user.id, localDateKey(ts, settings.timezone), settings.timezone);
  const { kind } = db.prepare('SELECT kind FROM punches WHERE id = ?').get(info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid, ts, kind });
});

/** Edita o horário ou a observação de um ponto; o tipo se ajusta sozinho. */
router.patch('/:id', (req, res) => {
  const schema = z.object({
    ts: tsSchema.optional(),
    note: z.string().max(200).nullable().optional(),
    force: z.boolean().optional(),
    ...localTimeFields,
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });

  const row = db.prepare('SELECT * FROM punches WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'não encontrado' });

  const settings = getSettings(req.user.id, undefined, row.job_id);
  const ts = resolveTs(parsed.data, settings.timezone) ?? row.ts;
  if (ts !== row.ts && shortBreakBlock(res, req.user.id, ts, settings, parsed.data.force, row.id)) return;

  // `note` distingue ausente (mantém) de null (limpa) — por isso não usa COALESCE
  const note = 'note' in parsed.data ? parsed.data.note : row.note;
  db.prepare('UPDATE punches SET ts = ?, note = ? WHERE id = ?').run(ts, note, row.id);

  // mover o ponto pode desarrumar tanto o dia de origem quanto o de destino
  const antes = localDateKey(row.ts, settings.timezone);
  const depois = localDateKey(ts, settings.timezone);
  normalizeDay(req.user.id, depois, settings.timezone);
  if (antes !== depois) normalizeDay(req.user.id, antes, settings.timezone);
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT ts FROM punches WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'não encontrado' });

  db.prepare('DELETE FROM punches WHERE id = ?').run(req.params.id);
  const settings = getSettings(req.user.id);
  normalizeDay(req.user.id, localDateKey(row.ts, settings.timezone), settings.timezone);
  res.json({ ok: true });
});

export default router;
