import { useState } from 'react';
import { api, DayConfig, SCHEDULE_BASE, ScheduleVersion, Settings } from '../../api';
import { dataNoFuso, dayjs, fmtMin, WEEKDAYS_LONG } from '../../util';
import { NumInput } from '../../ui';
import { CenterSpinner, HourMinInput, SaveBar, SettingsHeader, useSettings } from './shared';

// ordem de exibição: segunda → domingo
const ORDER = [1, 2, 3, 4, 5, 6, 0];

type Schedule = Record<string, DayConfig>;

function diaDe(schedule: Schedule, wd: number): DayConfig {
  return schedule[wd] || schedule[String(wd)] || { expected: 0, break: 0 };
}

function totalSemanal(schedule: Schedule): number {
  return ORDER.reduce((soma, wd) => soma + (diaDe(schedule, wd).expected || 0), 0);
}

function rotulo(from: string): string {
  return from === SCHEDULE_BASE ? 'Desde o início' : `A partir de ${dayjs(from).format('DD/MM/YYYY')}`;
}

/** Versão que vale na data: a última que começou até ela. */
function vigenteEm(versoes: ScheduleVersion[], data: string): ScheduleVersion {
  let atual = versoes[0];
  for (const v of versoes) if (v.effective_from <= data) atual = v;
  return atual;
}

