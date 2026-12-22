import { useEffect, useState } from 'react';
import { api } from '../api';
import { dayjs } from '../util';

type Acesso = { ts: string; event: string; username: string; ip: string; user_agent: string | null };

const EVENTO: Record<string, { texto: string; problema?: boolean }> = {
  login_ok: { texto: 'entrou' },
  login_fail: { texto: 'errou a senha', problema: true },
  login_blocked: { texto: 'bloqueado por tentativas', problema: true },
  register_ok: { texto: 'criou a conta' },
  register_fail: { texto: 'cadastro recusado', problema: true },
  password_changed: { texto: 'trocou a senha' },
};

/** "iPhone", "Windows"… o bastante para reconhecer o próprio aparelho. */
function aparelho(ua: string | null): string {
  const achado = ua?.match(/iPhone|iPad|Android|Windows|Mac OS X|Linux/)?.[0];
  return achado === 'Mac OS X' ? 'Mac' : achado ?? 'outro';
}

export default function AccessLog() {
  const [linhas, setLinhas] = useState<Acesso[] | null>(null);
  const [soProblemas, setSoProblemas] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    api.get<Acesso[]>('/api/admin/access').then(setLinhas, (e) => setErro((e as Error).message));
  }, []);

  const visiveis = linhas?.filter((l) => !soProblemas || EVENTO[l.event]?.problema);

  return (
    <section className="card">
      <div className="card-title-row">
        <h3>Acessos</h3>
        <button className="link-btn" onClick={() => setSoProblemas(!soProblemas)}>
          {soProblemas ? 'mostrar todos' : 'só problemas'}
        </button>
      </div>
      <p className="muted small">Os 200 eventos mais recentes, guardados por até 90 dias.</p>
      {erro && <div className="error">{erro}</div>}
      {visiveis?.length === 0 && <p className="muted">Nada registrado.</p>}
      <ul className="access-list">
        {visiveis?.map((l, i) => (
          <li key={i} className={EVENTO[l.event]?.problema ? 'is-problem' : ''}>
            <span>
              <strong>@{l.username}</strong> {EVENTO[l.event]?.texto ?? l.event}
            </span>
            <span className="muted small">
              {dayjs(l.ts).format('DD/MM HH:mm')} · {aparelho(l.user_agent)} · {l.ip}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
