import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'timetracker-test-'));
process.env.DATA_DIR = testDir;
process.env.JWT_SECRET = 'test-secret-123456789';

const { default: db, DEFAULT_SCHEDULE } = await import('../db.js');
const {
  computeDay,
  dayBalance,
  isDateKey,
  isoFromLocal,
  localDateKey,
  remainingWithBreak,
  shortBreakAround,
} = await import('../time.js');
const { normalizeDay } = await import('../normalize.js');
const { getSettings, rangeSummaries, totalBalance } = await import('../summary.js');
const { BACKUP_DIR, listBackups, runDailyBackup } = await import('../backup.js');
const { agoraEmSegundos, novaVersaoSenha, sessionIsCurrent } = await import('../auth.js');
const { canAdminResetPassword } = await import('../routes/admin.js');
const { gatilhos } = await import('../notify.js');

after(async () => {
  db.close();
  await fs.rm(testDir, { recursive: true, force: true });
});

test('calcula trabalho, intervalo e sessão aberta', () => {
  const punches = [
    { ts: '2026-08-03T12:00:00.000Z' },
    { ts: '2026-08-03T16:00:00.000Z' },
    { ts: '2026-08-03T16:30:00.000Z' },
    { ts: '2026-08-03T20:30:00.000Z' },
  ];
  assert.deepEqual(computeDay(punches), {
    workedMinutes: 480,
    breakMinutes: 30,
    open: false,
    state: 'off',
  });
  assert.equal(computeDay(punches.slice(0, 3), '2026-08-03T17:00:00.000Z').workedMinutes, 270);
});

test('aplica tolerância e intervalo mínimo nas bordas', () => {
  assert.deepEqual(dayBalance(475, 480, 10), { raw: -5, effective: 0 });
  assert.deepEqual(dayBalance(469, 480, 10), { raw: -11, effective: -11 });
  assert.equal(remainingWithBreak(240, 480, 10, 30, true), 260);
  assert.equal(remainingWithBreak(240, 480, 10, 30, false), 240);
  assert.equal(
    shortBreakAround(
      [
        { ts: '2026-08-03T12:00:00.000Z' },
        { ts: '2026-08-03T16:00:00.000Z' },
        { ts: '2026-08-03T16:20:00.000Z' },
      ],
      '2026-08-03T16:20:00.000Z',
      30
    ),
    20
  );
});

test('converte data local e UTC no fuso configurado', () => {
  const iso = isoFromLocal('2026-08-03', '09:15', 'America/Sao_Paulo');
  assert.equal(iso, '2026-08-03T12:15:00.000Z');
  assert.equal(localDateKey(iso, 'America/Sao_Paulo'), '2026-08-03');
});

test('normaliza pontos retroativos alternando entrada e saída', () => {
  const userId = db.prepare("INSERT INTO users (name, username, password_hash) VALUES ('Teste','teste','x')").run().lastInsertRowid;
  db.prepare('INSERT INTO settings (user_id, schedule) VALUES (?, ?)').run(userId, JSON.stringify(DEFAULT_SCHEDULE));
  const insert = db.prepare("INSERT INTO punches (user_id, ts, kind) VALUES (?, ?, 'clock_in')");
  insert.run(userId, '2026-08-03T15:00:00.000Z');
  insert.run(userId, '2026-08-03T12:00:00.000Z');
  insert.run(userId, '2026-08-03T13:00:00.000Z');

  normalizeDay(userId, '2026-08-03', 'America/Sao_Paulo');
  const kinds = db.prepare('SELECT kind FROM punches WHERE user_id = ? ORDER BY ts').all(userId).map((p) => p.kind);
  assert.deepEqual(kinds, ['clock_in', 'clock_out', 'clock_in']);

  const [summary] = rangeSummaries(
    userId,
    '2026-08-03',
    '2026-08-03',
    getSettings(userId),
    '2026-08-03T16:00:00.000Z'
  );
  assert.equal(summary.workedMinutes, 120);
  assert.equal(summary.breakMinutes, 120);
  assert.equal(summary.open, true);
});

