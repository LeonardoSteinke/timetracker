/** Contas das telas Semana e Histórico, fora do React para poderem ser testadas. */
import type { DayOverride, DaySummary } from './api';
import { fmtMin, OVERRIDE_LABEL } from './util';

export type Escala = { de: number; ate: number };

/** Faixa de horas das barras: 7h–20h, esticada quando algum ponto passa disso. */
export function escala(minutos: number[]): Escala {
  return {
    de: Math.min(7, ...minutos.map((m) => Math.floor(m / 60))),
    ate: Math.max(20, ...minutos.map((m) => Math.ceil(m / 60))),
  };
}

export function posicao(minuto: number, { de, ate }: Escala): number {
  return ((minuto - de * 60) / ((ate - de) * 60)) * 100;
}

/** Pares entrada/saída do dia; o que está aberto termina em `agora`, se houver. */
export function trechos(minutos: number[], agora: number | null): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < minutos.length; i += 2) {
    const fim = minutos[i + 1] ?? agora;
    if (fim != null) out.push([minutos[i], Math.max(minutos[i], fim)]);
  }
  return out;
}

/** Passando disso fora, não é mais intervalo: o dia acabou (mesmo teto da tela Hoje). */
const TETO_INTERVALO_MS = 2 * 60 * 60 * 1000;

/**
 * Hoje ainda em aberto: pede jornada, não foi cumprida e a pessoa não chegou,
 * está trabalhando ou está no intervalo. Enquanto isso o "falta" de hoje não é
 * dívida, e nenhuma tela deve somá-lo ao saldo.
 */
export function hojePendente(
  d: Pick<DaySummary, 'expectedMinutes' | 'workedMinutes' | 'open' | 'punches'>,
  agoraMs: number
): boolean {
  if (d.expectedMinutes <= 0 || d.workedMinutes >= d.expectedMinutes) return false;
  if (d.open || d.punches.length === 0) return true;
  const ultimo = Math.max(...d.punches.map((p) => Date.parse(p.ts)));
  return agoraMs - ultimo <= TETO_INTERVALO_MS;
}

export function saldoSemana(dias: DaySummary[], hoje: string, agoraMs: number): { minutos: number; ateOntem: boolean } {
  let minutos = 0;
  let ateOntem = false;
  for (const d of dias) {
    if (d.date === hoje && hojePendente(d, agoraMs)) ateOntem = true;
    else if (d.counted) minutos += d.balance;
  }
  return { minutos, ateOntem };
}

/** "Feriado · Natal"; a observação some quando só repete o nome do tipo. */
export function rotuloExcecao(ov: Pick<DayOverride, 'kind' | 'note' | 'expected'> | null): string {
  if (!ov) return '';
  const nome = OVERRIDE_LABEL[ov.kind];
  const nota = ov.note?.trim();
  const partes = [nome];
  if (ov.kind === 'custom' && ov.expected != null) partes.push(fmtMin(ov.expected));
  if (nota && nota.toLowerCase() !== nome.toLowerCase()) partes.push(nota);
  return partes.join(' · ');
}

/** Classe de cor de um saldo; zero fica neutro. */
export const tom = (minutos: number) => (Math.trunc(minutos) > 0 ? 'pos' : Math.trunc(minutos) < 0 ? 'neg' : '');

/** 'HH:MM' + minutos, sem passar para o dia vizinho. */
export function somarMinutos(hora: string, delta: number): string {
  const [h, m] = hora.split(':').map(Number);
  if (!hora || Number.isNaN(h + m)) return hora;
  const total = Math.min(1439, Math.max(0, h * 60 + m + delta));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
