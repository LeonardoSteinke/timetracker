import EditarRegistro from '../components/EditarRegistro';
import { PONTOS_MUDARAM } from '../desfazer';
import { useCallback, useEffect, useRef, useState } from 'react';
import { filaDoTrabalho, jobSelecionado } from '../jobs';
import { hojePendente, tom } from '../views';
import { api, Punch, PunchKind, TodayResponse } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../icons';
import { readView } from '../theme';
import TimelineView from './TimelineView';
import {
  cacheToday,
  enfileirar,
  enviarFila,
  getCachedToday,
  getFila,
  isNetworkError,
  juntarPendentes,
  subscribe,
  subscribeOnline,
} from '../offline';
import {
  fmtClock,
  fmtHora,
  fmtMin,
  fmtSigned,
  fmtDataLonga,
  horaNoFuso,
  isoFromLocal,
  noMinutoCheio,
  remainingWithBreak,
} from '../util';

type LiveState = 'off' | 'working';

/**
 * Recalcula worked/break ao vivo (em segundos). Mesma regra do servidor: os
 * pontos alternam entrada/saída, trabalhado é a soma dos pares e intervalo é o
 * buraco entre uma saída e a entrada seguinte.
 *
 * `abertoSec` é o intervalo em andamento — o tempo desde a última saída, que só
 * vira intervalo fechado quando a entrada seguinte chega. O contador na tela
 * precisa dele para começar a rodar assim que se sai para o almoço.
 */
function liveCompute(punches: Punch[], nowMs: number) {
  const sorted = [...punches].sort((a, b) => a.ts.localeCompare(b.ts));
  let worked = 0;
  let brk = 0;
  for (let i = 0; i < sorted.length; i += 2) {
    const entrada = Date.parse(sorted[i].ts);
    const saidaPunch = sorted[i + 1];
    const saida = saidaPunch ? Date.parse(saidaPunch.ts) : nowMs;
    if (saida > entrada) worked += saida - entrada;

    const proximaEntrada = sorted[i + 2];
    if (saidaPunch && proximaEntrada) {
      const gap = Date.parse(proximaEntrada.ts) - saida;
      if (gap > 0) brk += gap;
    }
  }
  const state: LiveState = sorted.length % 2 === 1 ? 'working' : 'off';
  const ultima = sorted[sorted.length - 1];
  const abertoMs = state === 'off' && ultima ? Math.max(0, nowMs - Date.parse(ultima.ts)) : 0;
  return { workedSec: worked / 1000, breakSec: brk / 1000, abertoSec: abertoMs / 1000, state };
}

/**
 * Minutos do intervalo que um ponto novo em `ts` fecha (ou abre), quando ele
 * fica abaixo do mínimo — senão `null`. Espelha o `shortBreakAround` do
 * servidor: como o tipo vem da posição, índice par é entrada e fecha o
 * intervalo anterior; ímpar é saída e abre o intervalo até a entrada seguinte.
 */
function intervaloCurto(punches: Punch[], ts: string, minimo: number): number | null {
  if (!minimo) return null;
  const sorted = [...punches, { ts } as Punch].sort((a, b) => a.ts.localeCompare(b.ts));
  const idx = sorted.findIndex((p) => p.ts === ts);
  const vizinho = idx % 2 === 0 ? sorted[idx - 1] : sorted[idx + 1];
  if (!vizinho) return null;
  const min = Math.round(Math.abs(Date.parse(ts) - Date.parse(vizinho.ts)) / 60000);
  return min < minimo ? min : null;
}

/** Acima disso o cronômetro de intervalo em andamento some da tela. */
const TETO_INTERVALO_SEC = 2 * 60 * 60;