export default function SettingsJornada() {
  const { s, setS, saved, error, save } = useSettings();
  // versão aberta para edição; null = a que vale hoje
  const [sel, setSel] = useState<string | null>(null);
  // mudança criada aqui e ainda não salva
  const [nova, setNova] = useState<string | null>(null);
  const [novaData, setNovaData] = useState('');
  const [erroVersao, setErroVersao] = useState('');

  if (!s) return <CenterSpinner />;

  const hoje = dataNoFuso(new Date().toISOString(), s.timezone);
  const versoes = s.schedules;
  const vigente = vigenteEm(versoes, hoje).effective_from;
  const aberta = versoes.find((v) => v.effective_from === (sel ?? s.schedule_from)) ?? versoes[0];

  /** Troca a versão editada; o PUT grava `schedule` na data `schedule_from`. */
  function abrir(cfg: Settings, from: string) {
    const v = cfg.schedules.find((x) => x.effective_from === from) ?? cfg.schedules[0];
    setSel(v.effective_from);
    setS({ ...cfg, schedule: v.schedule, schedule_from: v.effective_from });
  }

  function selecionar(from: string) {
    if (!s) return;
    // trocar de versão descarta a mudança nova que não foi salva
    const base = nova && nova !== from ? { ...s, schedules: s.schedules.filter((v) => v.effective_from !== nova) } : s;
    if (nova && nova !== from) setNova(null);
    abrir(base, from);
  }

  function setDay(wd: number, patch: Partial<DayConfig>) {
    if (!s) return;
    const schedule = { ...aberta.schedule, [wd]: { ...diaDe(aberta.schedule, wd), ...patch } };
    setS({
      ...s,
      schedule,
      schedule_from: aberta.effective_from,
      schedules: s.schedules.map((v) => (v.effective_from === aberta.effective_from ? { ...v, schedule } : v)),
    });
  }

  function criarMudanca() {
    if (!s || !novaData) return;
    setErroVersao('');
    if (versoes.some((v) => v.effective_from === novaData)) {
      selecionar(novaData);
      return;
    }
    // descarta outra mudança nova pendente e parte da jornada que valeria na data
    const semPendente = nova ? versoes.filter((v) => v.effective_from !== nova) : versoes;
    const copia = { ...vigenteEm(semPendente, novaData).schedule };
    const schedules = [...semPendente, { effective_from: novaData, schedule: copia }].sort((a, b) =>
      a.effective_from.localeCompare(b.effective_from)
    );
    setNova(novaData);
    setNovaData('');
    abrir({ ...s, schedules }, novaData);
  }

  async function remover(from: string) {
    if (!s) return;
    setErroVersao('');
    if (from === nova) {
      setNova(null);
      abrir({ ...s, schedules: versoes.filter((v) => v.effective_from !== from) }, vigente);
      return;
    }
    if (!confirm(`Remover a mudança de jornada de ${dayjs(from).format('DD/MM/YYYY')}? Os dias a partir dela voltam a seguir a jornada anterior.`)) return;
    try {
      const novo = await api.del<Settings>(`/api/settings/schedules/${from}`);
      setSel(null);
      setS(novo);
    } catch (e) {
      setErroVersao((e as Error).message);
    }
  }

  async function salvar() {
    if ((await save()) && nova) setNova(null);
  }

  return (
    <div className="page">
      <SettingsHeader title="Jornada de trabalho" />

      <section className="card">
        <h3>Mudanças de jornada</h3>
        <p className="muted small">
          Cada jornada vale da data dela até a próxima começar, e os dias anteriores continuam
          com a jornada da época. Para uma redução de carga horária, crie uma mudança na data
          em que ela começa a valer, sem editar a jornada antiga.
        </p>
        <ul className="schedule-versions">
          {versoes.map((v) => {
            const estado =
              v.effective_from === nova
                ? 'não salva'
                : v.effective_from === vigente
                  ? 'vigente'
                  : v.effective_from > hoje
                    ? 'agendada'
                    : null;
            return (
              <li key={v.effective_from}>
                <button
                  type="button"
                  className={`schedule-version${v.effective_from === aberta.effective_from ? ' is-open' : ''}`}
                  onClick={() => selecionar(v.effective_from)}
                >
                  <span>{rotulo(v.effective_from)}</span>
                  <span className="schedule-version-meta">
                    {estado && <span className="tag">{estado}</span>}
                    <span className="muted small">{fmtMin(totalSemanal(v.schedule))}/sem</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="new-version">
          <label className="field">
            Nova mudança a partir de
            <input type="date" value={novaData} onChange={(e) => setNovaData(e.target.value)} />
          </label>
          <button className="btn-secondary" type="button" onClick={criarMudanca} disabled={!novaData}>
            Adicionar
          </button>
        </div>
        {erroVersao && <div className="error">{erroVersao}</div>}
      </section>

      <section className="card">
        <h3>Jornada por dia da semana</h3>
        <p className="muted small">
          {rotulo(aberta.effective_from)} · {fmtMin(totalSemanal(aberta.schedule))} por semana.
          Horas previstas de trabalho, já sem o intervalo.
        </p>
        <div className="schedule-grid">
          {ORDER.map((wd) => (
            <div key={wd} className="sched-row">
              <span className="sched-name">{WEEKDAYS_LONG[wd]}</span>
              <HourMinInput minutes={diaDe(aberta.schedule, wd).expected} onChange={(m) => setDay(wd, { expected: m })} />
            </div>
          ))}
        </div>
        {aberta.effective_from !== SCHEDULE_BASE && (
          <button className="link-btn danger" type="button" onClick={() => remover(aberta.effective_from)}>
            Remover esta mudança
          </button>
        )}
      </section>

      <section className="card">
        <h3>Tolerância</h3>
        <p className="muted small">Diferenças menores que isso não contam no saldo do dia.</p>
        <div className="inline-field">
          <NumInput
            value={s.tolerance_minutes}
            min={0}
            max={240}
            onChange={(n) => setS({ ...s, tolerance_minutes: n })}
          />
          <span>minutos</span>
        </div>
      </section>

      <section className="card">
        <h3>Intervalo mínimo</h3>
        <p className="muted small">
          Ao voltar de um intervalo menor que isso, o app avisa antes de gravar o ponto (dá para
          registrar assim mesmo). Zero desliga a checagem.
        </p>
        <div className="inline-field">
          <NumInput
            value={s.min_break_minutes}
            min={0}
            max={480}
            onChange={(n) => setS({ ...s, min_break_minutes: n })}
          />
          <span>minutos</span>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={!!s.predict_min_break}
            onChange={(e) => setS({ ...s, predict_min_break: e.target.checked ? 1 : 0 })}
          />
          <span>Somar o intervalo mínimo ainda não cumprido na saída prevista</span>
        </label>
        <p className="muted small">
          Antes de bater o intervalo (ou enquanto ele for menor que o mínimo), a saída prevista
          empurra junto — já que ele não pode ser mais curto que isso.
        </p>
      </section>

      <SaveBar error={error} saved={saved} onSave={salvar} />
    </div>
  );
}
