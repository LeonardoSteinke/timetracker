import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, Settings } from '../api';
import { useAuth } from '../auth';
import { cacheSettings } from '../offline';
import { fmtMin, WEEKDAYS_LONG } from '../util';
import { diaDe, Jornada, montarJornada, ORDEM_DIAS } from '../views';
import { fusoDoAparelho, HourMinInput } from './Settings/shared';

const APRESENTACAO = [
  {
    titulo: 'Bata o ponto em um toque',
    texto: [
      'Na tela Hoje, registre a entrada e a saída. Saiu para almoçar? A saída e a entrada seguinte viram o intervalo.',
      'Esqueceu ou errou o horário? Toque no registro para corrigir. Sem internet o ponto é guardado e enviado depois.',
    ],
  },
  {
    titulo: 'O banco de horas se calcula sozinho',
    texto: [
      'O que passa da sua jornada vira saldo positivo; o que falta, saldo a compensar. O dia de hoje só conta como devido depois de encerrado.',
      'Ele começa a contar no seu primeiro registro. Veja a semana em Semana e o mês em Histórico.',
    ],
  },
  {
    titulo: 'Férias, folgas e feriados',
    texto: [
      'Marque o dia no Histórico ou um período inteiro de uma vez. Dias marcados não geram horas devidas.',
      'Se você trabalhar num deles, o tempo entra como saldo.',
    ],
  },
];
const [DIAS, HORAS, INTERVALO, RESUMO, FIM] = [3, 4, 5, 6, 7];
const SEMANAIS = [44, 40, 36, 30];
const INTERVALOS = [0, 15, 30, 60];

