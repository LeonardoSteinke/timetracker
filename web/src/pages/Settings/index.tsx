import { useEffect, useState } from 'react';
import { useJobs } from '../../jobsContext';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth';
import { AdminUser, api, InvitesResponse, Settings as TSettings } from '../../api';
import { useInstall } from '../../install';
import { estado } from '../../push';
import { readTheme, readView, THEME_META, VIEW_META } from '../../theme';
import { ScreenHeader } from '../../header';
import { fmtMin } from '../../util';

type Resumo = Partial<Record<'jornada' | 'fuso' | 'avisos' | 'convites' | 'contas', string>>;

/** O valor atual de cada ajuste; o que falhar (offline) só fica sem texto. */
function useResumo(admin: boolean): Resumo {
  const [resumo, setResumo] = useState<Resumo>({});
  useEffect(() => {
    const por = (parte: Resumo) => setResumo((r) => ({ ...r, ...parte }));
    const ignorar = () => {};
    api.get<TSettings>('/api/settings').then((s) => {
      const total = Object.values(s.schedule).reduce((a, d) => a + d.expected, 0);
      const cidade = s.timezone.split('/').pop()!.replace(/_/g, ' ');
      por({ jornada: `${fmtMin(total)} por semana`, fuso: `${cidade}, ${s.week_start === 1 ? 'segunda' : 'domingo'}` });
    }, ignorar);
    estado().then((e) => por({ avisos: !e.suportado ? 'indisponíveis' : e.ativo ? 'ligadas' : 'desligadas' }), ignorar);
    api.get<InvitesResponse>('/api/invites').then((i) => por({ convites: `${i.restantes} disponíveis` }), ignorar);
    if (admin) {
      api.get<AdminUser[]>('/api/admin/users').then((u) => por({ contas: `${u.length} ${u.length === 1 ? 'conta' : 'contas'}` }), ignorar);
    }
  }, [admin]);
  return resumo;
}

function Item({ to, title, value }: { to: string; title: string; value?: string }) {
  return (
    <Link to={to} className="set-item">
      <strong>{title}</strong>
      <span>{value}</span>
      <i aria-hidden="true">›</i>
    </Link>
  );
}

export default function Settings() {
  const { user, logout } = useAuth();
  const { standalone } = useInstall();
  const r = useResumo(!!user?.is_admin);
  const { jobs, job } = useJobs();
  const ativos = jobs.filter((j) => !j.archived).length;
  // com mais de um, a jornada mostrada é a do trabalho escolhido
  const trabalhos = jobs.length > 1 ? `${ativos} ${ativos === 1 ? 'ativo' : 'ativos'}, vendo ${jobs.find((j) => j.id === job)?.name ?? ''}` : 'um';

  return (
    <div className="page settings-page">
      <ScreenHeader title="Ajustes" />

      <Link to="/config/conta" className="set-me">
        <b aria-hidden="true">{user?.name.trim().charAt(0).toUpperCase()}</b>
        <span>
          <strong>{user?.name}</strong>
          <small>@{user?.username} · conta e senha</small>
        </span>
        <i aria-hidden="true">›</i>
      </Link>

      <h2>Seu trabalho</h2>
      <nav className="set-group">
        <Item to="/config/trabalhos" title="Trabalhos" value={trabalhos} />
        <Item to="/config/jornada" title="Jornada" value={r.jornada} />
        <Item to="/config/preferencias" title="Fuso e início da semana" value={r.fuso} />
      </nav>

      <h2>Este aparelho</h2>
      <nav className="set-group">
        <Item to="/config/notificacoes" title="Notificações" value={r.avisos} />
        <Item to="/config/temas" title="Temas" value={`${VIEW_META[readView()].name}, ${THEME_META[readTheme()].name}`} />
        <Item to="/boas-vindas" title="Primeiros passos" />
        <Item to="/config/aplicativo" title="Aplicativo" value={standalone ? 'instalado' : 'no navegador'} />
      </nav>

      <h2>Pessoas</h2>
      <nav className="set-group">
        <Item to="/config/convites" title="Convites" value={r.convites} />
        {!!user?.is_admin && <Item to="/usuarios" title="Usuários e acessos" value={r.contas} />}
      </nav>

      <button type="button" className="text-action danger" onClick={() => logout()}>
        Sair deste aparelho
      </button>
    </div>
  );
}
