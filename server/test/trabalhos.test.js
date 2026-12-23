import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const SERVIDOR = fileURLToPath(new URL('../index.js', import.meta.url));
const AGORA = '2026-08-05T15:00:00.000Z';

const pasta = () => fs.mkdtemp(path.join(os.tmpdir(), 'tt-job-'));

/** Banco como era antes dos trabalhos. */
function bancoAntigo(dir) {
  const db = new Database(path.join(dir, 'timetracker.db'));
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE settings (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      tolerance_minutes INTEGER NOT NULL DEFAULT 10, timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
      week_start INTEGER NOT NULL DEFAULT 1, min_break_minutes INTEGER NOT NULL DEFAULT 30, schedule TEXT NOT NULL);
    CREATE TABLE punches (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ts TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE day_overrides (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL,
      kind TEXT NOT NULL, expected INTEGER, note TEXT, PRIMARY KEY (user_id, date));
    CREATE TABLE schedule_versions (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      effective_from TEXT NOT NULL, schedule TEXT NOT NULL, PRIMARY KEY (user_id, effective_from));
  `);
  const dia = (h) => JSON.stringify(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { expected: d % 6 ? h : 0, break: 0 }])));
  db.prepare("INSERT INTO users (name, username, password_hash) VALUES ('A','a','x')").run();
  db.prepare('INSERT INTO settings (user_id, tolerance_minutes, min_break_minutes, schedule) VALUES (1, 0, 45, ?)').run(dia(480));
  db.prepare("INSERT INTO schedule_versions VALUES (1, '2026-08-04', ?)").run(dia(360));
  db.prepare("INSERT INTO day_overrides VALUES (1, '2026-08-05', 'holiday', NULL, NULL)").run();
  for (const ts of ['2026-08-03T12:00:00.000Z', '2026-08-03T21:00:00.000Z', '2026-08-04T12:00:00.000Z', '2026-08-04T16:00:00.000Z']) {
    db.prepare("INSERT INTO punches (user_id, ts, kind) VALUES (1, ?, 'clock_in')").run(ts);
  }
  db.close();
}

test('banco antigo vira um trabalho só, com o mesmo saldo e uma cópia de antes', async (t) => {
  const dir = await pasta();
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  bancoAntigo(dir);
  const codigo = `
    const { default: db } = await import('./db.js');
    const { getSettings, totalBalance } = await import('./summary.js');
    const s = getSettings(1, '${AGORA}');
    console.log(JSON.stringify({
      saldo: totalBalance(1, s, '${AGORA}').totalBalance,
      tolerancia: s.tolerance_minutes, intervalo: s.min_break_minutes, mudancas: s.schedules.length,
      jobs: db.prepare('SELECT COUNT(*) n FROM jobs').get().n,
      soltos: db.prepare('SELECT COUNT(*) n FROM punches WHERE job_id IS NULL').get().n,
    }));`;
  const rodar = () =>
    JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', codigo], {
        cwd: path.dirname(SERVIDOR),
        env: { ...process.env, DATA_DIR: dir },
      }).toString().trim().split('\n').pop()
    );
  // seg 9h de 8h (+60), ter 4h de 6h (-120), qua feriado
  const esperado = { saldo: -60, tolerancia: 0, intervalo: 45, mudancas: 2, jobs: 1, soltos: 0 };
  assert.deepEqual(rodar(), esperado);
  assert.ok(existsSync(path.join(dir, 'backups', 'antes-dos-trabalhos.db')), 'sem cópia de antes');
  assert.deepEqual(rodar(), esperado, 'a segunda subida não pode migrar de novo');
});

async function servidor(t) {
  const dir = await pasta();
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [SERVIDOR], {
    env: { ...process.env, DATA_DIR: dir, PORT: String(porta), REGISTRATION_CODE: 'mestre', JWT_SECRET: 'test-secret-123456789' },
    stdio: 'ignore',
  });
  t.after(async () => {
    proc.kill('SIGKILL');
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${porta}/api`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  return async (username) => {
    let cookie;
    const api = async (method, url, body) => {
      const res = await fetch(base + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) },
        body: body && JSON.stringify(body),
      });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, data: await res.json().catch(() => null) };
    };
    await api('POST', '/auth/register', { name: username, username, password: 'senha-forte-1', code: 'mestre' });
    return api;
  };
}

