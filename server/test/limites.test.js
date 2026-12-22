import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isDateKey, isoFromLocal, localDateKey, localTimeKey } from '../time.js';

test('converter muitas datas cria um formatador por fuso, não um por data', () => {
  const Original = Intl.DateTimeFormat;
  let criados = 0;
  Intl.DateTimeFormat = function (...args) {
    criados++;
    return new Original(...args);
  };
  try {
    for (let dia = 1; dia <= 28; dia++) {
      const iso = isoFromLocal(`2026-02-${String(dia).padStart(2, '0')}`, '09:00', 'Europe/Lisbon');
      localDateKey(iso, 'Europe/Lisbon');
      localTimeKey(iso, 'Europe/Lisbon');
    }
  } finally {
    Intl.DateTimeFormat = Original;
  }
  assert.ok(criados <= 3, `criou ${criados} formatadores`);
});

test('isDateKey recusa anos fora de 2000–2100', () => {
  assert.equal(isDateKey('2000-01-01'), true);
  assert.equal(isDateKey('2100-12-31'), true);
  assert.equal(isDateKey('1999-12-31'), false);
  assert.equal(isDateKey('2101-01-01'), false);
  assert.equal(isDateKey('9999-12-31'), false);
});

test('API recusa datas extremas em vez de travar', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-limites-'));
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const servidor = spawn(process.execPath, [fileURLToPath(new URL('../index.js', import.meta.url))], {
    env: { ...process.env, DATA_DIR: dir, PORT: String(porta), JWT_SECRET: 'test-secret-123456789' },
    stdio: 'ignore',
  });
  t.after(async () => {
    servidor.kill('SIGKILL');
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

  const cadastro = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Teste', username: 'teste', password: 'senha-de-teste', code: 'x' }),
  });
  const cookie = cadastro.headers.get('set-cookie').split(';')[0];

  const chamar = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { cookie, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    await res.arrayBuffer();
    return res.status;
  };

  // o que o app usa continua funcionando
  assert.equal(await chamar('GET', '/reports/range?from=2026-11-30&to=2027-01-10'), 200);
  assert.equal(await chamar('GET', '/reports/week'), 200);
  assert.equal(await chamar('GET', '/reports/day?date=2026-12-22'), 200);
  assert.equal(await chamar('GET', '/reports/export.csv?from=2026-12-01&to=2026-12-31'), 200);

  assert.equal(await chamar('GET', '/reports/range?from=9999-12-01&to=9999-12-31'), 400);
  assert.equal(await chamar('GET', '/reports/range?from=2000-01-01&to=2100-12-31'), 400);
  assert.equal(await chamar('GET', '/reports/range?from=abc'), 400);
  assert.equal(await chamar('GET', '/reports/export.csv?to=9999-12-31'), 400);
  assert.equal(await chamar('GET', '/reports/week?start=9999-12-31'), 400);
  assert.equal(await chamar('GET', '/reports/day?date=9999-12-31'), 400);
  assert.equal(await chamar('PUT', '/overrides/range', { from: '2026-01-01', to: '9999-12-31', kind: 'vacation' }), 400);
  assert.equal(await chamar('POST', '/punches', { ts: '0001-01-01T12:00:00.000Z' }), 400);
});
