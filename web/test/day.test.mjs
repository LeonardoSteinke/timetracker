import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const saida = await build({
  entryPoints: [new URL('../src/day.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  write: false,
});
const { resumoDia, intervaloMenor } = await import(
  'data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text)
);

test('o resumo ordena os horários, pareia e soma o trabalhado', () => {
  assert.equal(resumoDia(['18:20', '08:30', '13:00', '12:00']), '08:30–12:00, 13:00–18:20 · 8h50');
});

test('ponto sobrando aparece como sem saída e não conta', () => {
  assert.equal(resumoDia(['08:30', '12:00', '13:00']), '08:30–12:00, 13:00 sem saída · 3h30');
});

test('dia vazio', () => {
  assert.equal(resumoDia([]), 'sem registros');
});

test('intervalo curto criado pelos horários novos é apontado', () => {
  assert.equal(intervaloMenor(['09:00', '18:00'], ['12:00', '12:15'], 30), 15);
  assert.equal(intervaloMenor(['09:00', '18:00'], ['12:00', '13:00'], 30), null);
  assert.equal(intervaloMenor(['09:00', '18:00'], ['12:00', '12:15'], 0), null);
});

test('intervalo curto que já existia no dia não é cobrado de novo', () => {
  assert.equal(intervaloMenor(['09:00', '10:00', '10:05', '18:00'], ['12:00', '13:00'], 30), null);
});
