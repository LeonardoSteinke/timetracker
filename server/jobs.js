// Qual trabalho um pedido está olhando.
import db, { DEFAULT_MIN_BREAK, DEFAULT_SCHEDULE, DEFAULT_TOLERANCE, NOME_PRIMEIRO_TRABALHO } from './db.js';

export function listarTrabalhos(userId) {
  return db.prepare('SELECT * FROM jobs WHERE user_id = ? ORDER BY position, id').all(userId);
}

export function criarTrabalho(userId, nome, campos = {}) {
  const info = db
    .prepare(
      `INSERT INTO jobs (user_id, name, position, schedule, tolerance_minutes, min_break_minutes)
       VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM jobs WHERE user_id = ?), ?, ?, ?)`
    )
    .run(
      userId,
      nome,
      userId,
      campos.schedule ?? JSON.stringify(DEFAULT_SCHEDULE),
      campos.tolerance_minutes ?? DEFAULT_TOLERANCE,
      campos.min_break_minutes ?? DEFAULT_MIN_BREAK
    );
  return db.prepare('SELECT * FROM jobs WHERE id = ?').get(info.lastInsertRowid);
}

/**
 * O trabalho pedido, ou o primeiro não encerrado quando `jobId` não vem.
 * `null` = o id não existe ou é de outra conta.
 */
export function trabalho(userId, jobId) {
  if (jobId != null) {
    return db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?').get(jobId, userId) ?? null;
  }
  return (
    db.prepare('SELECT * FROM jobs WHERE user_id = ? ORDER BY archived_at IS NOT NULL, position, id LIMIT 1').get(userId) ??
    criarTrabalho(userId, NOME_PRIMEIRO_TRABALHO)
  );
}

/** Middleware: resolve `?job=` em `req.job`; id alheio ou inválido é 404. */
export function comTrabalho(req, res, next) {
  const pedido = req.query.job;
  req.job = trabalho(req.user.id, pedido === undefined ? null : Number(pedido) || 0);
  if (!req.job) return res.status(404).json({ error: 'trabalho não encontrado' });
  next();
}
