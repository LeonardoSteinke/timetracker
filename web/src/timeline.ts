import type { Punch } from './api';

export type TimelineRow =
  | { type: 'punch'; punch: Punch; ms: number }
  | { type: 'segment'; kind: 'work' | 'break' | 'ahead'; minutes: number }
  | { type: 'now'; ms: number }
  | { type: 'end'; ms: number };

export type TimelineMode = 'empty' | 'working' | 'break' | 'closed';

export interface Timeline {
  mode: TimelineMode;
  rows: TimelineRow[];
  /** minutos trabalhados até agora */
  worked: number;
  /** minutos do intervalo em andamento (só no modo `break`) */
  pause: number;
  /** instante em que a jornada fecha seguindo a partir de agora, se ainda falta */
  exitMs: number | null;
}

/**
 * Monta o dia como uma sequência: pontos, o trecho entre eles e, enquanto o dia
 * está aberto, o "agora" e o que falta. Os pontos alternam entrada/saída, então
 * o que vem depois de um índice par é trabalho e de um ímpar é intervalo. As
 * contas de jornada (quanto falta, se é intervalo) vêm prontas do Dashboard.
 */
export function buildTimeline({
  punches,
  nowMs,
  expected,
  remaining,
  onBreak,
}: {
  punches: Punch[];
  nowMs: number;
  expected: number;
  remaining: number;
  onBreak: boolean;
}): Timeline {
  const ordenados = [...punches].sort((a, b) => a.ts.localeCompare(b.ts));
  if (ordenados.length === 0) return { mode: 'empty', rows: [], worked: 0, pause: 0, exitMs: null };

  const minutos = (de: number, ate: number) => Math.max(0, Math.floor((ate - de) / 60000));
  const mode: TimelineMode = ordenados.length % 2 === 1 ? 'working' : onBreak ? 'break' : 'closed';
  const rows: TimelineRow[] = [];
  let workedMs = 0;

  ordenados.forEach((punch, i) => {
    const ms = Date.parse(punch.ts);
    rows.push({ type: 'punch', punch, ms });
    const proximo = ordenados[i + 1];
    if (!proximo && mode === 'closed') return;
    const fim = proximo ? Date.parse(proximo.ts) : nowMs;
    const kind = i % 2 === 0 ? 'work' : 'break';
    if (kind === 'work') workedMs += Math.max(0, fim - ms);
    rows.push({ type: 'segment', kind, minutes: minutos(ms, fim) });
  });

  const ultimo = Date.parse(ordenados[ordenados.length - 1].ts);
  let exitMs: number | null = null;
  if (mode !== 'closed') {
    rows.push({ type: 'now', ms: nowMs });
    if (expected > 0 && remaining > 0) {
      exitMs = nowMs + remaining * 60000;
      rows.push({ type: 'segment', kind: 'ahead', minutes: Math.round(remaining) });
      rows.push({ type: 'end', ms: exitMs });
    }
  }

  return { mode, rows, worked: Math.floor(workedMs / 60000), pause: mode === 'break' ? minutos(ultimo, nowMs) : 0, exitMs };
}
