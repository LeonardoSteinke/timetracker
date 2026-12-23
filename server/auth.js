import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import db, { DEFAULT_MIN_BREAK, DEFAULT_SCHEDULE, DEFAULT_TOLERANCE } from './db.js';
import { convitePorCodigo, marcarUsado } from './invites.js';
import { avisar, falhasRecentes, MAX_FALHAS, registrarAcesso } from './security.js';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 16) {
  throw new Error('JWT_SECRET ausente ou fraco — defina no .env');
}
const REGISTRATION_CODE = process.env.REGISTRATION_CODE || '';
const COOKIE = 'tt_session';
const TOKEN_TTL = '30d';

function cookieOpts(req) {
  // secure conforme o protocolo original (req.secure lê X-Forwarded-Proto via
  // trust proxy): HTTPS pelo Cloudflare Tunnel → cookie secure; HTTP na LAN/
  // Tailscale (porta 80) → cookie não-secure, para o login funcionar nos dois.
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!req?.secure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

function sign(user) {
  return jwt.sign(
    { uid: user.id, name: user.name, pwd: Number(user.password_changed_at) || 0 },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

/** Tokens novos carregam a versão exata; tokens antigos usam iat por compatibilidade. */
export function sessionIsCurrent(payload, user) {
  const current = Number(user.password_changed_at) || 0;
  if (payload.pwd !== undefined) return Number(payload.pwd) === current;
  return current === 0 || Number(payload.iat) > current;
}

/** Middleware: exige sessão válida; injeta req.user. */
export function requireAuth(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: 'não autenticado' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, name, username, is_admin, invite_quota, password_changed_at, onboarded FROM users WHERE id = ?')
      .get(payload.uid);
    if (!user) return res.status(401).json({ error: 'sessão inválida' });
    // Token emitido antes da última troca de senha não vale mais — é o que faz
    // o reset feito pelo admin realmente expulsar quem estava logado.
    if (!sessionIsCurrent(payload, user)) {
      return res.status(401).json({ error: 'sessão expirada' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'sessão expirada' });
  }
}

/** Middleware: exige admin master. Usar depois do requireAuth. */
export function requireAdmin(req, res, next) {
  if (!req.user?.is_admin) return res.status(403).json({ error: 'só o admin master pode fazer isso' });
  next();
}

/** Epoch em segundos, a mesma unidade do `iat` do JWT. */
export function agoraEmSegundos() {
  return Math.floor(Date.now() / 1000);
}

/** Versão monotônica mesmo quando duas trocas acontecem dentro do mesmo segundo. */
export function novaVersaoSenha(atual = 0) {
  return Math.max(agoraEmSegundos(), Number(atual) + 1);
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'muitas tentativas, tente novamente mais tarde' },
});

const credsSchema = z.object({
  username: z.string().trim().min(3).max(40),
  password: z.string().min(6).max(200),
});
const registerSchema = credsSchema.extend({
  name: z.string().trim().min(1).max(80),
  code: z.string(),
});

const router = express.Router();

/**
 * Cadastro. Dois caminhos de entrada, decididos pelo código:
 *
 * - `REGISTRATION_CODE` do .env → **admin master**, que administra os usuários;
 * - convite gerado por alguém de dentro → usuário comum, e o convite se gasta.
 *
 * A resposta de recusa é a mesma nos dois casos: quem está tentando adivinhar
 * não precisa saber qual tipo de código chegou perto.
 */
router.post('/register', loginLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });
  const { name, username, password } = parsed.data;
  const code = parsed.data.code.trim();

  // Instância recém-criada: o primeiro a chegar vira master mesmo sem código.
  const isFirst = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
  const ehMaster = isFirst || (!!REGISTRATION_CODE && code === REGISTRATION_CODE);
  const convite = ehMaster ? null : convitePorCodigo(code);
  if (!ehMaster && !convite) {
    registrarAcesso(req, 'register_fail', username);
    return res.status(403).json({ error: 'código de cadastro inválido' });
  }

  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: 'nome de usuário já em uso' });

  const hash = bcrypt.hashSync(password, 10);
  // Numa transação: sem ela, dois cadastros simultâneos com o mesmo convite
  // criariam dois usuários. O `marcarUsado` só acerta uma linha, e quem perder
  // a corrida derruba a própria criação.
  const criar = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO users (name, username, password_hash, is_admin, onboarded) VALUES (?,?,?,?,0)')
      .run(name, username, hash, ehMaster ? 1 : 0);
    const uid = info.lastInsertRowid;

    // Valores explícitos, e não os DEFAULT da tabela: num banco criado antes de
    // um padrão mudar, a coluna guarda o valor antigo — a fonte da verdade são
    // as constantes do db.js.
    db.prepare(
      `INSERT INTO settings (user_id, tolerance_minutes, min_break_minutes, schedule)
       VALUES (?, ?, ?, ?)`
    ).run(uid, DEFAULT_TOLERANCE, DEFAULT_MIN_BREAK, JSON.stringify(DEFAULT_SCHEDULE));

    if (convite && !marcarUsado(convite.id, uid)) {
      throw new Error('convite_ja_usado');
    }
    return uid;
  });

  let id;
  try {
    id = criar();
  } catch (e) {
    if (e.message === 'convite_ja_usado') {
      return res.status(403).json({ error: 'código de cadastro inválido' });
    }
    throw e;
  }

  registrarAcesso(req, 'register_ok', username);
  avisar('Nova conta no TimeTracker', `${name} (@${username}) se cadastrou, de ${req.ip}.`);
  res.cookie(COOKIE, sign({ id, name, password_changed_at: 0 }), cookieOpts(req));
  res.json({ id, name, username, is_admin: ehMaster ? 1 : 0, onboarded: 0 });
});

