import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROTAS } from '../../e2e/rotas.mjs';

test('toda rota do app está no roteiro de telas', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const rotas = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]).filter((r) => r !== '*');
  assert.deepEqual([...rotas].sort(), [...ROTAS].sort());
});
