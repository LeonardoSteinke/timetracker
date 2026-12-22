import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const saida = await build({
  entryPoints: [new URL('../src/timeline.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  write: false,
});
const { buildTimeline } = await import('data:text/javascript,' + encodeURIComponent(saida.outputFiles[0].text));

const em = (hhmm) => Date.parse(`2026-12-22T${hhmm}:00Z`);
const ponto = (id, hhmm, kind) => ({ id, ts: new Date(em(hhmm)).toISOString(), kind });
const manha = [ponto(1, '08:59', 'clock_in'), ponto(2, '12:04', 'clock_out')];
const tipos = (t) => t.rows.map((r) => (r.type === 'segment' ? `${r.kind}:${r.minutes}` : r.type));

test('sem pontos não há linha', () => {
  const t = buildTimeline({ punches: [], nowMs: em('08:00'), expected: 528, remaining: 528, onBreak: false });
  assert.equal(t.mode, 'empty');
  assert.deepEqual(t.rows, []);
});

test('trabalhando: trechos, agora e o que falta até a saída', () => {
  const punches = [...manha, ponto(3, '13:05', 'clock_in')];
  const t = buildTimeline({ punches, nowMs: em('13:59'), expected: 528, remaining: 289, onBreak: false });
  assert.equal(t.mode, 'working');
  assert.equal(t.worked, 239);
  assert.equal(t.exitMs, em('18:48'));
  assert.deepEqual(tipos(t), [
    'punch', 'work:185', 'punch', 'break:61', 'punch', 'work:54', 'now', 'ahead:289', 'end',
  ]);
});

test('no intervalo: a pausa conta até agora e a saída anda junto', () => {
  const t = buildTimeline({ punches: manha, nowMs: em('12:35'), expected: 528, remaining: 343, onBreak: true });
  assert.equal(t.mode, 'break');
  assert.equal(t.pause, 31);
  assert.equal(t.exitMs, em('18:18'));
  assert.deepEqual(tipos(t), ['punch', 'work:185', 'punch', 'break:31', 'now', 'ahead:343', 'end']);
});

test('dia encerrado: termina no último ponto', () => {
  const punches = [...manha, ponto(3, '13:05', 'clock_in'), ponto(4, '18:52', 'clock_out')];
  const t = buildTimeline({ punches, nowMs: em('21:00'), expected: 528, remaining: 0, onBreak: false });
  assert.equal(t.mode, 'closed');
  assert.equal(t.worked, 532);
  assert.equal(t.exitMs, null);
  assert.equal(tipos(t).at(-1), 'punch');
});

test('jornada cumprida e ainda trabalhando: não há o que falta', () => {
  const t = buildTimeline({ punches: [ponto(1, '08:00', 'clock_in')], nowMs: em('17:00'), expected: 528, remaining: 0, onBreak: false });
  assert.equal(t.mode, 'working');
  assert.equal(t.exitMs, null);
  assert.deepEqual(tipos(t), ['punch', 'work:540', 'now']);
});