router.post('/login', loginLimiter, (req, res) => {
  const parsed = credsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });
  const { username, password } = parsed.data;

  if (falhasRecentes(req, username) >= MAX_FALHAS) {
    registrarAcesso(req, 'login_blocked', username);
    return res.status(429).json({ error: 'muitas tentativas, tente novamente em 15 minutos' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    registrarAcesso(req, 'login_fail', username);
    if (falhasRecentes(req, username) === MAX_FALHAS) {
      avisar('Tentativas de senha no TimeTracker', `${MAX_FALHAS} senhas erradas para @${username}, de ${req.ip}.`);
    }
    return res.status(401).json({ error: 'usuário ou senha incorretos' });
  }
  registrarAcesso(req, 'login_ok', username);
  res.cookie(COOKIE, sign(user), cookieOpts(req));
  res.json({ id: user.id, name: user.name, username: user.username, is_admin: user.is_admin, onboarded: user.onboarded });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, { ...cookieOpts(req), maxAge: undefined });
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json(req.user);
});

/** Primeiros passos concluídos (ou pulados): não aparecem de novo. */
router.post('/onboarded', requireAuth, (req, res) => {
  db.prepare('UPDATE users SET onboarded = 1 WHERE id = ?').run(req.user.id);
  res.json({ ok: true });
});

/**
 * Altera o nome de exibição. O nome de usuário não muda: é a identidade do
 * login e o que o admin master enxerga na lista — deixá-lo editável só criaria
 * confusão sobre quem é quem.
 */
router.patch('/me', requireAuth, (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'nome inválido' });

  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(parsed.data.name, req.user.id);
  res.json({ ...req.user, name: parsed.data.name });
});

router.post('/password', requireAuth, (req, res) => {
  const schema = z.object({
    current: z.string(),
    next: z.string().min(6).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });

  const row = db.prepare('SELECT password_hash, password_changed_at FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(parsed.data.current, row.password_hash)) {
    return res.status(403).json({ error: 'senha atual incorreta' });
  }
  const hash = bcrypt.hashSync(parsed.data.next, 10);
  const agora = novaVersaoSenha(row.password_changed_at);
  db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?')
    .run(hash, agora, req.user.id);
  registrarAcesso(req, 'password_changed', req.user.username);
  // As outras sessões caem; esta continua, com um cookie emitido depois da troca.
  res.cookie(COOKIE, sign({ ...req.user, password_changed_at: agora }), cookieOpts(req));
  res.json({ ok: true });
});

export default router;
