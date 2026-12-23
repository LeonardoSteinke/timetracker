import express from 'express';
import { z } from 'zod';
import db from '../db.js';
import { requireAuth } from '../auth.js';
import { criarTrabalho, listarTrabalhos, trabalho } from '../jobs.js';
import { addDays, getSettings } from '../summary.js';
import { localDateKey } from '../time.js';

const router = express.Router();
router.use(requireAuth);

const MAX_TRABALHOS = 10;
const nome = z.string().trim().min(1).max(40);

/** Há registro aberto hoje (número ímpar de pontos no dia local)? */
function aberto(userId, jobId) {
  const { timezone } = getSettings(userId, undefined, jobId);
  const hoje = localDateKey(new Date().toISOString(), timezone);
  const pontos = db
    .prepare('SELECT ts FROM punches WHERE user_id = ? AND job_id = ? AND ts >= ?')
    .all(userId, jobId, addDays(hoje, -1) + 'T00:00:00.000Z');
  return pontos.filter((p) => localDateKey(p.ts, timezone) === hoje).length % 2 === 1;
}

/** Com algum registro, o trabalho só pode ser encerrado. */
const usado = (jobId) => !!db.prepare('SELECT 1 FROM punches WHERE job_id = ? LIMIT 1').get(jobId);

const publico = (j) => ({ id: j.id, name: j.name, archived: !!j.archived_at, open: aberto(j.user_id, j.id), used: usado(j.id) });
const ativos = (userId) => listarTrabalhos(userId).filter((j) => !j.archived_at);

router.get('/', (req, res) => {
  trabalho(req.user.id); // conta sem nenhum ainda ganha o primeiro
  res.json(listarTrabalhos(req.user.id).map(publico));
});

router.post('/', (req, res) => {
  const parsed = z.object({ name: nome }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'nome inválido' });
  trabalho(req.user.id);
  if (listarTrabalhos(req.user.id).length >= MAX_TRABALHOS) {
    return res.status(409).json({ error: `no máximo ${MAX_TRABALHOS} trabalhos` });
  }
  res.json(publico(criarTrabalho(req.user.id, parsed.data.name)));
});

router.patch('/:id', (req, res) => {
  const parsed = z.object({ name: nome.optional(), archived: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'dados inválidos' });
  const atual = trabalho(req.user.id, Number(req.params.id) || 0);
  if (!atual) return res.status(404).json({ error: 'não encontrado' });

  const { name = atual.name, archived } = parsed.data;
  if (archived && !atual.archived_at && ativos(req.user.id).length === 1) {
    return res.status(409).json({ error: 'é o único trabalho ativo' });
  }
  const arquivadoEm = archived === undefined ? atual.archived_at : archived ? new Date().toISOString() : null;
  db.prepare('UPDATE jobs SET name = ?, archived_at = ? WHERE id = ?').run(name, arquivadoEm, atual.id);
  res.json(publico(trabalho(req.user.id, atual.id)));
});

router.delete('/:id', (req, res) => {
  const atual = trabalho(req.user.id, Number(req.params.id) || 0);
  if (!atual) return res.status(404).json({ error: 'não encontrado' });
  if (usado(atual.id)) {
    return res.status(409).json({ error: 'há registros neste trabalho; encerre em vez de excluir' });
  }
  if (!atual.archived_at && ativos(req.user.id).length === 1) {
    return res.status(409).json({ error: 'é o único trabalho ativo' });
  }
  db.transaction(() => {
    for (const tabela of ['day_overrides', 'schedule_versions', 'notifications_sent']) {
      db.prepare(`DELETE FROM ${tabela} WHERE job_id = ?`).run(atual.id);
    }
    db.prepare('DELETE FROM jobs WHERE id = ?').run(atual.id);
  })();
  res.json({ ok: true });
});

export default router;
