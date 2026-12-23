import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const saida = await build({
  entryPoints: [new URL('../src/jobs.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  write: false,
});
const { comTrabalho, escolherTrabalho, filaDoTrabalho } = await import(
  'data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text)
);

const job = (id, archived = false) => ({ id, name: `T${id}`, archived, open: false });

test('só os pedidos que dependem do trabalho levam o id', () => {
  assert.equal(comTrabalho('/api/punches/today', 7), '/api/punches/today?job=7');
  assert.equal(comTrabalho('/api/reports/day?date=2026-08-05', 7), '/api/reports/day?date=2026-08-05&job=7');
  assert.equal(comTrabalho('/api/settings', 7), '/api/settings?job=7');
  assert.equal(comTrabalho('/api/overrides/range', 7), '/api/overrides/range?job=7');
  assert.equal(comTrabalho('/api/auth/me', 7), '/api/auth/me');
  assert.equal(comTrabalho('/api/jobs', 7), '/api/jobs');
});

test('sem escolha, ou com o trabalho já informado, o endereço não muda', () => {
  assert.equal(comTrabalho('/api/settings', null), '/api/settings');
  assert.equal(comTrabalho('/api/settings?job=3', 7), '/api/settings?job=3');
});

test('quem tem um trabalho só não manda id nenhum', () => {
  assert.equal(escolherTrabalho([job(1)], 1), null);
  assert.equal(escolherTrabalho([], 1), null);
});

test('com vários, mantém o escolhido e, se ele sumiu, vai para o primeiro ativo', () => {
  const jobs = [job(1, true), job(2), job(3)];
  assert.equal(escolherTrabalho(jobs, 3), 3);
  assert.equal(escolherTrabalho(jobs, 1), 1); // encerrado, mas aberto para consulta
  assert.equal(escolherTrabalho(jobs, 99), 2);
  assert.equal(escolherTrabalho(jobs, null), 2);
});

test('a tela só junta os pontos pendentes do trabalho dela', () => {
  const fila = [{ clientId: 'a', job: 1 }, { clientId: 'b', job: 2 }, { clientId: 'c' }];
  assert.deepEqual(filaDoTrabalho(fila, 2).map((p) => p.clientId), ['b', 'c']);
  assert.deepEqual(filaDoTrabalho(fila, null).map((p) => p.clientId), ['a', 'b', 'c']);
});
