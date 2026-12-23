import db, { DEFAULT_SCHEDULE, DEFAULT_MIN_BREAK, DEFAULT_TOLERANCE, NOTIFY_DEFAULTS, SCHEDULE_BASE } from './db.js';
import { localDateKey, weekdayOf, computeDay, dayBalance } from './time.js';
import { trabalho } from './jobs.js';

function parseSchedule(json) {
  try {
    return JSON.parse(json);
  } catch {
    return DEFAULT_SCHEDULE;
  }
}

/**
 * Carrega e normaliza as configurações do usuário.
 *
 * `schedules` é o histórico da jornada em ordem de data: a primeira entrada é a
 * de sempre (`SCHEDULE_BASE`) e cada uma vale até a seguinte começar. Os campos
 * `schedule`/`schedule_from` são a versão que vale hoje — é o que a tela edita
 * e o que o modo offline usa.
 */
export function getSettings(userId, nowIso = new Date().toISOString(), jobId = null) {
  const row = db.prepare('SELECT * FROM settings WHERE user_id = ?').get(userId);
  const base = row
    ? { ...row }
    : {
        tolerance_minutes: DEFAULT_TOLERANCE,
        timezone: process.env.TZ || 'America/Sao_Paulo',
        week_start: 1,
        min_break_minutes: DEFAULT_MIN_BREAK,
        predict_min_break: 1,
        ...NOTIFY_DEFAULTS,
      };
  // jornada, tolerância e intervalo são do trabalho; o resto é da conta
  const job = trabalho(userId, jobId);
  base.job_id = job.id;
  base.tolerance_minutes = job.tolerance_minutes;
  base.min_break_minutes = job.min_break_minutes;
  const mudancas = db
    .prepare('SELECT effective_from, schedule FROM schedule_versions WHERE user_id = ? AND job_id = ? AND effective_from > ? ORDER BY effective_from')
    .all(userId, job.id, SCHEDULE_BASE)
    .map((v) => ({ effective_from: v.effective_from, schedule: parseSchedule(v.schedule) }));
  const schedules = [
    { effective_from: SCHEDULE_BASE, schedule: parseSchedule(job.schedule) },
    ...mudancas,
  ];
  const settings = { ...base, schedules };
  const vigente = scheduleVersionOn(settings, localDateKey(nowIso, settings.timezone));
  return { ...settings, schedule: vigente.schedule, schedule_from: vigente.effective_from };
}

/** Versão da jornada que vale na data (a última que começou até ela). */
export function scheduleVersionOn(settings, dateKey) {
  let atual = settings.schedules[0];
  for (const v of settings.schedules) {
    if (v.effective_from <= dateKey) atual = v;
    else break;
  }
  return atual;
}

/** Minutos previstos pela jornada semanal num dia, sem considerar exceções. */
export function scheduledFor(dateKey, settings) {
  const { schedule } = scheduleVersionOn(settings, dateKey);
  const wd = weekdayOf(dateKey);
  const day = schedule[wd] || schedule[String(wd)] || { expected: 0 };
  return day.expected || 0;
}

/**
 * Previsto do dia considerando exceções. Feriado/férias/atestado/folga zeram a
 * jornada; 'custom' define os minutos à mão.
 */
function expectedFor(dateKey, settings, override) {
  if (!override) return scheduledFor(dateKey, settings);
  if (override.kind === 'custom') return override.expected ?? scheduledFor(dateKey, settings);
  return 0;
}

/** Exceções do usuário entre duas datas, indexadas por 'YYYY-MM-DD'. */
export function overridesInRange(userId, jobId, fromKey, toKey) {
  const rows = db
    .prepare('SELECT date, kind, expected, note FROM day_overrides WHERE user_id = ? AND job_id = ? AND date BETWEEN ? AND ?')
    .all(userId, jobId, fromKey, toKey);
  return new Map(rows.map((r) => [r.date, r]));
}

