/** Contas do dia sobre horários 'HH:MM': o tipo vem da ordem (entrada, saída, …). */
const emMinutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/** "08:30–12:00, 13:00 sem saída · 3h30" */
export function resumoDia(horas: string[]): string {
  if (!horas.length) return 'sem registros';
  const h = [...horas].sort();
  const trechos: string[] = [];
  let total = 0;
  for (let i = 0; i < h.length; i += 2) {
    if (h[i + 1]) {
      trechos.push(`${h[i]}–${h[i + 1]}`);
      total += emMinutos(h[i + 1]) - emMinutos(h[i]);
    } else {
      trechos.push(`${h[i]} sem saída`);
    }
  }
  return `${trechos.join(', ')} · ${Math.floor(total / 60)}h${String(total % 60).padStart(2, '0')}`;
}

/** Menor intervalo abaixo do mínimo que encoste num dos horários novos, ou null. */
export function intervaloMenor(atuais: string[], novas: string[], minimo: number): number | null {
  const h = [...atuais, ...novas].sort();
  let menor: number | null = null;
  // intervalo = do índice ímpar (saída) ao par seguinte (entrada)
  for (let i = 1; i + 1 < h.length; i += 2) {
    if (!novas.includes(h[i]) && !novas.includes(h[i + 1])) continue;
    const min = emMinutos(h[i + 1]) - emMinutos(h[i]);
    if (min < minimo && (menor == null || min < menor)) menor = min;
  }
  return menor;
}
