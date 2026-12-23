import { useCallback, useEffect, useMemo, useState } from 'react';
import EmTodos, { useNosTrabalhos } from '../components/EmTodos';
import { comTrabalho, jobSelecionado } from '../jobs';
import { Link } from 'react-router-dom';
import { api, DaySummary, OverrideKind, RangeReport, Settings, TodayResponse } from '../api';
import { hojePendente, rotuloExcecao, tom } from '../views';
import { fmtMin, fmtSigned, fmtHora, WEEKDAYS, WEEKDAYS_LONG, fmtDataLonga, dayjs, OVERRIDE_LABEL } from '../util';
import { ScreenHeader, Stepper } from '../header';

const OVERRIDE_KINDS: OverrideKind[] = ['vacation', 'dayoff', 'holiday', 'sick', 'custom'];

export default function History() {
  const [total, setTotal] = useState<number | null>(null);

  const loadTotal = useCallback(() => {
    // o total do servidor já desconta o dia de hoje inteiro, mesmo antes da entrada
    api.get<TodayResponse>('/api/punches/today').then((r) =>
      setTotal(r.totalBalance - (hojePendente(r.today, Date.now()) ? r.today.balance : 0))
    );
  }, []);

  useEffect(() => {
    loadTotal();
    const timer = window.setInterval(loadTotal, 60_000);
    const visible = () => document.visibilityState === 'visible' && loadTotal();
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [loadTotal]);

  return (
    <div className="page history-page">
      <CalendarView total={total} onBalanceChanged={loadTotal} />
    </div>
  );
}

// ─── Exceção em período (férias, folga emendada, atestado) ───────────────────

function PeriodOverride({ defaultFrom, onDone }: { defaultFrom: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<OverrideKind>('vacation');
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultFrom);
  const [hours, setHours] = useState('4');
  const [note, setNote] = useState('');
  const [todos, setTodos] = useState(false);
  const nosTrabalhos = useNosTrabalhos();
  const [onlyWorkdays, setOnlyWorkdays] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const invalido = !from || !to || from > to;

  async function run(fn: () => Promise<{ days: number }>, verbo: string) {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const r = await fn();
      setMsg(`${r.days} ${r.days === 1 ? 'dia' : 'dias'} ${verbo}.`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="text-action" onClick={() => setOpen(true)}>
        Marcar férias ou folga em um período
      </button>
    );
  }

  return (
    <section className="card form">
      <div className="card-title-row">
        <h3>Exceção em período</h3>
        <button className="link-btn" onClick={() => setOpen(false)}>
          fechar
        </button>
      </div>
      <p className="muted small">
        Aplica a mesma exceção a todos os dias do intervalo — férias, folga emendada, atestado. Dias
        futuros só passam a contar quando chegarem.
      </p>

      <label>
        Tipo
        <select value={kind} onChange={(e) => setKind(e.target.value as OverrideKind)} disabled={busy}>
          {OVERRIDE_KINDS.map((k) => (
            <option key={k} value={k}>
              {OVERRIDE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>

      <div className="range-row">
        <label>
          De
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} disabled={busy} />
        </label>
        <label>
          Até
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} disabled={busy} />
        </label>
      </div>

      {kind === 'custom' && (
        <div className="hm-input">
          <input
            type="number"
            min={0}
            max={23}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            disabled={busy}
          />
          <span>h previstas por dia</span>
        </div>
      )}

      <label className="check-row">
        <input
          type="checkbox"
          checked={onlyWorkdays}
          onChange={(e) => setOnlyWorkdays(e.target.checked)}
          disabled={busy}
        />
        Só nos dias com jornada prevista (pula fim de semana)
      </label>

      <label>
        Observação
        <input
          value={note}
          maxLength={200}
          placeholder="ex.: férias 2026"
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
      </label>

      <EmTodos marcado={todos} onChange={setTodos} disabled={busy} />

      {msg && <div className="ok-msg">{msg}</div>}
      {error && <div className="error">{error}</div>}

      <button
        className="btn-primary"
        disabled={busy || invalido}
        onClick={() =>
          run(
            () =>
              nosTrabalhos('/api/overrides/range', todos, (url) =>
                api.put<{ days: number }>(url, {
                  from,
                  to,
                  kind,
                  expected: kind === 'custom' ? Number(hours) * 60 : null,
                  note: note.trim() || null,
                  onlyWorkdays,
                })
              ),
            'marcados'
          )
        }
      >
        Aplicar ao período
      </button>

      <button
        className="link-btn danger"
        disabled={busy || invalido}
        onClick={() =>
          confirm('Remover todas as exceções desse período?') &&
          run(() => nosTrabalhos(`/api/overrides/range?from=${from}&to=${to}`, todos, (url) => api.del<{ days: number }>(url)), 'liberados')
        }
      >
        Remover exceções do período
      </button>
    </section>
  );
}

// ─── Calendário: grade do mês ─────────────────────────────────────────────────

function CalendarView({ total, onBalanceChanged }: { total: number | null; onBalanceChanged: () => void }) {
  const [month, setMonth] = useState(() => dayjs().startOf('month'));
  const [weekStart, setWeekStart] = useState<0 | 1>(1);
  const [days, setDays] = useState<Record<string, DaySummary> | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState('');
  const today = dayjs().format('YYYY-MM-DD');

  useEffect(() => {
    api
      .get<Settings>('/api/settings')
      .then((s) => setWeekStart(s.week_start))
      .catch(() => {});
  }, []);

  // A grade fecha as semanas com dias vizinhos — buscamos o intervalo inteiro.
  const grid = useMemo(() => {
    const lead = (month.day() - weekStart + 7) % 7;
    const start = month.subtract(lead, 'day');
    const cells = Math.ceil((lead + month.daysInMonth()) / 7) * 7;
    return { start, cells, from: start.format('YYYY-MM-DD'), to: start.add(cells - 1, 'day').format('YYYY-MM-DD') };
  }, [month, weekStart]);

  const load = useCallback(() => {
    api
      .get<RangeReport>(`/api/reports/range?from=${grid.from}&to=${grid.to}`)
      .then((r) => setDays(Object.fromEntries(r.days.map((d) => [d.date, d]))))
      .catch((e) => setError((e as Error).message));
  }, [grid.from, grid.to]);

  useEffect(() => {
    setDays(null);
    load();
  }, [load]);

  const monthFrom = month.format('YYYY-MM-DD');
  const monthTo = month.endOf('month').format('YYYY-MM-DD');
  const monthDays = days ? Object.values(days).filter((d) => d.date >= monthFrom && d.date <= monthTo) : [];
  const worked = monthDays.reduce((a, d) => a + d.workedMinutes, 0);
  const expected = monthDays.reduce((a, d) => a + d.expectedMinutes, 0);
  const header = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(weekStart + i) % 7]);

  // Sem toque, o resumo mostra o último dia anterior a hoje que teve registro.
  const ultimo = monthDays.filter((d) => d.date < today && d.punches.length > 0).map((d) => d.date).sort().pop();
  const escolhido = picked && picked >= monthFrom && picked <= monthTo ? picked : ultimo ?? (today >= monthFrom && today <= monthTo ? today : monthFrom);
  const dia = days?.[escolhido];

  return (
    <>
      <ScreenHeader title="Histórico">
        <Stepper
          label={capitalizar(month.format('MMM YYYY'))}
          unit="mês"
          onPrev={() => setMonth(month.subtract(1, 'month'))}
          onNext={() => setMonth(month.add(1, 'month'))}
        />
      </ScreenHeader>

      <section className="summary">
        <div>
          <b className={tom(total ?? 0)}>{total === null ? '…' : fmtSigned(total)}</b>
          <span>banco de horas</span>
        </div>
        <div>
          <b>{days ? fmtMin(worked) : '…'}</b>
          <span>{expected ? `de ${fmtMin(expected)} ${month.isSame(dayjs(), 'month') ? 'até hoje' : 'no mês'}` : 'sem jornada no mês'}</span>
        </div>
      </section>

      <section className="mcal">
        {header.map((w) => (
          <span key={w} className="mcal-wd">{w.charAt(0)}</span>
        ))}
        {Array.from({ length: grid.cells }, (_, i) => {
          const d = grid.start.add(i, 'day');
          const key = d.format('YYYY-MM-DD');
          const day = days?.[key];
          const fora = d.month() !== month.month();
          // hoje ainda em andamento não é dia devendo
          const marca = !day || !day.counted || key === today || day.balance === 0 ? '' : day.balance > 0 ? 'pos' : 'neg';
          const cls = ['mcal-day', fora && 'outside', key === today && 'today', key === escolhido && 'selected']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={key}
              type="button"
              className={cls}
              aria-pressed={key === escolhido}
              aria-label={`${fmtDataLonga(key)}${marca ? `, saldo ${fmtSigned(day!.balance)}` : ''}`}
              onClick={() => {
                setPicked(key);
                if (fora) setMonth(d.startOf('month'));
              }}
            >
              <span>{d.date()}</span>
              <i className={marca} />
              {day?.override && <span className="mcal-flag" />}
              {day?.scheduleStart != null && <span className="mcal-sched" />}
            </button>
          );
        })}
      </section>

      {dia && (
        <Link to={`/dia/${escolhido}`} className="peek">
          <span className="peek-text">
            <strong>{WEEKDAYS_LONG[dia.weekday]}, {d2(escolhido)}</strong>
            <small>
              {[dia.punches.length
                ? `${fmtHora(dia.punches[0].ts)} – ${dia.open ? (escolhido === today ? 'agora' : 'sem saída') : fmtHora(dia.punches[dia.punches.length - 1].ts)}`
                : dia.override ? '' : 'sem registro',
                dia.breakMinutes > 0 ? `${fmtMin(dia.breakMinutes)} de intervalo` : '',
                rotuloExcecao(dia.override),
                dia.scheduleStart != null ? 'nova jornada' : '',
              ].filter(Boolean).join(' · ')}
            </small>
          </span>
          {dia.counted && escolhido !== today && (
            <em className={tom(dia.balance)}>{fmtSigned(dia.balance)}</em>
          )}
          <span aria-hidden="true">›</span>
        </Link>
      )}

      <p className="mcal-legend">
        <span><i className="neg" /> devendo</span>
        <span><i className="pos" /> sobrando</span>
        <span><i className="flag" /> exceção</span>
      </p>

      <PeriodOverride defaultFrom={today} onDone={() => { load(); onBalanceChanged(); }} />
      <a className="text-action" href={comTrabalho(`/api/reports/export.csv?from=${monthFrom}&to=${monthTo}`, jobSelecionado())}>
        Exportar {month.format('MMMM')} em CSV
      </a>

      {error && <div className="error">{error}</div>}
    </>
  );
}

const d2 = (key: string) => dayjs(key).date();

/** "dezembro de 2026" → "Dezembro de 2026" (o CSS capitalize pegava o "de"). */
function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
