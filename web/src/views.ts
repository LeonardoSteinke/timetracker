/** Contas das telas Semana e Histórico, fora do React para poderem ser testadas. */
import type { DaySummary } from './api';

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

/**
 * Saldo da semana. Hoje só entra depois de resolvido (saída batida ou jornada
 * cumprida): antes disso o dia ainda "deve" horas que estão por vir.
 */
export function saldoSemana(dias: DaySummary[], hoje: string): { minutos: number; ateOntem: boolean } {
  let minutos = 0;
  let ateOntem = false;
  for (const d of dias) {
    const pendente =
      d.date === hoje &&
      d.workedMinutes < d.expectedMinutes &&
      (d.open || d.workedMinutes === 0);
    if (pendente) ateOntem = true;
    else if (d.counted) minutos += d.balance;
  }
  return { minutos, ateOntem };
}

/** 'HH:MM' + minutos, sem passar para o dia vizinho. */
export function somarMinutos(hora: string, delta: number): string {
  const [h, m] = hora.split(':').map(Number);
  if (!hora || Number.isNaN(h + m)) return hora;
  const total = Math.min(1439, Math.max(0, h * 60 + m + delta));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