test('cada trabalho tem seus pontos, jornada, exceções e banco de horas', async (t) => {
  const nova = await servidor(t);
  const api = await nova('ana');

  const [primeiro] = (await api('GET', '/jobs')).data;
  assert.equal(primeiro.name, 'Trabalho 1');
  const segundo = (await api('POST', '/jobs', { name: 'Clínica' })).data;
  const q = `?job=${segundo.id}`;

  // jornada própria
  const s = (await api('GET', `/settings${q}`)).data;
  s.schedule['3'] = { expected: 120, break: 0 };
  await api('PUT', `/settings${q}`, { ...s, min_break_minutes: 0, tolerance_minutes: 0 });
  assert.equal((await api('GET', `/settings${q}`)).data.schedule['3'].expected, 120);
  const s1 = (await api('GET', '/settings')).data;
  assert.equal(s1.schedule['3'].expected, 528);
  assert.equal(s1.min_break_minutes, 30);

  // horários que se cruzam: cada trabalho alterna entrada e saída sozinho
  const dia = '2026-08-05';
  const ponto = (time, job = '') => api('POST', `/punches${job}`, { date: dia, time, force: true });
  assert.equal((await ponto('09:00')).data.kind, 'clock_in');
  assert.equal((await ponto('10:00', q)).data.kind, 'clock_in');
  assert.equal((await ponto('12:00', q)).data.kind, 'clock_out');
  assert.equal((await ponto('18:00')).data.kind, 'clock_out');

  const ver = async (job) => (await api('GET', `/reports/day?date=${dia}${job}`)).data.day;
  assert.equal((await ver('')).workedMinutes, 540);
  assert.deepEqual((await api('GET', '/jobs')).data.map((j) => j.open), [false, false]);
  const hoje = (job) => api('POST', `/punches${job}`, { force: true });
  await hoje(q);
  assert.deepEqual((await api('GET', '/jobs')).data.map((j) => j.open), [false, true], 'ponto aberto no segundo');
  const vazio = (await api('POST', '/jobs', { name: 'Vazio' })).data;
  assert.deepEqual((await api('GET', '/jobs')).data.map((j) => j.used), [true, true, false]);
  assert.equal((await api('DELETE', `/jobs/${vazio.id}`)).status, 200);
  const d2 = await ver(`&job=${segundo.id}`);
  assert.equal(d2.workedMinutes, 120);
  assert.equal(d2.balance, 0);

  // exceção só no segundo
  await api('PUT', `/overrides/${dia}${q}`, { kind: 'dayoff' });
  assert.equal((await ver('')).override, null);
  assert.equal((await ver(`&job=${segundo.id}`)).override.kind, 'dayoff');
  assert.equal((await api('GET', '/overrides')).data.overrides.length, 0);

  // encerrar e excluir
  assert.equal((await api('DELETE', `/jobs/${segundo.id}`)).status, 409, 'tem pontos');
  assert.equal((await api('PATCH', `/jobs/${segundo.id}`, { archived: true })).status, 200);
  assert.equal((await api('PATCH', `/jobs/${primeiro.id}`, { archived: true })).status, 409, 'é o último');
  assert.equal((await ver(`&job=${segundo.id}`)).workedMinutes, 120, 'o histórico continua');

  // outra conta não enxerga
  const outra = await nova('bia');
  for (const url of [`/settings${q}`, `/punches/today${q}`, `/reports/day${q}`, `/overrides${q}`]) {
    assert.equal((await outra('GET', url)).status, 404, url);
  }
  assert.equal((await outra('POST', `/punches${q}`, {})).status, 404);
  assert.equal((await outra('DELETE', `/jobs/${segundo.id}`)).status, 404);
});
