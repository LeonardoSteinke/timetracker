import { Link } from 'react-router-dom';
import type { DayOverride, Punch, PunchKind } from '../api';
import { rotuloExcecao } from '../views';
import { buildTimeline, type TimelineRow } from '../timeline';
import { dayjs, fmtClock, fmtMin, fmtSigned, horaNoFuso, OVERRIDE_LABEL } from '../util';

const ROTULO: Record<PunchKind, string> = { clock_in: 'Entrada', clock_out: 'Saída' };

export default function TimelineView({
  date, timezone, punches, nowMs, workedSec, pauseSec, expected, remaining, onBreak,
  totalBalance, todayBalance, override, stale, busy, error, onPunch, onChanged,
}: {
  date: string;
  timezone: string;
  punches: Punch[];
  nowMs: number;
  workedSec: number;
  pauseSec: number;
  expected: number;
  remaining: number;
  onBreak: boolean;
  totalBalance: number;
  todayBalance: number;
  override: DayOverride | null;
  stale: boolean;
  busy: boolean;
  error: string;
  onPunch: (kind: PunchKind) => void;
  onChanged: () => void;
}) {
  const t = buildTimeline({ punches, nowMs, expected, remaining, onBreak });
  const hora = (ms: number) => horaNoFuso(new Date(ms).toISOString(), timezone);
  const trabalhado = workedSec / 60;
  const cumprida = expected > 0 && trabalhado >= expected;
  const aberto = t.mode === 'working' || t.mode === 'break';
  const excecao = rotuloExcecao(override);
  const alem = expected > 0 && trabalhado - expected >= 1 ? ` ${fmtMin(trabalhado - expected)} além dela.` : '';

  let destaque: string;
  let legenda: string;
  let linha: string;
  if (t.mode === 'break') {
    destaque = `${t.pause} min`;
    legenda = 'de intervalo';
    linha = t.exitMs ? `Voltando agora, você sai às ${hora(t.exitMs)}.` : 'Jornada cumprida.';
  } else if (t.mode === 'working' && t.exitMs) {
    destaque = hora(t.exitMs);
    legenda = 'saída prevista';
    linha = `Faltam ${fmtMin(Math.ceil(Math.max(0, expected - trabalhado)))} para fechar as ${fmtMin(expected)} de hoje.`;
  } else if (t.mode === 'empty') {
    destaque = expected > 0 ? fmtMin(expected) : override ? OVERRIDE_LABEL[override.kind] : 'Livre';
    legenda = expected > 0 ? 'de jornada hoje' : override ? 'hoje' : 'sem jornada hoje';
    linha = override && excecao !== OVERRIDE_LABEL[override.kind] ? `${excecao}. Nenhum registro ainda.` : 'Nenhum registro ainda.';
  } else {
    destaque = fmtMin(trabalhado);
    legenda = 'trabalhadas hoje';
    linha = expected === 0
      ? `${excecao || 'Sem jornada hoje'}: o que você trabalhar entra como saldo.`
      : cumprida
        ? `Jornada cumprida.${alem}`
        : `Faltaram ${fmtMin(Math.ceil(expected - trabalhado))} para as ${fmtMin(expected)}.`;
  }

  // Com o dia aberto o saldo de hoje ainda é parcial: fica de fora da conta.
  const parcial = (aberto || t.mode === 'empty') && expected > 0 && !cumprida;
  const banco = parcial ? totalBalance - todayBalance : totalBalance;

  async function acaoPendente(p: Punch) {
    if (!p.clientId || !confirm('Este ponto ainda não foi enviado. Remover?')) return;
    const { descartar } = await import('../offline');
    descartar(p.clientId);
    onChanged();
  }

  function renderRow(row: TimelineRow, i: number) {
    if (row.type === 'segment') {
      const texto = row.kind === 'ahead'
        ? `${fmtMin(row.minutes)} pela frente`
        : row.minutes === 0
          ? ''
          : row.kind === 'break' ? `${fmtMin(row.minutes)} de intervalo` : `${fmtMin(row.minutes)} trabalhadas`;
      return (
        <li key={i} className={`tl-row tl-segment is-${row.kind}`} style={{ flexGrow: Math.max(1, row.minutes) }}>
          <span /><span className="tl-rail" /><span>{texto}</span>
        </li>
      );
    }
    const paused = row.type === 'now' && t.mode === 'break';
    let conteudo;
    if (row.type === 'now') {
      conteudo = (
        <span className="tl-event">
          <span>{paused ? 'No intervalo' : 'Trabalhando'}</span>
          <span>{fmtClock(paused ? pauseSec : workedSec)}</span>
        </span>
      );
    } else if (row.type === 'end') {
      conteudo = <span className="tl-event">Fecha a jornada</span>;
    } else if (row.punch.pending) {
      conteudo = (
        <button type="button" className="tl-event link-btn" onClick={() => void acaoPendente(row.punch)}>
          <span>{ROTULO[row.punch.kind]}, aguardando envio</span><i aria-hidden="true">›</i>
        </button>
      );
    } else {
      conteudo = (
        <Link className="tl-event" to={`/dia/${date}?editar=${row.punch.id}`} aria-label={`Editar ${ROTULO[row.punch.kind]} das ${hora(row.ms)}`}>
          <span>{ROTULO[row.punch.kind]}</span><i aria-hidden="true">›</i>
        </Link>
      );
    }
    return (
      <li key={i} className={`tl-row is-${row.type}${paused ? ' is-paused' : ''}`}>
        <span className="tl-time">{hora(row.ms)}</span>
        <span className="tl-rail"><span className="tl-dot" /></span>
        {conteudo}
      </li>
    );
  }

  const registrando: PunchKind = t.mode === 'working' ? 'clock_out' : 'clock_in';
  const quieto = t.mode === 'closed' && cumprida;

  return (
    <div className="page timeline-page">
      <div className="tl-date">{dayjs(date).format('dddd, D [de] MMMM').replace(/^./, (c) => c.toUpperCase())}</div>
      <div className="tl-hero"><b>{destaque}</b><span>{legenda}</span></div>
      <p className="tl-line">{linha}</p>
      {t.rows.length ? <ol className="tl-day">{t.rows.map(renderRow)}</ol> : <div className="tl-empty" />}
      {error && <div className="error">{error}</div>}
      <div className="tl-foot">
        <div className="tl-bank">
          <span>{parcial ? 'Banco de horas até ontem' : 'Banco de horas'}{stale && ' (última sincronização)'}</span>
          <strong>{fmtSigned(banco)}</strong>
        </div>
        <button className={`btn-big ${registrando === 'clock_in' ? 'btn-in' : 'btn-out'}${quieto ? ' is-quiet' : ''}`} disabled={busy} onClick={() => onPunch(registrando)}>
          {quieto ? 'Registrar nova entrada' : registrando === 'clock_in' ? 'Registrar entrada' : 'Registrar saída'}
        </button>
      </div>
    </div>
  );
}
