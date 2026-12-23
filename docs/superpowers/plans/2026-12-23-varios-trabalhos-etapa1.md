# Vários trabalhos, etapa 1 (banco e servidor)

**Spec:** ../specs/2026-12-23-varios-trabalhos-design.md

1. Testes: migração de banco antigo (saldo idêntico) e isolamento entre trabalhos e contas.
2. `db.js`: tabela `jobs`, `job_id` nas quatro tabelas, cópia antes (`backups/antes-dos-trabalhos.db`),
   gatilhos que dão o primeiro trabalho a quem inserir sem informar.
3. `jobs.js` (trabalho do pedido) e `routes/jobs.js` (listar, criar, renomear, encerrar, excluir).
4. `summary.js`: `getSettings(userId, agora, jobId)` carrega o trabalho; o resto segue `settings.job_id`.
5. Rotas, avisos e `normalizeDay` por trabalho (`?job=ID`, sem ele o primeiro ativo).
6. Conferir com uma cópia do banco real: saldos iguais no código antigo e no novo.
