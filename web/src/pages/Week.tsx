import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, DaySummary, WeekReport } from '../api';
import { dayjs, fmtHora, fmtMin, fmtSigned, OVERRIDE_LABEL, WEEKDAYS } from '../util';
import { ScreenHeader, Stepper } from '../header';
import { escala, posicao, saldoSemana, trechos, type Escala } from '../views';

/** Minutos desde a meia-noite, no relógio do aparelho. */
const minutoDe = (iso: string) => {
  const d = dayjs(iso);
  return d.hour() * 60 + d.minute();
};

export default function Week() {
  const [report, setReport] = useState<WeekReport | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const qs = start ? `?start=${start}` : '';
    api
      .get<WeekReport>(`/api/reports/week${qs}`)
      .then(setReport)
      .catch((e) => setError((e as Error).message));
  }, [start]);

  if (!report) {
    return (
      <div className="center-screen">
        {error ? <div className="error">{error}</div> : <div className="spinner" />}
      </div>
    );
  }

  const hoje = dayjs().format('YYYY-MM-DD');
  const agora = minutoDe(new Date().toISOString());
  const todos = report.days.flatMap((d) => d.punches.map((p) => minutoDe(p.ts)));
  const faixa = escala(todos);
  const saldo = saldoSemana(report.days, hoje);
  const { worked, expected } = report.totals;
  const mover = (dias: number) => setStart(dayjs(report.start).add(dias, 'day').format('YYYY-MM-DD'));
  const fim = dayjs(report.end);
  const inicio = dayjs(report.start);
  const periodo = `${inicio.format(inicio.month() === fim.month() ? 'D' : 'D MMM')}–${fim.format('D MMM')}`;

  return (
    <div className="page week-page">
      <ScreenHeader title="Semana">
        <Stepper label={periodo} unit="semana" onPrev={() => mover(-7)} onNext={() => mover(7)} />
      </ScreenHeader>

      <section className="summary" aria-label="Horas da semana">
        <div>
          <b>{fmtMin(worked)}</b>
          <span>de {fmtMin(expected)}{report.start <= hoje && hoje < report.end && ' até hoje'}</span>
        </div>
        <div>
          <b className={saldo.minutos < 0 ? 'neg' : 'pos'}>{fmtSigned(saldo.minutos)}</b>
          <span>{saldo.ateOntem ? 'saldo até ontem' : 'saldo da semana'}</span>
        </div>
      </section>
      <div className="meter"><i style={{ width: `${expected ? Math.min(100, (worked / expected) * 100) : 0}%` }} /></div>

      <div className="wk-scale" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i}>{Math.round(faixa.de + ((faixa.ate - faixa.de) * i) / 4)}h</span>
        ))}
      </div>
      <section className="wk-list">
        {report.days.map((d) => (
          <WeekRow key={d.date} d={d} hoje={hoje} agora={agora} faixa={faixa} />
        ))}
      </section>

      {error && <div className="error">{error}</div>}
    </div>
  );
}

function WeekRow({ d, hoje, agora, faixa }: { d: DaySummary; hoje: string; agora: number; faixa: Escala }) {
  const isToday = d.date === hoje;
  const tem = d.punches.length > 0;
  // dia sem ponto que ainda vai chegar, ou que não pede trabalho: linha curta
  const curto = !tem && (d.date > hoje || d.expectedMinutes === 0);
  const excecao = d.override ? `${OVERRIDE_LABEL[d.override.kind]}${d.override.note ? ` · ${d.override.note}` : ''}` : '';
  const nova = d.scheduleStart != null ? ' · nova jornada' : '';
  const dia = (
    <span className="wk-day">
      <strong>{WEEKDAYS[d.weekday]}</strong>
      <small>{dayjs(d.date).date()}</small>
    </span>
  );

  if (curto) {
    return (
      <Link to={`/dia/${d.date}`} className={`wk-row is-short${isToday ? ' is-today' : ''}`}>
        {dia}
        <span className="wk-note">
          {/* o servidor não calcula jornada de dia futuro: não dá para dizer que não há */}
          {excecao || (d.date > hoje ? '' : 'sem jornada')}
          {nova}
        </span>
      </Link>
    );
  }

  const minutos = d.punches.map((p) => minutoDe(p.ts));
  const barras = trechos(minutos, isToday && d.open ? agora : null);
  const horario = tem
    ? `${fmtHora(d.punches[0].ts)} – ${d.open ? (isToday ? 'agora' : 'sem saída') : fmtHora(d.punches[d.punches.length - 1].ts)}`
    : 'sem registro';
  // hoje ainda em curso mostra o trabalhado; dia fechado mostra o saldo
  const emCurso = isToday && d.workedMinutes < d.expectedMinutes && (d.open || !tem);

  return (
    <Link to={`/dia/${d.date}`} className={`wk-row${isToday ? ' is-today' : ''}`}>
      {dia}
      <span className="wk-bar">
        <span className="wk-track">
          {barras.map(([a, b], i) => (
            <i key={i} style={{ left: `${posicao(a, faixa)}%`, width: `${posicao(b, faixa) - posicao(a, faixa)}%` }} />
          ))}
          {isToday && d.open && <b style={{ left: `${posicao(agora, faixa)}%` }} />}
        </span>
        <span className="wk-note">{horario}{excecao && ` · ${excecao}`}{nova}</span>
      </span>
      <em className={emCurso ? 'now' : d.balance < 0 ? 'neg' : 'pos'}>
        {emCurso ? fmtMin(d.workedMinutes) : fmtSigned(d.balance)}
      </em>
    </Link>
  );
}
