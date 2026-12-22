// Histórico de acessos, bloqueio por tentativas e aviso aos administradores.

import db from './db.js';
import { enviar } from './push.js';

export const MAX_FALHAS = 5;
const JANELA_MIN = 15;
const RETENCAO_DIAS = 90;

db.exec(`
  CREATE TABLE IF NOT EXISTS access_log (
    id         INTEGER PRIMARY KEY,
    ts         TEXT NOT NULL,
    event      TEXT NOT NULL,
    username   TEXT NOT NULL,
    ip         TEXT NOT NULL,
    user_agent TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_access_par ON access_log(username, ip, ts);
  CREATE INDEX IF NOT EXISTS idx_access_ts ON access_log(ts);
`);

const atras = (ms) => new Date(Date.now() - ms).toISOString();
const chave = (username) => String(username ?? '').trim().toLowerCase().slice(0, 40);

export function registrarAcesso(req, event, username) {
  db.prepare('INSERT INTO access_log (ts, event, username, ip, user_agent) VALUES (?,?,?,?,?)').run(
    new Date().toISOString(),
    event,
    chave(username),
    req.ip || '',
    (req.get('user-agent') || '').slice(0, 200) || null
  );
  db.prepare('DELETE FROM access_log WHERE ts < ?').run(atras(RETENCAO_DIAS * 86400000));
}

/**
 * Falhas deste usuário vindas deste endereço na janela, contadas desde o último
 * acerto. O par (e não só o usuário) é o que impede alguém de fora travar a
 * conta do dono errando a senha de propósito.
 */
export function falhasRecentes(req, username) {
  const par = [chave(username), req.ip || ''];
  const ok = db
    .prepare("SELECT MAX(id) AS id FROM access_log WHERE username = ? AND ip = ? AND event = 'login_ok'")
    .get(...par).id;
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM access_log
        WHERE username = ? AND ip = ? AND event = 'login_fail' AND ts > ? AND id > ?`
    )
    .get(...par, atras(JANELA_MIN * 60000), ok ?? 0).n;
}

export function historico(limite = 200) {
  return db
    .prepare('SELECT ts, event, username, ip, user_agent FROM access_log ORDER BY id DESC LIMIT ?')
    .all(limite);
}

/** Notificação para os aparelhos de todos os administradores. */
export async function avisarAdmins(title, body, enviarPush = enviar) {
  const subs = db
    .prepare('SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE u.is_admin = 1')
    .all();
  for (const sub of subs) {
    const { morta } = await enviarPush(sub, { title, body, tag: 'seguranca' });
    if (morta) db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
  }
}

/** Avisa sem segurar a resposta; falha de entrega só vai para o log. */
export function avisar(title, body) {
  avisarAdmins(title, body).catch((e) => console.error('[seguranca] aviso falhou:', e.message));
}
