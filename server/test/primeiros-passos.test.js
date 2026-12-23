import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('conta nova começa sem os primeiros passos e conclui uma vez', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-pp-'));
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [fileURLToPath(new URL('../index.js', import.meta.url))], {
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

  const novo = await api('POST', '/auth/register', { name: 'Ana', username: 'ana', password: 'senha-forte-1', code: 'mestre' });
  assert.equal(novo.data.onboarded, 0);
  assert.equal((await api('GET', '/auth/me')).data.onboarded, 0);

  assert.equal((await api('POST', '/auth/onboarded')).status, 200);
  assert.equal((await api('GET', '/auth/me')).data.onboarded, 1);
  const login = await api('POST', '/auth/login', { username: 'ana', password: 'senha-forte-1' });
  assert.equal(login.data.onboarded, 1);

  cookie = undefined;
  assert.equal((await api('POST', '/auth/onboarded')).status, 401);
});
