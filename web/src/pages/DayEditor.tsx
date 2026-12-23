import { Fragment, useCallback, useEffect, useState } from 'react';
import EmTodos, { useNosTrabalhos } from '../components/EmTodos';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, DayResponse, OverrideKind, PunchKind } from '../api';
import { dayjs, fmtMin, fmtSigned, horaNoFuso, WEEKDAYS_LONG, OVERRIDE_LABEL } from '../util';
import { ScreenHeader } from '../header';
import PunchSheet from '../components/PunchSheet';
import { hojePendente, rotuloExcecao, tom } from '../views';

// O tipo vem da posição do ponto no dia (entrada, saída, entrada, saída…), não
// de uma escolha — por isso aqui só se edita o horário.
const KIND_LABEL: Record<PunchKind, string> = {
  clock_in: 'Entrada',
  clock_out: 'Saída',
};

const OVERRIDE_KINDS: OverrideKind[] = ['holiday', 'vacation', 'sick', 'dayoff', 'custom'];

/** Edição dos pontos de um dia qualquer — inclusive dias passados. */
export default function DayEditor() {
  const { date = '' } = useParams();
  const [todos, setTodos] = useState(false);
  const nosTrabalhos = useNosTrabalhos();
  const navigate = useNavigate();
  const [data, setData] = useState<DayResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [params] = useSearchParams();
  const [editing, setEditing] = useState<number | 'new' | 'type' | null>(Number(params.get('editar')) || null);

  const load = useCallback(async () => {
    try {
      setData(await api.get<DayResponse>(`/api/reports/day?date=${date}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Grava um ponto. O servidor recusa (409) o que deixaria um intervalo menor
   * que o mínimo; aqui a gente pergunta e reenvia com `force` se o usuário
   * quiser mesmo assim.
   */
  function salvarPonto(envia: (extra: Record<string, unknown>) => Promise<unknown>) {
    return run(async () => {
      try {
        await envia({});
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'short_break') throw e;
        if (!confirm(`${e.message} Registrar mesmo assim?`)) return;
        await envia({ force: true });
      }
      setEditing(null);
    });
  }

  /** Envolve uma mutação: trava a UI, propaga erro e recarrega o dia. */
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="center-screen">
        {error ? <div className="error">{error}</div> : <div className="spinner" />}
      </div>
    );
  }

  const { day } = data;
  const ov = day.override;
  const semana = WEEKDAYS_LONG[day.weekday];
  const titulo = `${semana.slice(0, 3)}, ${dayjs(day.date).format('D MMM')}`;
  const toggle = (alvo: typeof editing) => setEditing((atual) => (atual === alvo ? null : alvo));
  const emEdicao = day.punches.find((p) => p.id === editing);
  const fechar = () => { setEditing(null); setError(''); };

  return (
    <div className="page day-page">
      <ScreenHeader title={titulo} onBack={() => navigate(-1)} />

      <section className="day-hero">
        <b>{fmtMin(day.workedMinutes)}</b>
        <span>
          {day.expectedMinutes > 0 ? `de ${fmtMin(day.expectedMinutes)}` : rotuloExcecao(ov) || (day.counted ? 'sem jornada' : '')}
          {day.date === data.today && (day.open || hojePendente(day, Date.now())) ? (
            <em>{day.punches.length ? 'em andamento' : 'a cumprir'}</em>
          ) : (
            day.counted && <em className={tom(day.balance)}>{fmtSigned(day.balance)}</em>
          )}
        </span>
      </section>

      {day.open && day.date !== data.today && (
        <p className="day-warning" role="status">
          Falta a saída deste dia: o trecho depois de {day.punches[day.punches.length - 1].time} não está contando.
        </p>
      )}

      {day.scheduleStart != null && (
        <p className="muted small">
          Uma jornada nova começa aqui: {fmtMin(day.scheduleStart)} previstas nas {semana.toLowerCase()}s.
        </p>
      )}

      {error && <div className="error">{error}</div>}

      {day.punches.length === 0 ? (
        <p className="muted">Nenhum registro neste dia.</p>
      ) : (
        <ol className="tl-day day-line">
          {day.punches.map((p, i) => {
            const prox = day.punches[i + 1];
            const minutos = prox ? Math.floor((Date.parse(prox.ts) - Date.parse(p.ts)) / 60000) : 0;
            const pausa = i % 2 === 1;
            return (
              <Fragment key={p.id}>
                <li className="tl-row">
                  <span className="tl-time">{p.time}</span>
                  <span className="tl-rail"><span className="tl-dot" /></span>
                  <button
                    type="button"
                    className="tl-event punch-button"
                    aria-label={`Editar ${KIND_LABEL[p.kind]} das ${p.time}`}
                    onClick={() => setEditing(p.id)}
                  >
                    <span>{KIND_LABEL[p.kind]}</span>
                    <i aria-hidden="true">›</i>
                  </button>
                </li>
                {prox && (
                  <li className={`tl-row tl-segment is-${pausa ? 'break' : 'work'}`} style={{ height: Math.min(96, Math.max(34, minutos * 0.35)) }}>
                    <span /><span className="tl-rail" /><span>{fmtMin(minutos)}{pausa ? ' de intervalo' : ''}</span>
                  </li>
                )}
              </Fragment>
            );
          })}
        </ol>
      )}

      <button type="button" className="add-record" onClick={() => setEditing('new')}>+ Adicionar registro</button>

      {emEdicao && (
        <PunchSheet
          key={emEdicao.id}
          title={`${KIND_LABEL[emEdicao.kind]} das ${emEdicao.time}`}
          initial={emEdicao.time ?? ''}
          busy={busy}
          error={error}
          onClose={fechar}
          onSave={(time) => salvarPonto((extra) => api.patch(`/api/punches/${emEdicao.id}`, { date: day.date, time, ...extra }))}
          onDelete={() => run(async () => { await api.del(`/api/punches/${emEdicao.id}`); setEditing(null); })}
        />
      )}
      {editing === 'new' && (
        <PunchSheet
          title="Novo registro"
          initial=""
          sugestao={horaNoFuso(new Date().toISOString(), data.timezone)}
          busy={busy}
          error={error}
          onClose={fechar}
          onSave={(time) => salvarPonto((extra) => api.post('/api/punches', { date: day.date, time, ...extra }))}
        />
      )}

      <section className="day-type">
        <button type="button" className="row-link" aria-expanded={editing === 'type'} onClick={() => toggle('type')}>
          <span>
            <strong>Tipo do dia</strong>
            <small>{ov ? rotuloExcecao(ov) : 'Normal. Toque para marcar folga, feriado, férias ou atestado'}</small>
          </span>
          <span aria-hidden="true">›</span>
        </button>
        {editing === 'type' && (
          <>
            <EmTodos marcado={todos} onChange={setTodos} disabled={busy} />
            <OverrideForm
              date={day.date}
              current={ov}
              busy={busy}
              onSave={(body) => run(async () => { await nosTrabalhos(`/api/overrides/${day.date}`, todos, (url) => api.put<{ days?: number }>(url, body)); setEditing(null); })}
            />
            {ov && (
              <button type="button" className="link-btn danger" disabled={busy} onClick={() => run(async () => { await nosTrabalhos(`/api/overrides/${day.date}`, todos, (url) => api.del<{ days?: number }>(url)); setEditing(null); })}>
                Voltar a ser um dia normal
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function OverrideForm({
  date,
  current,
  busy,
  onSave,
}: {
  date: string;
  current: { kind: OverrideKind; expected: number | null; note: string | null } | null;
  busy: boolean;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const [kind, setKind] = useState<OverrideKind | ''>(current?.kind ?? '');
  const [hours, setHours] = useState(String(Math.floor((current?.expected ?? 0) / 60)));
  const [mins, setMins] = useState(String((current?.expected ?? 0) % 60));
  const [note, setNote] = useState(current?.note ?? '');

  useEffect(() => {
    setKind(current?.kind ?? '');
    setHours(String(Math.floor((current?.expected ?? 0) / 60)));
    setMins(String((current?.expected ?? 0) % 60));
    setNote(current?.note ?? '');
  }, [date, current?.kind, current?.expected, current?.note]);

  function submit() {
    if (!kind) return;
    onSave({
      kind,
      expected: kind === 'custom' ? Number(hours) * 60 + Number(mins) : null,
      note: note.trim() || null,
    });
  }

  return (
    <div className="form">
      <label>
        Tipo
        <select value={kind} onChange={(e) => setKind(e.target.value as OverrideKind | '')} disabled={busy}>
          <option value="">Dia normal (segue a jornada da semana)</option>
          {OVERRIDE_KINDS.map((k) => (
            <option key={k} value={k}>
              {OVERRIDE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>

      {kind === 'custom' && (
        <div className="hm-input">
          <input type="number" min={0} max={23} value={hours} onChange={(e) => setHours(e.target.value)} disabled={busy} />
          <span>h</span>
          <input type="number" min={0} max={59} value={mins} onChange={(e) => setMins(e.target.value)} disabled={busy} />
          <span>min previstos</span>
        </div>
      )}

      <label>
        Observação
        <input value={note} maxLength={200} placeholder="ex.: Natal" onChange={(e) => setNote(e.target.value)} disabled={busy} />
      </label>

      <button className="btn-primary" disabled={busy || !kind} onClick={submit}>
        Salvar exceção
      </button>
    </div>
  );
}
