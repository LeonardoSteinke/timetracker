import { useEffect, useState } from 'react';
import { api, DayConfig, SCHEDULE_BASE, ScheduleVersion, Settings } from '../../api';
import { dataNoFuso, dayjs, fmtMin, fmtSigned, WEEKDAYS_LONG } from '../../util';
import { NumInput } from '../../ui';
import {
  CenterSpinner,
  HourMinInput,
  SaveBar,
  SettingsHeader,
  useLeaveGuard,
  useSettings,
} from './shared';

// ordem de exibição: segunda → domingo
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const SEG_A_SEX = [1, 2, 3, 4, 5];
const SAIR = 'Há alterações não salvas na jornada. Sair mesmo assim?';

type Schedule = Record<string, DayConfig>;

function diaDe(schedule: Schedule, wd: number): DayConfig {
  return schedule[wd] || schedule[String(wd)] || { expected: 0, break: 0 };
}

function totalSemanal(schedule: Schedule): number {
  return ORDER.reduce((soma, wd) => soma + (diaDe(schedule, wd).expected || 0), 0);
}

const fmtData = (d: string) => dayjs(d).format('DD/MM/YYYY');

function rotulo(from: string): string {
  return from === SCHEDULE_BASE ? 'Desde o início' : `A partir de ${fmtData(from)}`;
}

/** Versão que vale na data: a última que começou até ela. */
function vigenteEm(versoes: ScheduleVersion[], data: string): ScheduleVersion {
  let atual = versoes[0];
  for (const v of versoes) if (v.effective_from <= data) atual = v;
  return atual;
}

/**
 * Divide a carga semanal entre os dias que já têm jornada (seg–sex se nenhum
 * tiver). O resto da divisão vai, um minuto cada, para os primeiros dias.
 */
function distribuir(schedule: Schedule, totalMin: number): Schedule {
  const comJornada = ORDER.filter((wd) => diaDe(schedule, wd).expected > 0);
  const dias = comJornada.length ? comJornada : SEG_A_SEX;
  const base = Math.floor(totalMin / dias.length);
  const resto = totalMin - base * dias.length;
  const novo: Schedule = {};
  for (const wd of ORDER) {
    const i = dias.indexOf(wd);
    const expected = i < 0 ? 0 : Math.min(1440, base + (i < resto ? 1 : 0));
    novo[wd] = { ...diaDe(schedule, wd), expected };
  }
  return novo;
}

/**
 * Dias já contados no banco de horas que esta versão cobre e cujo previsto a
 * edição altera — é o que muda de saldo se ela for salva.
 */
function diasRecalculados(
  versoes: ScheduleVersion[],
  salva: ScheduleVersion | undefined,
  editada: ScheduleVersion,
  activeSince: string | null | undefined,
  hoje: string
): number {
  if (!salva || !activeSince) return 0;
  const proxima = versoes.find((v) => v.effective_from > editada.effective_from);
  const inicio = editada.effective_from > activeSince ? editada.effective_from : activeSince;
  const ultimoDaVersao = proxima ? dayjs(proxima.effective_from).subtract(1, 'day').format('YYYY-MM-DD') : hoje;
  const fim = ultimoDaVersao < hoje ? ultimoDaVersao : hoje;
  if (fim < inicio) return 0;
  const mudou = new Set(
    ORDER.filter((wd) => diaDe(salva.schedule, wd).expected !== diaDe(editada.schedule, wd).expected)
  );
  if (mudou.size === 0) return 0;
  let n = 0;
  for (let d = dayjs(inicio); d.format('YYYY-MM-DD') <= fim; d = d.add(1, 'day')) {
    if (mudou.has(d.day())) n++;
  }
  return n;
}

/** Campos que a tela edita, para saber se há alteração não salva. */
function assinatura(c: Settings): string {
  return JSON.stringify([c.schedules, c.tolerance_minutes, c.min_break_minutes, c.predict_min_break]);
}