test('índice client_id impede duplicação da fila offline', () => {
  const userId = db.prepare('SELECT id FROM users WHERE username = ?').get('teste').id;
  const insert = db.prepare(
    "INSERT INTO punches (user_id, ts, kind, client_id) VALUES (?, ?, 'clock_in', ?)"
  );
  insert.run(userId, '2026-08-04T12:00:00.000Z', 'offline-client-1');
  assert.throws(
    () => insert.run(userId, '2026-08-04T13:00:00.000Z', 'offline-client-1'),
    /UNIQUE constraint failed/
  );
});

test('saldo total desconta jornada sem pontos e respeita ocorrências', () => {
  const userId = db.prepare("INSERT INTO users (name, username, password_hash) VALUES ('Saldo','saldo','x')").run().lastInsertRowid;
  const schedule = Object.fromEntries(Array.from({ length: 7 }, (_, day) => [day, { expected: 60, break: 0 }]));
  db.prepare('INSERT INTO settings (user_id, tolerance_minutes, schedule) VALUES (?, 0, ?)')
    .run(userId, JSON.stringify(schedule));
  const insert = db.prepare("INSERT INTO punches (user_id, ts, kind) VALUES (?, ?, 'clock_in')");
  insert.run(userId, '2026-08-03T12:00:00.000Z');
  insert.run(userId, '2026-08-03T13:00:00.000Z');
  db.prepare("INSERT INTO day_overrides (user_id, date, kind) VALUES (?, '2026-08-05', 'holiday')").run(userId);

  const result = totalBalance(userId, getSettings(userId), '2026-08-05T15:00:00.000Z');
  assert.equal(result.totalBalance, -60); // segunda zerada, terça ausente, quarta feriado
  assert.equal(result.days, 3);
});

test('mudança de jornada só vale a partir da data e não mexe no histórico', () => {
  const userId = db.prepare("INSERT INTO users (name, username, password_hash) VALUES ('Escala','escala','x')").run().lastInsertRowid;
  const semana = (min) => Object.fromEntries(Array.from({ length: 7 }, (_, d) => [d, { expected: d >= 1 && d <= 5 ? min : 0, break: 60 }]));
  db.prepare('INSERT INTO settings (user_id, tolerance_minutes, schedule) VALUES (?, 0, ?)')
    .run(userId, JSON.stringify(semana(528)));
  const insert = db.prepare("INSERT INTO punches (user_id, ts, kind) VALUES (?, ?, 'clock_in')");
  // seg 14/12 e ter 15/12 (44h); qua 16/12 e qui 17/12 (42h); sex 18/12 (40h); 8h cravadas por dia
  for (const dia of ['14', '15', '16', '17', '18']) {
    insert.run(userId, `2026-12-${dia}T11:00:00.000Z`);
    insert.run(userId, `2026-12-${dia}T19:00:00.000Z`);
  }
  const agora = '2026-12-18T22:00:00.000Z';
  const antes = totalBalance(userId, getSettings(userId, agora), agora).totalBalance;
  assert.equal(antes, 5 * (480 - 528));

  const versao = db.prepare('INSERT INTO schedule_versions (user_id, effective_from, schedule) VALUES (?, ?, ?)');
  versao.run(userId, '2026-12-16', JSON.stringify(semana(504)));
  versao.run(userId, '2026-12-18', JSON.stringify(semana(480)));

  const settings = getSettings(userId, agora);
  assert.equal(settings.schedule_from, '2026-12-18');
  assert.deepEqual(settings.schedules.map((v) => v.effective_from), ['0000-01-01', '2026-12-16', '2026-12-18']);
  assert.equal(getSettings(userId, '2026-12-15T12:00:00.000Z').schedule_from, '0000-01-01');

  const dias = rangeSummaries(userId, '2026-12-14', '2026-12-18', settings, agora);
  assert.deepEqual(dias.map((d) => d.expectedMinutes), [528, 528, 504, 504, 480]);
  assert.deepEqual(dias.map((d) => d.scheduleStart), [null, null, 504, null, 480]);
  assert.equal(totalBalance(userId, settings, agora).totalBalance, 2 * -48 + 2 * -24 + 0);
});

