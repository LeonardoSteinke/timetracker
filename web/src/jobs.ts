// Regras de qual trabalho está na tela. Sem React: é o que os testes exercitam.

export type Job = { id: number; name: string; archived: boolean; open: boolean; used?: boolean };

const DEPENDE = /^\/api\/(punches|reports|overrides|settings)([/?]|$)/;

/** Acrescenta `?job=` aos pedidos que dependem do trabalho. */
export function comTrabalho(url: string, jobId: number | null): string {
  if (jobId == null || !DEPENDE.test(url) || /[?&]job=/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}job=${jobId}`;
}

/** `null` com um trabalho só: os pedidos ficam como sempre foram. */
export function escolherTrabalho(jobs: Job[], guardado: number | null): number | null {
  if (jobs.length < 2) return null;
  if (jobs.some((j) => j.id === guardado)) return guardado;
  return (jobs.find((j) => !j.archived) ?? jobs[0]).id;
}

/** Pontos pendentes que pertencem à tela; os sem trabalho vêm de antes dele existir. */
export function filaDoTrabalho<T extends { job?: number }>(fila: T[], jobId: number | null): T[] {
  return jobId == null ? fila : fila.filter((p) => p.job == null || p.job === jobId);
}

const CHAVE = 'tt:job';

export function jobSelecionado(): number | null {
  try {
    return Number(localStorage.getItem(CHAVE)) || null;
  } catch {
    return null;
  }
}

export function guardarJob(id: number | null): void {
  try {
    if (id == null) localStorage.removeItem(CHAVE);
    else localStorage.setItem(CHAVE, String(id));
  } catch {
    // armazenamento bloqueado: vale o primeiro trabalho
  }
}
