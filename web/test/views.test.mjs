import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const saida = await build({
  entryPoints: [new URL('../src/views.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  write: false,
});
const { escala, trechos, posicao, saldoSemana } = await import(
  'data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text)
);

const h = (hh, mm = 0) => hh * 60 + mm;

test('a escala vai de 7h a 20h e estica para caber o que passar disso', () => {
  assert.deepEqual(escala([]), { de: 7, ate: 20 });
  assert.deepEqual(escala([h(9), h(18)]), { de: 7, ate: 20 });
  assert.deepEqual(escala([h(5, 40), h(22, 10)]), { de: 5, ate: 23 });
});

test('a posição é a fração da escala', () => {
  const e = { de: 7, ate: 17 };
  assert.equal(posicao(h(7), e), 0);
  assert.equal(posicao(h(12), e), 50);
  assert.equal(posicao(h(17), e), 100);
});

test('os pontos viram trechos de trabalho em pares', () => {
  assert.deepEqual(trechos([h(9), h(12), h(13), h(18)], null), [[h(9), h(12)], [h(13), h(18)]]);
});

test('trecho aberto vai até agora; sem agora (dia passado) fica de fora', () => {
  assert.deepEqual(trechos([h(9), h(12), h(13)], h(15)), [[h(9), h(12)], [h(13), h(15)]]);
  assert.deepEqual(trechos([h(9), h(12), h(13)], null), [[h(9), h(12)]]);
});

const dia = (date, balance, extra) => ({ date, balance, counted: true, open: false, workedMinutes: 500, expectedMinutes: 528, ...extra });

test('com o dia de hoje em aberto, o saldo da semana vai até ontem', () => {
  const dias = [dia('2026-12-21', -27), dia('2026-12-22', -260, { open: true, workedMinutes: 268 })];
  assert.deepEqual(saldoSemana(dias, '2026-12-22'), { minutos: -27, ateOntem: true });
});

test('jornada de hoje encerrada ou já cumprida entra na conta', () => {
  assert.deepEqual(saldoSemana([dia('2026-12-21', -27), dia('2026-12-22', 10)], '2026-12-22'), { minutos: -17, ateOntem: false });
  const cumprida = dia('2026-12-22', 12, { open: true, workedMinutes: 540 });
  assert.deepEqual(saldoSemana([cumprida], '2026-12-22'), { minutos: 12, ateOntem: false });
});

test('antes da primeira entrada, o dia de hoje ainda não conta como devido', () => {
  const vazio = dia('2026-12-22', -528, { workedMinutes: 0 });
  assert.deepEqual(saldoSemana([dia('2026-12-21', -27), vazio], '2026-12-22'), { minutos: -27, ateOntem: true });
});

const { somarMinutos } = await import('data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text));

test('os botões de minuto andam no horário e param nas bordas do dia', () => {
  assert.equal(somarMinutos('12:02', 5), '12:07');
  assert.equal(somarMinutos('09:00', -1), '08:59');
  assert.equal(somarMinutos('00:02', -5), '00:00');
  assert.equal(somarMinutos('23:58', 5), '23:59');
  assert.equal(somarMinutos('', 5), '');
});