/** Apresentação e assistente de jornada. `revendo` mostra só a apresentação. */
export default function Welcome({ revendo = false }: { revendo?: boolean }) {
  const { user, atualizar } = useAuth();
  const navigate = useNavigate();
  const [passo, setPasso] = useState(0);
  const [dias, setDias] = useState([1, 2, 3, 4, 5]);
  const [semanal, setSemanal] = useState(44 * 60);
  const [intervalo, setIntervalo] = useState(30);
  const [jornada, setJornada] = useState<Jornada>({});
  const [ajustando, setAjustando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const total = ORDEM_DIAS.reduce((soma, wd) => soma + diaDe(jornada, wd).expected, 0);

  function sair(destino: string) {
    atualizar({ ...user!, onboarded: 1 });
    navigate(destino);
  }

  async function tentar(acao: () => Promise<void>) {
    setErro('');
    setSalvando(true);
    try {
      await acao();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  const pular = () => {
    if (revendo) return navigate('/config');
    // depois de salvar a jornada o servidor já sabe que terminou
    if (passo === FIM) return sair('/');
    tentar(async () => {
      await api.post('/api/auth/onboarded');
      sair('/');
    });
  };

  const salvar = () =>
    tentar(async () => {
      const atual = await api.get<Settings>('/api/settings');
      const salvo = await api.put<Settings>('/api/settings', {
        ...atual,
        timezone: fusoDoAparelho(),
        min_break_minutes: intervalo,
        schedule: jornada,
        schedule_from: atual.schedules[0].effective_from,
      });
      cacheSettings(salvo);
      await api.post('/api/auth/onboarded');
      setPasso(FIM);
    });

  function avancar() {
    if (revendo && passo === APRESENTACAO.length - 1) return navigate('/config');
    if (passo === INTERVALO) {
      setJornada(montarJornada(dias, semanal));
      setAjustando(false);
    }
    if (passo === RESUMO) return salvar();
    if (passo === FIM) return sair('/');
    setPasso(passo + 1);
  }

  const rotulo =
    passo === RESUMO ? 'Salvar jornada' : passo === FIM ? 'Começar a usar' : revendo && passo === 2 ? 'Fechar' : 'Continuar';
  const bloqueado = salvando || (passo === DIAS && !dias.length) || (passo === HORAS && !semanal);

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div className="welcome-top">
          <span>{passo < APRESENTACAO.length ? `${passo + 1} de 3` : passo < FIM ? 'Sua jornada' : ''}</span>
          {passo < FIM && !(revendo && passo === 2) && (
            <button type="button" className="link-btn" disabled={salvando} onClick={pular}>
              {revendo ? 'Fechar' : 'Pular'}
            </button>
          )}
        </div>

        {passo < APRESENTACAO.length && (
          <>
            <h1>{APRESENTACAO[passo].titulo}</h1>
            {APRESENTACAO[passo].texto.map((t) => <p key={t}>{t}</p>)}
          </>
        )}

        {passo === DIAS && (
          <>
            <h1>Que dias você trabalha?</h1>
            <div className="chips">
              {ORDEM_DIAS.map((wd) => (
                <button
                  key={wd}
                  type="button"
                  className="chip"
                  aria-pressed={dias.includes(wd)}
                  onClick={() => setDias(dias.includes(wd) ? dias.filter((d) => d !== wd) : [...dias, wd])}
                >
                  {WEEKDAYS_LONG[wd].slice(0, 3)}
                </button>
              ))}
            </div>
          </>
        )}

        {passo === HORAS && (
          <>
            <h1>Quantas horas por semana?</h1>
            <div className="chips">
              {SEMANAIS.map((h) => (
                <button key={h} type="button" className="chip" aria-pressed={semanal === h * 60} onClick={() => setSemanal(h * 60)}>
                  {h}h
                </button>
              ))}
            </div>
            <p>Ou outro valor:</p>
            <HourMinInput minutes={semanal} onChange={(m) => setSemanal(Math.min(m, dias.length * 1440))} />
          </>
        )}

        {passo === INTERVALO && (
          <>
            <h1>Qual o seu intervalo mínimo?</h1>
            <p>Se você voltar antes disso, o app avisa antes de registrar.</p>
            <div className="chips">
              {INTERVALOS.map((m) => (
                <button key={m} type="button" className="chip" aria-pressed={intervalo === m} onClick={() => setIntervalo(m)}>
                  {m ? `${m} min` : 'Não avisar'}
                </button>
              ))}
            </div>
          </>
        )}

        {passo === RESUMO && (
          <>
            <h1>Confira sua jornada</h1>
            <p>
              <strong>{fmtMin(total)} por semana</strong>
              {intervalo ? `, com intervalo mínimo de ${intervalo} min.` : ', sem aviso de intervalo.'}
            </p>
            <ul className="welcome-days">
              {ORDEM_DIAS.filter((wd) => dias.includes(wd)).map((wd) => (
                <li key={wd}>
                  <span>{WEEKDAYS_LONG[wd]}</span>
                  {ajustando ? (
                    <HourMinInput
                      minutes={diaDe(jornada, wd).expected}
                      onChange={(m) => setJornada({ ...jornada, [wd]: { ...diaDe(jornada, wd), expected: m } })}
                    />
                  ) : (
                    <strong>{fmtMin(diaDe(jornada, wd).expected)}</strong>
                  )}
                </li>
              ))}
            </ul>
            {!ajustando && (
              <button type="button" className="link-btn" onClick={() => setAjustando(true)}>Ajustar dia a dia</button>
            )}
            <p className="muted small">Dá para mudar depois em Ajustes, Jornada.</p>
          </>
        )}

        {passo === FIM && (
          <>
            <h1>Tudo pronto</h1>
            <p>Para abrir como um aplicativo, adicione à tela de início: no iPhone, pelo botão Compartilhar do Safari; no Android, pelo menu do navegador.</p>
            <p>O app também pode avisar quando a jornada fechar e quando o intervalo mínimo terminar.</p>
            <button type="button" className="btn-secondary" onClick={() => sair('/config/notificacoes')}>Ligar avisos</button>
          </>
        )}

        {erro && <div className="error">{erro}</div>}

        <div className="welcome-nav">
          {passo > 0 && passo < FIM && (
            <button type="button" className="btn-secondary" disabled={salvando} onClick={() => setPasso(passo - 1)}>Voltar</button>
          )}
          <button type="button" className="btn-primary" disabled={bloqueado} onClick={avancar}>{rotulo}</button>
        </div>
      </div>
    </div>
  );
}