const STATUS_LABEL: Record<LiveState, string> = {
  off: 'Fora do expediente',
  working: 'Trabalhando',
};

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState<TodayResponse | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Ponto pendente de confirmação: o popup deixa ajustar a hora antes de gravar.
  const [pending, setPending] = useState<PunchKind | null>(null);
  const [pendingTime, setPendingTime] = useState('');
  const [editando, setEditando] = useState<Punch | null>(null);
  // Sem servidor: os números da tela vêm do último retrato + fila local.
  const [semRede, setSemRede] = useState(false);
  const [fila, setFila] = useState(() => getFila(user?.id));
  const tick = useRef<number>();

  const load = useCallback(async () => {
    try {
      const fresco = await api.get<TodayResponse>('/api/punches/today');
      cacheToday(fresco);
      setData(fresco);
      setSemRede(false);
      setError('');
    } catch (e) {
      if (!isNetworkError(e)) {
        setError((e as Error).message);
        return;
      }
      setSemRede(true);
      setData((atual) => getCachedToday() ?? atual);
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(PONTOS_MUDARAM, load);
    return () => window.removeEventListener(PONTOS_MUDARAM, load);
  }, [load]);

  // Fila local: redesenha quando um ponto entra ou sai dela.
  useEffect(() => {
    if (!user) return;
    let previous = getFila(user.id).length;
    setFila(getFila(user.id));
    return subscribe(() => {
      const current = getFila(user.id);
      setFila(current);
      if (current.length < previous) load();
      previous = current.length;
    });
  }, [user, load]);

  useEffect(() => {
    const aoVoltar = () => navigator.onLine && load();
    window.addEventListener('online', aoVoltar);
    return () => window.removeEventListener('online', aoVoltar);
  }, [load]);

  useEffect(() => subscribeOnline(() => setSemRede(!navigator.onLine)), []);

  useEffect(() => {
    tick.current = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick.current);
  }, []);

  /**
   * O celular congela a página enquanto o app fica em segundo plano — é o que
   * acontece no intervalo do almoço: o `setInterval` para de disparar e, ao
   * voltar, o cronômetro está parado na hora em que a tela apagou. Ao reaparecer
   * (ou reganhar o foco) acertamos o relógio na hora e recarregamos o dia.
   */
  useEffect(() => {
    const acordar = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      load();
    };
    document.addEventListener('visibilitychange', acordar);
    window.addEventListener('focus', acordar);
    window.addEventListener('pageshow', acordar);
    return () => {
      document.removeEventListener('visibilitychange', acordar);
      window.removeEventListener('focus', acordar);
      window.removeEventListener('pageshow', acordar);
    };
  }, [load]);

  // Intervalo mínimo configurado nos Ajustes. Retrato antigo do cache offline
  // pode não trazer o campo — aí vale o padrão de 30 min.
  const minimoIntervalo = data?.minBreakMinutes ?? 30;
  // Idem para a flag de considerar esse mínimo na previsão de saída.
  const considerarIntervaloNaPrevisao = data?.predictMinBreak ?? true;

  /** Abre a confirmação já com a hora de agora — é só confirmar no caso normal. */
  function ask(kind: PunchKind) {
    if (!data) return;
    setPendingTime(horaNoFuso(new Date().toISOString(), data.timezone));
    setPending(kind);
  }

  /**
   * O ponto sempre entra primeiro na fila local e só depois vai para o
   * servidor: com conexão a diferença é de milissegundos, e sem conexão o
   * registro não se perde. O `clientId` da fila impede duplicata no reenvio.
   */
  async function confirmPunch() {
    if (!pending || !data || !user) return;
    // Hora intocada → agora; ajustada → hora escolhida. Sempre no minuto cheio:
    // é 'HH:MM' que aparece na tela, então é 'HH:MM' que tem que ser gravado.
    const agora = horaNoFuso(new Date().toISOString(), data.timezone);
    const ts =
      pendingTime === agora
        ? noMinutoCheio(new Date().toISOString())
        : isoFromLocal(data.today.date, pendingTime, data.timezone);

    // Intervalo curto demais: avisa antes de gravar. A conta é feita aqui (e não
    // só no servidor) para o aviso também aparecer offline.
    const curto = intervaloCurto(juntarPendentes(data, fila).today.punches, ts, minimoIntervalo);
    const forcar = curto != null;
    if (curto != null) {
      const ok = confirm(
        `Este ponto fecha um intervalo de ${curto} min, menor que o mínimo de ${minimoIntervalo} min. Registrar mesmo assim?`
      );
      if (!ok) return;
    }

    setBusy(true);
    setError('');
    try {
      enfileirar(user.id, ts, null, forcar);
      setPending(null);
      await enviarFila(user.id);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return semRede ? (
      <div className="center-screen">
        <p className="muted center">
          Sem conexão e sem dados guardados neste aparelho.
          <br />
          Abra o app uma vez com internet para poder usá-lo offline.
        </p>
      </div>
    ) : (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    );
  }

  const view = juntarPendentes(data, filaDoTrabalho(fila, jobSelecionado()));
  const punches = view.today.punches;
  const live = liveCompute(punches, now);
  const workedMin = live.workedSec / 60;
  const expected = view.today.expectedMinutes;
  // Saiu no meio da jornada → está no intervalo, e ele já conta a partir de
  // agora. Depois de cumprir o previsto a saída é fim de expediente, não
  // intervalo — aí o contador não roda mais. Passando do teto, também não:
  // quem está fora há mais de duas horas não está no almoço, e o cronômetro
  // subindo sozinho só confunde.
  const noIntervalo =
    minimoIntervalo > 0 &&
    live.state === 'off' &&
    punches.length > 0 &&
    workedMin < expected &&
    live.abertoSec <= TETO_INTERVALO_SEC;
  const intervaloSec = live.breakSec + (noIntervalo ? live.abertoSec : 0);
  const faltaIntervalo = Math.max(0, minimoIntervalo - live.abertoSec / 60);
  const dayBalance = workedMin - expected;
  const pendente = hojePendente({ ...view.today, workedMinutes: workedMin, open: live.state === 'working' }, now);
  const bancoResolvido = view.totalBalance - (pendente ? view.today.balance : 0);
  // Quanto falta para a jornada fechar a partir de agora. Com a flag ligada,
  // quem ainda não completou o intervalo mínimo vê esse tempo somado — o
  // intervalo vai acontecer de qualquer jeito, e nunca pode ser mais curto que
  // o mínimo, então a previsão não pode contar menos do que ele.
  const remaining = remainingWithBreak(
    workedMin,
    expected,
    intervaloSec / 60,
    minimoIntervalo,
    considerarIntervaloNaPrevisao
  );
  // Horário em que a jornada fecha se o dia seguir a partir de agora — enquanto
  // está no intervalo a previsão vai empurrando junto.
  const saidaPrevista =
    punches.length > 0 && expected > 0 && remaining > 0
      ? horaNoFuso(new Date(now + remaining * 60000).toISOString(), view.timezone)
      : null;
  const tol = 0; // saldo do dia exibido "cru"; tolerância aparece no total/relatórios
  void tol;

  const confirmacao = pending && (
    <ConfirmPunch
      kind={pending}
      date={view.today.date}
      time={pendingTime}
      busy={busy}
      onTime={setPendingTime}
      onCancel={() => setPending(null)}
      onConfirm={confirmPunch}
    />
  );

  const edicao = editando && (
    <EditarRegistro
      alvo={editando}
      date={view.today.date}
      timezone={view.timezone}
      punches={punches}
      minimo={minimoIntervalo}
      onClose={() => setEditando(null)}
      onChanged={load}
    />
  );

  if (readView() === 'linha') {
    return (
      <>
        <TimelineView
          date={view.today.date}
          timezone={view.timezone}
          punches={punches}
          nowMs={now}
          workedSec={live.workedSec}
          pauseSec={live.abertoSec}
          expected={expected}
          remaining={remaining}
          onBreak={noIntervalo}
          totalBalance={view.totalBalance}
          todayBalance={view.today.balance}
          override={view.today.override}
          stale={semRede}
          busy={busy}
          error={error}
          onPunch={ask}
          onEdit={setEditando}
        />
        {confirmacao}
      {edicao}
      </>
    );
  }

  return (
    <div className="page dashboard-page">
      <header className="page-header">
        <div>
          <div className="eyebrow">Seu expediente</div>
          <div className="hello">Olá, {user?.name.split(' ')[0]}</div>
          <div className="muted small">{fmtDataLonga(view.today.date)}</div>
        </div>
      </header>

      <section className={`clock-card state-${live.state}`}>
        <div className="clock-face" aria-hidden="true"><span /><span /><span /><span /></div>
        <div className="status-pill"><i />{STATUS_LABEL[live.state]}</div>
        <div className="big-clock">{fmtClock(live.workedSec)}</div>
        <div className="clock-caption">tempo trabalhado hoje</div>

        <div className="mini-stats">
          <div>
            <span className="mini-value">
              {saidaPrevista ?? (punches.length > 0 && expected > 0 ? '✓' : '—')}
            </span>
            <span className="mini-label">saída prevista</span>
          </div>
          <div>
            <span className="mini-value">{fmtMin(intervaloSec / 60)}</span>
            {/* o ícone marca que o contador está rodando agora */}
            <span className="mini-label">
              intervalo{noIntervalo && <> <Icon name="timer" /></>}
            </span>
          </div>
          <div>
            <span className={`mini-value ${punches.length && !pendente ? tom(dayBalance) : ''}`}>
              {punches.length > 0 ? fmtSigned(dayBalance) : '—'}
            </span>
            <span className="mini-label">saldo dia</span>
          </div>
        </div>
      </section>

      <section className="actions">
        {live.state === 'off' ? (
          <button className="btn-big btn-in" disabled={busy} onClick={() => ask('clock_in')}>
            <span className="action-symbol" aria-hidden="true">↳</span> Registrar entrada
          </button>
        ) : (
          <button className="btn-big btn-out" disabled={busy} onClick={() => ask('clock_out')}>
            <span className="action-symbol" aria-hidden="true">■</span> Registrar saída
          </button>
        )}
        <p className="muted small center">
          {noIntervalo ? (
            faltaIntervalo > 0 ? (
              <>
                No intervalo há <strong>{fmtClock(live.abertoSec)}</strong> — faltam{' '}
                {Math.ceil(faltaIntervalo)} min para o mínimo de {minimoIntervalo} min.
              </>
            ) : (
              <>
                No intervalo há <strong>{fmtClock(live.abertoSec)}</strong> — o mínimo de{' '}
                {minimoIntervalo} min já foi cumprido.
              </>
            )
          ) : live.state === 'off' ? (
            'Saiu para o almoço? A saída e a entrada seguinte viram intervalo.'
          ) : (
            'A próxima saída fecha a sessão — o tempo até a entrada seguinte conta como intervalo.'
          )}
        </p>
      </section>

      {confirmacao}
      {edicao}

      {error && <div className="error">{error}</div>}

      <section className="card">
        <div className="card-title-row">
          <h3>Registros de hoje</h3>
          <span className="badge" title={semRede ? 'último valor sincronizado' : undefined}>
            {pendente ? 'até ontem' : 'saldo total'} {fmtSigned(bancoResolvido)}
            {semRede && '*'}
          </span>
        </div>
        {punches.length === 0 ? (
          <p className="muted">Nenhum registro ainda. Bata o ponto para começar.</p>
        ) : (
          <ul className="punch-list">
            {[...punches]
              .sort((a, b) => a.ts.localeCompare(b.ts))
              .map((p) => (
                <PunchRow key={p.id} p={p} onEdit={setEditando} />
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * Confirmação do ponto. O horário vem preenchido com agora — confirmar direto é
 * o caminho normal; mexer no campo é o que grava um ponto retroativo do dia.
 */
function ConfirmPunch({
  kind,
  date,
  time,
  busy,
  onTime,
  onCancel,
  onConfirm,
}: {
  kind: PunchKind;
  date: string;
  time: string;
  busy: boolean;
  onTime: (t: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>{KIND_META[kind].label}</h3>
        <p className="muted small">{fmtDataLonga(date)}</p>
        <input
          type="time"
          className="modal-time"
          value={time}
          onChange={(e) => onTime(e.target.value)}
          disabled={busy}
          aria-label="horário do registro"
        />
        <p className="muted small">Ajuste a hora para registrar um ponto que você esqueceu.</p>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={onConfirm} disabled={busy || !time}>
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

const KIND_META: Record<PunchKind, { label: string; cls: string }> = {
  clock_in: { label: 'Entrada', cls: 'k-in' },
  clock_out: { label: 'Saída', cls: 'k-out' },
};

function PunchRow({ p, onEdit }: { p: Punch; onEdit: (p: Punch) => void }) {
  const meta = KIND_META[p.kind];
  return (
    <li>
      <button type="button" className={`punch-row${p.pending ? ' is-pending' : ''}`} aria-label={`Editar ${meta.label} das ${fmtHora(p.ts)}`} onClick={() => onEdit(p)}>
        <span className={`dot ${meta.cls}`} />
        <span className="punch-label">{meta.label}</span>
        <span className="punch-time">{fmtHora(p.ts)}</span>
        {p.pending && (
          <span className="pending-tag" title="aguardando envio" aria-label="aguardando envio">
            <Icon name="timer" />
          </span>
        )}
        <i aria-hidden="true">›</i>
      </button>
    </li>
  );
}