export default function SettingsJornada() {
  const { s, setS, saved, error, save } = useSettings();
  // último estado salvo, para saber o que mudou
  const [salvo, setSalvo] = useState<Settings | null>(null);
  // versão aberta para edição; null = a que vale hoje
  const [sel, setSel] = useState<string | null>(null);
  const [novaData, setNovaData] = useState('');
  const [semanal, setSemanal] = useState<number | null>(null);
  const [erroVersao, setErroVersao] = useState('');

  useEffect(() => {
    if (s && !salvo) setSalvo(s);
  }, [s, salvo]);

  const dirty = !!s && !!salvo && assinatura(s) !== assinatura(salvo);
  const podeSair = useLeaveGuard(dirty, SAIR);

  if (!s || !salvo) return <CenterSpinner />;

  const hoje = dataNoFuso(new Date().toISOString(), s.timezone);
  const versoes = s.schedules;
  const vigente = vigenteEm(versoes, hoje).effective_from;
  const aberta = versoes.find((v) => v.effective_from === (sel ?? s.schedule_from)) ?? versoes[0];
  const salvaAberta = salvo.schedules.find((v) => v.effective_from === aberta.effective_from);
  const abertaMudou = !salvaAberta || JSON.stringify(salvaAberta.schedule) !== JSON.stringify(aberta.schedule);
  const recalculados = diasRecalculados(versoes, salvaAberta, aberta, s.active_since, hoje);
  const jaValendo = !!salvaAberta && aberta.effective_from <= hoje;
  const totalAberta = totalSemanal(aberta.schedule);

  /** Abre uma versão; o PUT grava `schedule` na data `schedule_from`. */
  function abrir(cfg: Settings, from: string) {
    const v = cfg.schedules.find((x) => x.effective_from === from) ?? cfg.schedules[0];
    setSel(v.effective_from);
    setSemanal(null);
    setS({ ...cfg, schedule: v.schedule, schedule_from: v.effective_from });
  }

  /**
   * Só uma versão é gravada por vez (a aberta). Trocar de versão com edição
   * pendente pede para descartar e volta a versão aberta ao que estava salvo.
   */
  function descartarAberta(): Settings | null {
    if (!s || !salvo) return null;
    if (!abertaMudou) return s;
    const msg = salvaAberta
      ? `Descartar as alterações em "${rotulo(aberta.effective_from)}"?`
      : `Descartar a mudança de ${fmtData(aberta.effective_from)}, que ainda não foi salva?`;
    if (!confirm(msg)) return null;
    const schedules = salvaAberta
      ? s.schedules.map((v) => (v.effective_from === aberta.effective_from ? salvaAberta : v))
      : s.schedules.filter((v) => v.effective_from !== aberta.effective_from);
    return { ...s, schedules };
  }

  function selecionar(from: string) {
    if (from === aberta.effective_from) return;
    const base = descartarAberta();
    if (base) abrir(base, from);
  }

  function setSchedule(schedule: Schedule) {
    if (!s) return;
    setS({
      ...s,
      schedule,
      schedule_from: aberta.effective_from,
      schedules: s.schedules.map((v) => (v.effective_from === aberta.effective_from ? { ...v, schedule } : v)),
    });
  }

  function setDay(wd: number, patch: Partial<DayConfig>) {
    setSchedule({ ...aberta.schedule, [wd]: { ...diaDe(aberta.schedule, wd), ...patch } });
  }

  function criarMudanca() {
    if (!novaData) return;
    setErroVersao('');
    if (versoes.some((v) => v.effective_from === novaData)) {
      selecionar(novaData);
      setNovaData('');
      return;
    }
    const base = descartarAberta();
    if (!base) return;
    // parte da jornada que valeria na data
    const copia = { ...vigenteEm(base.schedules, novaData).schedule };
    const schedules = [...base.schedules, { effective_from: novaData, schedule: copia }].sort((a, b) =>
      a.effective_from.localeCompare(b.effective_from)
    );
    setNovaData('');
    abrir({ ...base, schedules }, novaData);
  }

  async function remover() {
    if (!s) return;
    setErroVersao('');
    const from = aberta.effective_from;
    if (!salvaAberta) {
      abrir({ ...s, schedules: versoes.filter((v) => v.effective_from !== from) }, vigente);
      return;
    }
    if (!confirm(`Remover a mudança de jornada de ${fmtData(from)}? Os dias a partir dela voltam a seguir a jornada anterior.`)) return;
    try {
      const novo = await api.del<Settings>(`/api/settings/schedules/${from}`);
      // outras edições não salvas (tolerância etc.) continuam na tela
      const local = { ...novo, tolerance_minutes: s.tolerance_minutes, min_break_minutes: s.min_break_minutes, predict_min_break: s.predict_min_break };
      setSalvo(novo);
      abrir(local, novo.schedule_from);
    } catch (e) {
      setErroVersao((e as Error).message);
    }
  }

  async function salvar() {
    if (!s) return;
    if (recalculados > 0 && !confirm(`Isso recalcula o saldo de ${recalculados} dia(s) já contado(s). Salvar mesmo assim?`)) return;
    const novo = await save();
    if (novo) {
      setSalvo(novo);
      abrir(novo, aberta.effective_from);
    }
  }

  function aplicarSemanal() {
    if (semanal == null) return;
    setSchedule(distribuir(aberta.schedule, semanal));
    setSemanal(null);
  }

  const semanalTela = semanal ?? totalAberta;

  return (
    <div className="page">
      <SettingsHeader title="Jornada de trabalho" canLeave={podeSair} />

      <section className="card">
        <h3>Jornadas</h3>
        <p className="muted small">
          Cada jornada vale da data dela até a próxima começar. Quando a carga horária mudar,
          adicione uma nova data: os dias anteriores continuam com a jornada da época.
        </p>
        <ul className="schedule-versions">
          {versoes.map((v, i) => {
            const salvaV = salvo.schedules.some((x) => x.effective_from === v.effective_from);
            const [estado, cls] = !salvaV
              ? ['não salva', 'warn']
              : v.effective_from === vigente
                ? ['vigente', 'ok']
                : v.effective_from > hoje
                  ? ['agendada', 'info']
                  : ['anterior', ''];
            const total = totalSemanal(v.schedule);
            const diff = i > 0 ? total - totalSemanal(versoes[i - 1].schedule) : 0;
            const open = v.effective_from === aberta.effective_from;
            return (
              <li key={v.effective_from} className={`schedule-version${open ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="schedule-version-head"
                  aria-expanded={open}
                  onClick={() => selecionar(v.effective_from)}
                >
                  <span className="schedule-version-title">
                    {rotulo(v.effective_from)}
                    <span className={`tag ${cls}`}>{estado}</span>
                  </span>
                  <span className="schedule-version-total">
                    {fmtMin(total)}/sem
                    {diff !== 0 && <span className={diff < 0 ? 'neg' : 'pos'}> {fmtSigned(diff)}</span>}
                  </span>
                </button>

                {open && (
                  <div className="schedule-editor">
                    {jaValendo && (
                      <p className={`schedule-warning${recalculados > 0 ? ' is-active' : ''}`}>
                        {recalculados > 0 ? (
                          <>
                            <strong>Esta alteração recalcula {recalculados} dia(s) já contado(s).</strong>{' '}
                            Para mudar só daqui pra frente, desfaça e adicione uma nova data abaixo.
                          </>
                        ) : (
                          <>Esta jornada já está valendo: alterar muda o saldo dos dias já contados. Para mudar só daqui pra frente, adicione uma nova data.</>
                        )}
                      </p>
                    )}

                    <div className="weekly-row">
                      <span className="sched-name">Carga semanal</span>
                      <div className="hm-input">
                        <NumInput
                          value={Math.floor(semanalTela / 60)}
                          min={0}
                          max={168}
                          onChange={(h) => setSemanal(Math.min(168 * 60, h * 60 + (semanalTela % 60)))}
                        />
                        <span>h</span>
                        <NumInput
                          value={semanalTela % 60}
                          min={0}
                          max={59}
                          onChange={(m) => setSemanal(Math.floor(semanalTela / 60) * 60 + m)}
                        />
                        <span>min</span>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary btn-small"
                        onClick={aplicarSemanal}
                        disabled={semanal == null || semanal === totalAberta}
                      >
                        Distribuir
                      </button>
                    </div>
                    <p className="muted small">Divide igualmente entre os dias que têm jornada.</p>

                    <div className="schedule-grid">
                      {ORDER.map((wd) => (
                        <div key={wd} className="sched-row">
                          <span className="sched-name">{WEEKDAYS_LONG[wd]}</span>
                          <HourMinInput
                            minutes={diaDe(aberta.schedule, wd).expected}
                            onChange={(m) => setDay(wd, { expected: m })}
                          />
                        </div>
                      ))}
                    </div>

                    <div className="schedule-editor-foot">
                      <span className="muted small">
                        Total {fmtMin(totalAberta)} por semana, sem intervalos
                        {i > 0 && (() => {
                          const d = totalAberta - totalSemanal(versoes[i - 1].schedule);
                          return d === 0 ? ' · igual à anterior' : ` · ${fmtSigned(d)} em relação à anterior`;
                        })()}
                      </span>
                      {v.effective_from !== SCHEDULE_BASE && (
                        <button className="link-btn danger" type="button" onClick={remover}>
                          {salvaV ? 'Remover' : 'Descartar'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="new-version">
          <label className="field">
            Nova jornada a partir de
            <input type="date" value={novaData} onChange={(e) => setNovaData(e.target.value)} />
          </label>
          <button className="btn-secondary" type="button" onClick={criarMudanca} disabled={!novaData}>
            Adicionar
          </button>
        </div>
        {erroVersao && <div className="error">{erroVersao}</div>}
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

      <SaveBar error={error} saved={saved} onSave={salvar} dirty={dirty} />
    </div>
  );
}
