import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { guardarJob, Job } from '../../jobs';
import { useJobs } from '../../jobsContext';
import { SettingsHeader } from './shared';

export default function SettingsTrabalhos() {
  const { jobs, escolher, recarregar } = useJobs();
  const navigate = useNavigate();
  const [renomeando, setRenomeando] = useState<number | null>(null);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);
  const ativos = jobs.filter((j) => !j.archived).length;

  async function fazer(acao: () => Promise<unknown>) {
    setErro('');
    setBusy(true);
    try {
      await acao();
      await recarregar();
      setRenomeando(null);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const abrir = (j: Job) => {
    // com um só não há escolha a guardar
    if (jobs.length > 1) escolher(j.id);
    else guardarJob(null);
    navigate('/historico');
  };

  return (
    <div className="page settings-page">
      <SettingsHeader title="Trabalhos" />
      <p className="muted theme-intro">Cada trabalho tem seus pontos, sua jornada e seu banco de horas.</p>

      {jobs.map((j) => (
        <section className="card" key={j.id}>
          {renomeando === j.id ? (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                fazer(() => api.patch(`/api/jobs/${j.id}`, { name: nome.trim() }));
              }}
            >
              <label>
                Nome
                <input value={nome} maxLength={40} required autoFocus onChange={(e) => setNome(e.target.value)} />
              </label>
              <button className="btn-primary" disabled={busy || !nome.trim()}>Salvar nome</button>
            </form>
          ) : (
            <div className="card-title-row">
              <h3>{j.name}</h3>
              {j.archived && <span className="badge">encerrado</span>}
            </div>
          )}
          <div className="user-actions">
            <button type="button" className="link-btn" onClick={() => abrir(j)}>Ver histórico</button>
            <button type="button" className="link-btn" disabled={busy} onClick={() => { setRenomeando(j.id); setNome(j.name); }}>
              Renomear
            </button>
            {j.archived ? (
              <button type="button" className="link-btn" disabled={busy} onClick={() => fazer(() => api.patch(`/api/jobs/${j.id}`, { archived: false }))}>
                Reativar
              </button>
            ) : (
              ativos > 1 && (
                <button
                  type="button"
                  className="link-btn"
                  disabled={busy}
                  onClick={() =>
                    confirm(`Encerrar "${j.name}"? ${j.open ? 'Há um registro aberto hoje. ' : ''}Ele sai do seletor e o histórico continua aqui.`) &&
                    fazer(() => api.patch(`/api/jobs/${j.id}`, { archived: true }))
                  }
                >
                  Encerrar
                </button>
              )
            )}
            {!j.used && jobs.length > 1 && (j.archived || ativos > 1) && (
              <button
                type="button"
                className="link-btn danger"
                disabled={busy}
                onClick={() => confirm(`Excluir "${j.name}"?`) && fazer(() => api.del(`/api/jobs/${j.id}`))}
              >
                Excluir
              </button>
            )}
          </div>
        </section>
      ))}

      {erro && <div className="error">{erro}</div>}
      <Link to="/config/trabalhos/novo" className="btn-primary job-add">Adicionar trabalho</Link>
    </div>
  );
}
