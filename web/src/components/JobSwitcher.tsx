import { useLocation } from 'react-router-dom';
import { useJobs } from '../jobsContext';
import { temAlteracaoPendente } from '../pages/Settings/shared';

// telas cujo conteúdo é de um trabalho
const TELAS = /^\/($|semana|historico|dia\/|config\/jornada)/;

/** Seletor de trabalho; só existe para quem tem mais de um. */
export default function JobSwitcher() {
  const { jobs, job, escolher } = useJobs();
  const { pathname } = useLocation();
  const visiveis = jobs.filter((j) => !j.archived || j.id === job);
  // um encerrado aberto para consulta precisa do caminho de volta
  if (jobs.length < 2 || !TELAS.test(pathname)) return null;

  return (
    <nav className="job-switcher" aria-label="Trabalho">
      {visiveis.map((j) => (
        <button
          key={j.id}
          type="button"
          className="chip"
          aria-pressed={j.id === job}
          onClick={() => {
            if (j.id === job) return;
            if (temAlteracaoPendente() && !confirm('Há alterações não salvas. Trocar de trabalho mesmo assim?')) return;
            escolher(j.id);
          }}
        >
          {j.name}
          {j.archived && ' (encerrado)'}
          {j.open && <i className="job-open" role="img" aria-label="registro aberto" />}
        </button>
      ))}
    </nav>
  );
}
