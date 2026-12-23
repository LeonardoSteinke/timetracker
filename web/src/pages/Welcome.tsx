import { useRef, useState } from 'react';
import { useJobs } from '../jobsContext';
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
// no trabalho novo o nome ocupa o lugar da apresentação
const NOME = 2;
const SEMANAIS = [44, 40, 36, 30];
const INTERVALOS = [0, 15, 30, 60];

/**
 * Apresentação e assistente de jornada. `revendo` mostra só a apresentação;
 * `novoTrabalho` pede o nome e cria outro trabalho com a jornada escolhida.
 */
export default function Welcome({ revendo = false, novoTrabalho = false }: { revendo?: boolean; novoTrabalho?: boolean }) {
  const { user, atualizar } = useAuth();
  const navigate = useNavigate();
  const [passo, setPasso] = useState(novoTrabalho ? NOME : 0);
  const { escolher } = useJobs();
  const [nome, setNome] = useState('');
  // se a jornada falhar depois de criar, tentar de novo não cria outro
  const criado = useRef<number>();
  const inicio = novoTrabalho ? NOME : 0;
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
    if (novoTrabalho) return navigate('/config/trabalhos');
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
      if (novoTrabalho) criado.current ??= (await api.post<{ id: number }>('/api/jobs', { name: nome.trim() })).id;
      const url = novoTrabalho ? `/api/settings?job=${criado.current}` : '/api/settings';
      const atual = await api.get<Settings>(url);
      const salvo = await api.put<Settings>(url, {
        ...atual,
        // o fuso é da conta: um trabalho novo não mexe nele
        timezone: novoTrabalho ? atual.timezone : fusoDoAparelho(),
        min_break_minutes: intervalo,
        schedule: jornada,
        schedule_from: atual.schedules[0].effective_from,
      });
      if (novoTrabalho) {
        // escolher e sair juntos: a troca de trabalho remonta as telas
        escolher(criado.current!);
        return navigate('/');
      }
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
    passo === RESUMO ? (novoTrabalho ? 'Criar trabalho' : 'Salvar jornada') : passo === FIM ? 'Começar a usar' : revendo && passo === 2 ? 'Fechar' : 'Continuar';
  const bloqueado = salvando || (novoTrabalho && passo === NOME && !nome.trim()) || (passo === DIAS && !dias.length) || (passo === HORAS && !semanal);

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div className="welcome-top">
          <span>{novoTrabalho ? 'Novo trabalho' : passo < APRESENTACAO.length ? `${passo + 1} de 3` : passo < FIM ? 'Sua jornada' : ''}</span>
          {passo < FIM && !(revendo && passo === 2) && (
            <button type="button" className="link-btn" disabled={salvando} onClick={pular}>
              {revendo ? 'Fechar' : novoTrabalho ? 'Cancelar' : 'Pular'}
            </button>
          )}
        </div>

        {novoTrabalho && passo === NOME && (
          <>
            <h1>Qual é o outro trabalho?</h1>
            <p>Um nome curto para você reconhecer no seletor.</p>
            <label className="form">
              Nome
              <input value={nome} maxLength={40} autoFocus onChange={(e) => setNome(e.target.value)} />
            </label>
          </>
        )}

        {!novoTrabalho && passo < APRESENTACAO.length && (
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
          {passo > inicio && passo < FIM && (
            <button type="button" className="btn-secondary" disabled={salvando} onClick={() => setPasso(passo - 1)}>Voltar</button>
          )}
          <button type="button" className="btn-primary" disabled={bloqueado} onClick={avancar}>{rotulo}</button>
        </div>
      </div>
    </div>
  );
}
