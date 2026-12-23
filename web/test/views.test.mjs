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

const dia = (date, balance, extra) => ({ date, balance, counted: true, open: false, workedMinutes: 500, expectedMinutes: 528, punches: [{ ts: `${date}T12:00:00Z` }], ...extra });

test('com o dia de hoje em aberto, o saldo da semana vai até ontem', () => {
  const dias = [dia('2026-12-21', -27), dia('2026-12-22', -260, { open: true, workedMinutes: 268 })];
  assert.deepEqual(saldoSemana(dias, '2026-12-22', Date.parse('2026-12-22T15:00:00Z')), { minutos: -27, ateOntem: true });
});

test('jornada de hoje encerrada ou já cumprida entra na conta', () => {
  assert.deepEqual(saldoSemana([dia('2026-12-21', -27), dia('2026-12-22', 10)], '2026-12-22', Date.parse('2026-12-22T21:00:00Z')), { minutos: -17, ateOntem: false });
  const cumprida = dia('2026-12-22', 12, { open: true, workedMinutes: 540 });
  assert.deepEqual(saldoSemana([cumprida], '2026-12-22', Date.parse('2026-12-22T21:00:00Z')), { minutos: 12, ateOntem: false });
});

test('antes da primeira entrada, o dia de hoje ainda não conta como devido', () => {
  const vazio = dia('2026-12-22', -528, { workedMinutes: 0, punches: [] });
  assert.deepEqual(saldoSemana([dia('2026-12-21', -27), vazio], '2026-12-22', Date.parse('2026-12-22T21:00:00Z')), { minutos: -27, ateOntem: true });
});

const { somarMinutos } = await import('data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text));

test('os botões de minuto andam no horário e param nas bordas do dia', () => {
  assert.equal(somarMinutos('12:02', 5), '12:07');
  assert.equal(somarMinutos('09:00', -1), '08:59');
  assert.equal(somarMinutos('00:02', -5), '00:00');
  assert.equal(somarMinutos('23:58', 5), '23:59');
  assert.equal(somarMinutos('', 5), '');
});

const { hojePendente, rotuloExcecao, tom } = await import('data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text));

const agora = Date.parse('2026-12-22T15:00:00Z');
const hoje = (extra) => ({ expectedMinutes: 528, workedMinutes: 0, open: false, punches: [], ...extra });
const as = (hhmm) => ({ ts: `2026-12-22T${hhmm}:00Z` });

test('hoje ainda está pendente antes da entrada, trabalhando ou no intervalo', () => {
  assert.equal(hojePendente(hoje(), agora), true);
  assert.equal(hojePendente(hoje({ open: true, workedMinutes: 120, punches: [as('13:00')] }), agora), true);
  assert.equal(hojePendente(hoje({ workedMinutes: 180, punches: [as('11:00'), as('14:20')] }), agora), true);
});

test('hoje está resolvido com a jornada cumprida, ido embora ou sem jornada', () => {
  assert.equal(hojePendente(hoje({ open: true, workedMinutes: 540, punches: [as('06:00')] }), agora), false);
  assert.equal(hojePendente(hoje({ workedMinutes: 180, punches: [as('08:00'), as('11:00')] }), agora), false);
  assert.equal(hojePendente(hoje({ expectedMinutes: 0 }), agora), false);
  assert.equal(hojePendente(hoje({ expectedMinutes: 0, open: true, workedMinutes: 12, punches: [as('14:48')] }), agora), false);
});

test('a exceção não repete o próprio nome', () => {
  assert.equal(rotuloExcecao({ kind: 'vacation', note: 'Férias', expected: null }), 'Férias');
  assert.equal(rotuloExcecao({ kind: 'holiday', note: ' feriado ', expected: null }), 'Feriado');
  assert.equal(rotuloExcecao({ kind: 'holiday', note: 'Natal', expected: null }), 'Feriado · Natal');
  assert.equal(rotuloExcecao({ kind: 'custom', note: null, expected: 240 }), 'Especial · 4h00');
  assert.equal(rotuloExcecao(null), '');
});

test('saldo zero não é verde nem vermelho', () => {
  assert.equal(tom(0), '');
  assert.equal(tom(5), 'pos');
  assert.equal(tom(-5), 'neg');
});

const { montarJornada } = await import('data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text));
const previstos = (j) => [0, 1, 2, 3, 4, 5, 6].map((d) => j[d].expected);

test('44h de segunda a sexta dá 8h48 por dia', () => {
  const j = montarJornada([1, 2, 3, 4, 5], 2640);
  assert.deepEqual(previstos(j), [0, 528, 528, 528, 528, 528, 0]);
  assert.equal(j[1].break, 60);
  assert.equal(j[6].break, 0);
});

test('o resto da divisão vai para os primeiros dias e o total fecha', () => {
  const j = montarJornada([6, 1, 3], 1000);
  assert.deepEqual(previstos(j), [0, 334, 0, 333, 0, 0, 333]);
});

test('sem dia escolhido não há jornada', () => {
  assert.deepEqual(previstos(montarJornada([], 2640)), [0, 0, 0, 0, 0, 0, 0]);
});