/** Adiciona/subtrai dias de uma chave 'YYYY-MM-DD' (UTC-safe). */
export function addDays(dateKey, n) {
  const d = new Date(dateKey + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Janela em que o banco de horas realmente conta: do primeiro ponto batido até
 * hoje. Antes disso não havia registro; depois, o dia ainda não aconteceu — em
 * nenhum dos dois casos faz sentido gerar saldo negativo.
 */
export function activeWindow(userId, settings, nowIso) {
  const first = db.prepare('SELECT MIN(ts) AS m FROM punches WHERE user_id = ? AND job_id = ?').get(userId, settings.job_id);
  return {
    start: first?.m ? localDateKey(first.m, settings.timezone) : null,
    end: localDateKey(nowIso, settings.timezone),
  };
}

/**
 * Agrupa os punches do usuário por dia local e devolve o resumo de cada dia
 * entre fromKey e toKey (inclusive). Sessão aberta do dia atual conta até agora.
 * Dias fora da janela ativa vêm com `counted: false` e saldo/previsto zerados.
 */
export function rangeSummaries(userId, fromKey, toKey, settings, nowIso) {
  // janela UTC com folga de 1 dia em cada ponta (cobre diferença de fuso)
  const fromIso = addDays(fromKey, -1) + 'T00:00:00.000Z';
  const toIso = addDays(toKey, 2) + 'T00:00:00.000Z';
  const rows = db
    .prepare('SELECT id, ts, kind, note FROM punches WHERE user_id = ? AND job_id = ? AND ts >= ? AND ts < ? ORDER BY ts')
    .all(userId, settings.job_id, fromIso, toIso);

  const byDay = new Map();
  for (const p of rows) {
    const key = localDateKey(p.ts, settings.timezone);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(p);
  }

  const overrides = overridesInRange(userId, settings.job_id, fromKey, toKey);
  const todayKey = localDateKey(nowIso, settings.timezone);
  const win = activeWindow(userId, settings, nowIso);
  // dias em que uma jornada nova começa, para a tela poder marcar a troca
  const inicios = new Set((settings.schedules || []).slice(1).map((v) => v.effective_from));
  const days = [];
  for (let key = fromKey; key <= toKey; key = addDays(key, 1)) {
    const punches = byDay.get(key) || [];
    const isToday = key === todayKey;
    const c = computeDay(punches, isToday ? nowIso : null);
    const override = overrides.get(key) || null;
    // fora da janela ativa o dia é só informativo: não cobra jornada nem gera saldo
    const counted = win.start != null && key >= win.start && key <= win.end;
    const expected = counted ? expectedFor(key, settings, override) : 0;
    const bal = counted
      ? dayBalance(c.workedMinutes, expected, settings.tolerance_minutes)
      : { raw: 0, effective: 0 };
    days.push({
      date: key,
      weekday: weekdayOf(key),
      workedMinutes: c.workedMinutes,
      breakMinutes: c.breakMinutes,
      expectedMinutes: expected,
      remainingMinutes: Math.max(0, expected - c.workedMinutes),
      balance: bal.effective,
      rawBalance: bal.raw,
      counted,
      open: c.open,
      state: c.state,
      override,
      // previsto pela jornada nova que começa neste dia (null = não começa nenhuma)
      scheduleStart: inicios.has(key) ? scheduledFor(key, settings) : null,
      punches,
    });
  }
  return days;
}

/**
 * Saldo total acumulado do banco de horas, do primeiro ponto até hoje.
 * Todo dia com jornada prevista entra na conta mesmo sem ponto; uma ocorrência
 * (feriado, férias, atestado, folga ou jornada especial) altera esse previsto.
 */
export function totalBalance(userId, settings, nowIso) {
  const win = activeWindow(userId, settings, nowIso);
  if (!win.start) return { totalBalance: 0, days: 0 };
  const days = rangeSummaries(userId, win.start, win.end, settings, nowIso);
  let total = 0;
  for (const d of days) total += d.balance;
  return { totalBalance: total, days: days.filter((d) => d.counted).length };
}
