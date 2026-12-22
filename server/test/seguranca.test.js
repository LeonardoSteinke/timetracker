import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dirLocal = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-seg-'));
process.env.DATA_DIR = dirLocal;
process.env.JWT_SECRET = 'test-secret-123456789';

async function servidor(t, env = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-seg-srv-'));
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [fileURLToPath(new URL('../index.js', import.meta.url))], {
    env: { ...process.env, DATA_DIR: dir, PORT: String(porta), REGISTRATION_CODE: 'mestre', ...env },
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
  return async (method, url, { body, cookie, ip } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'teste-agent',
        ...(cookie && { cookie }),
        ...(ip && { 'X-Forwarded-For': ip }),
      },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
}

const conta = (username, password, extra) => ({ body: { username, password, ...extra } });

test('senha errada repetida bloqueia aquele usuário naquele endereço', async (t) => {
  const api = await servidor(t);
  await api('POST', '/auth/register', conta('ana', 'senha-certa', { name: 'Ana', code: 'mestre' }));
  const ip = '203.0.113.7';

  for (let i = 0; i < 5; i++) {
    assert.equal((await api('POST', '/auth/login', { ...conta('ana', 'errada-000'), ip })).status, 401);
  }
  const bloqueado = await api('POST', '/auth/login', { ...conta('ana', 'senha-certa'), ip });
  assert.equal(bloqueado.status, 429);
  // o dono da conta, de outro lugar, continua entrando
  const dono = await api('POST', '/auth/login', { ...conta('ana', 'senha-certa'), ip: '198.51.100.2' });
  assert.equal(dono.status, 200);

  const hist = await api('GET', '/admin/access', { cookie: dono.cookie });
  assert.equal(hist.status, 200);
  const eventos = hist.data.map((r) => r.event);
  assert.equal(eventos.filter((e) => e === 'login_fail').length, 5);
  assert.ok(eventos.includes('login_blocked'));
  assert.ok(eventos.includes('login_ok'));
  assert.ok(eventos.includes('register_ok'));
  const falha = hist.data.find((r) => r.event === 'login_fail');
  assert.equal(falha.ip, ip);
  assert.equal(falha.username, 'ana');
  assert.equal(falha.user_agent, 'teste-agent');
  assert.ok(!JSON.stringify(hist.data).includes('errada-000'), 'senha não vai para o histórico');
});

test('um acerto zera a contagem de falhas', async (t) => {
  const api = await servidor(t);
  await api('POST', '/auth/register', conta('bia', 'senha-certa', { name: 'Bia', code: 'mestre' }));
  const ip = '203.0.113.8';
  for (let volta = 0; volta < 2; volta++) {
    for (let i = 0; i < 4; i++) await api('POST', '/auth/login', { ...conta('bia', 'errada-000'), ip });
    assert.equal((await api('POST', '/auth/login', { ...conta('bia', 'senha-certa'), ip })).status, 200);
  }
});

test('histórico é só para administrador', async (t) => {
  const api = await servidor(t);
  assert.equal((await api('GET', '/admin/access')).status, 401);
});

test('a API limita pedidos por endereço, sem afetar a checagem de saúde', async (t) => {
  const api = await servidor(t, { API_RATE_LIMIT: '5' });
  const ip = '203.0.113.9';
  const status = [];
  for (let i = 0; i < 8; i++) status.push((await api('GET', '/push/config', { ip })).status);
  assert.deepEqual(status, [200, 200, 200, 200, 200, 429, 429, 429]);
  assert.equal((await api('GET', '/health', { ip })).status, 200);
  assert.equal((await api('GET', '/push/config', { ip: '203.0.113.10' })).status, 200);
});

test('aviso vai para os aparelhos dos administradores, e só deles', async () => {
  const { default: db } = await import('../db.js');
  const { avisarAdmins } = await import('../security.js');
  const novo = db.prepare('INSERT INTO users (name, username, password_hash, is_admin) VALUES (?,?,?,?)');
  const sub = db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?,?,?,?)');
  sub.run(novo.run('A', 'adm', 'x', 1).lastInsertRowid, 'https://push.test/adm', 'p', 'a');
  sub.run(novo.run('B', 'comum', 'x', 0).lastInsertRowid, 'https://push.test/comum', 'p', 'a');

  const enviados = [];
  await avisarAdmins('Título', 'Corpo', async (s, msg) => {
    enviados.push([s.endpoint, msg.title, msg.body]);
    return { ok: true, morta: false };
  });
  assert.deepEqual(enviados, [['https://push.test/adm', 'Título', 'Corpo']]);
});
