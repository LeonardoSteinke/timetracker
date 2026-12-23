import { useJobs } from '../jobsContext';
import { comTrabalho } from '../jobs';

/** Caixa "marcar em todos os trabalhos", só para quem tem mais de um ativo. */
export default function EmTodos({ marcado, onChange, disabled }: { marcado: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { jobs } = useJobs();
  if (jobs.filter((j) => !j.archived).length < 2) return null;
  return (
    <label className="check-row">
      <input type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      Valer para todos os trabalhos
    </label>
  );
}

/** Repete o pedido em cada trabalho ativo (ou só no da tela). */
export function useNosTrabalhos() {
  const { jobs } = useJobs();
  return async function <T extends { days?: number }>(url: string, todos: boolean, pedir: (url: string) => Promise<T>): Promise<T> {
    if (!todos) return pedir(url);
    let dias = 0;
    let ultimo!: T;
    for (const j of jobs.filter((x) => !x.archived)) {
      try {
        ultimo = await pedir(comTrabalho(url, j.id));
        dias += ultimo.days ?? 0;
      } catch (e) {
        // apagar o que um trabalho não tinha não é erro
        if ((e as { status?: number }).status !== 404) throw e;
      }
    }
    return { ...ultimo, days: dias };
  };
}