test('backup é consistente e conserva somente os três dias mais recentes', async () => {
  for (const day of ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04']) {
    const result = await runDailyBackup(new Date(`${day}T12:00:00.000Z`));
    assert.equal(result.created, true);
  }
  assert.deepEqual(await listBackups(), [
    'timetracker-2026-08-04.db',
    'timetracker-2026-08-03.db',
    'timetracker-2026-08-02.db',
  ]);
  const newest = path.join(BACKUP_DIR, 'timetracker-2026-08-04.db');
  assert.ok((await fs.stat(newest)).size > 0);
});

test('reset administrativo invalida até sessão emitida no mesmo segundo', () => {
  const user = { password_changed_at: 100 };
  assert.equal(sessionIsCurrent({ iat: 100 }, user), false);
  assert.equal(sessionIsCurrent({ iat: 101 }, user), true);
  assert.equal(sessionIsCurrent({ iat: 100, pwd: 100 }, user), true);
  assert.equal(sessionIsCurrent({ iat: 101, pwd: 99 }, user), false);

  const futureVersion = agoraEmSegundos() + 10;
  assert.equal(novaVersaoSenha(futureVersion), futureVersion + 1);
});

test('painel admin recusa redefinição da própria senha', () => {
  assert.equal(canAdminResetPassword(7, 7), false);
  assert.equal(canAdminResetPassword(7, 8), true);
});

test('validação rejeita datas inexistentes', () => {
  assert.equal(isDateKey('2026-02-28'), true);
  assert.equal(isDateKey('2024-02-29'), true);
  assert.equal(isDateKey('2026-02-29'), false);
  assert.equal(isDateKey('2026-02-31'), false);
  assert.equal(isDateKey('2026-13-01'), false);
});

test('aviso de intervalo só sai uma vez por dia, no primeiro que atinge o mínimo', () => {
  const userId = db.prepare("INSERT INTO users (name, username, password_hash) VALUES ('Aviso','aviso','x')").run().lastInsertRowid;
  const schedule = Object.fromEntries(Array.from({ length: 7 }, (_, day) => [day, { expected: 480, break: 30 }]));
  db.prepare('INSERT INTO settings (user_id, min_break_minutes, schedule) VALUES (?, 30, ?)')
    .run(userId, JSON.stringify(schedule));
  const insert = db.prepare("INSERT INTO punches (user_id, ts, kind) VALUES (?, ?, 'clock_in')");
  insert.run(userId, '2026-08-03T12:00:00.000Z');
  insert.run(userId, '2026-08-03T15:00:00.000Z'); // almoço de 30 min
  insert.run(userId, '2026-08-03T15:30:00.000Z');
  insert.run(userId, '2026-08-03T17:00:00.000Z'); // segunda saída, em andamento

  const intervalo = (nowIso) => gatilhos(userId, nowIso).filter((a) => a.kind === 'break_done');
  // a segunda saída já passou dos 30 min, mas o mínimo do dia estava cumprido
  assert.deepEqual(intervalo('2026-08-03T17:40:00.000Z').map((a) => a.key), ['2026-08-03T15:00:00.000Z']);

  // sem o almoço longo, a segunda saída é a que cumpre o mínimo
  db.prepare("UPDATE punches SET ts = '2026-08-03T15:10:00.000Z' WHERE user_id = ? AND ts = '2026-08-03T15:30:00.000Z'").run(userId);
  assert.deepEqual(intervalo('2026-08-03T17:40:00.000Z').map((a) => a.key), ['2026-08-03T17:00:00.000Z']);
});
