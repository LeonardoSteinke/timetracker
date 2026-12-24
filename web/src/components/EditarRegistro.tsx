import { useState } from 'react';
import { api, ApiError, Punch } from '../api';
import { useAuth } from '../auth';
import { intervaloMenor } from '../day';
import { oferecerDesfazer } from '../desfazer';
import { jobSelecionado } from '../jobs';
import { descartar, enfileirar, enviarFila, getFila, isNetworkError } from '../offline';
import { horaNoFuso, isoFromLocal } from '../util';
import PunchSheet from './PunchSheet';

const ROTULO = { clock_in: 'Entrada', clock_out: 'Saída' } as const;

/**
 * Corrigir, excluir e incluir registros de um dia, na própria tela em que se
 * está. Ponto ainda na fila offline é mexido na própria fila.
 */
export default function EditarRegistro({
  alvo, date, timezone, punches, minimo, onClose, onChanged,
}: {
  alvo: Punch | 'novo';
  date: string;
  timezone: string;
  punches: Punch[];
  minimo: number;
  onClose: () => void;
  onChanged: () => unknown;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const punch = alvo === 'novo' ? null : alvo;
  const hora = (p: Punch) => horaNoFuso(p.ts, timezone);
  const outros = punches.filter((p) => !punch || p.id !== punch.id).map(hora);

  async function run(fn: () => Promise<boolean | void>) {
    setBusy(true);
    setError('');
    try {
      if ((await fn()) === false) return;
      await onChanged();
      onClose();
    } catch (e) {
      setError(isNetworkError(e) ? 'Sem conexão: só dá para mudar um ponto já enviado quando houver internet.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** O servidor recusa (409) intervalo curto; pergunta e reenvia com `force`. */
  async function comAviso(envia: (extra: Record<string, unknown>) => Promise<unknown>) {
    try {
      await envia({});
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'short_break') throw e;
      if (!confirm(`${e.message} Registrar mesmo assim?`)) return false;
      await envia({ force: true });
    }
  }

  /** O ponto pode ter subido com a folha aberta: mexer na fila aí duplicaria. */
  async function aindaNaFila(p: Punch) {
    if (getFila(user!.id).some((f) => f.clientId === p.clientId)) return;
    await onChanged();
    throw new Error('Esse ponto acabou de ser enviado. Feche e toque nele de novo.');
  }

  function salvar(horas: string[]) {
    return run(async () => {
      if (punch?.pending && punch.clientId) {
        await aindaNaFila(punch);
        descartar(punch.clientId);
        enfileirar(user!.id, isoFromLocal(date, horas[0], timezone), punch.note, true);
        await enviarFila(user!.id);
        return;
      }
      if (punch) return comAviso((extra) => api.patch(`/api/punches/${punch.id}`, { date, time: horas[0], ...extra }));
      if (horas.length === 1) return comAviso((extra) => api.post('/api/punches', { date, time: horas[0], ...extra }));

      const curto = intervaloMenor(outros, horas, minimo);
      if (curto != null && !confirm(`Intervalo de ${curto} min — o mínimo é ${minimo} min. Registrar mesmo assim?`)) return false;
      const saida = await api.post<{ id: number }>('/api/punches', { date, time: horas[0], force: true });
      try {
        await api.post('/api/punches', { date, time: horas[1], force: true });
      } catch (e) {
        // metade de um intervalo deixa o dia errado: desfaz a saída
        await api.del(`/api/punches/${saida.id}`);
        throw e;
      }
    });
  }

  function excluir(p: Punch) {
    const job = jobSelecionado() ?? undefined;
    const userId = user!.id;
    const naFila = () => {
      enfileirar(userId, p.ts, p.note, true, job);
      return enviarFila(userId);
    };
    return run(async () => {
      if (p.pending && p.clientId) {
        await aindaNaFila(p);
        descartar(p.clientId);
      } else await api.del(`/api/punches/${p.id}`);
      oferecerDesfazer({
        texto: `${ROTULO[p.kind]} das ${hora(p)} excluída`,
        desfazer: p.pending
          ? naFila
          : async () => {
              try {
                await api.post(job ? `/api/punches?job=${job}` : '/api/punches', { ts: p.ts, note: p.note || undefined, force: true });
              } catch (e) {
                if (!isNetworkError(e)) throw e;
                await naFila();
              }
            },
      });
    });
  }

  return (
    <PunchSheet
      title={punch ? `${ROTULO[punch.kind]} das ${hora(punch)}` : 'Novo registro'}
      initial={punch ? hora(punch) : ''}
      sugestao={horaNoFuso(new Date().toISOString(), timezone)}
      outros={outros}
      busy={busy}
      error={error}
      onClose={onClose}
      onSave={salvar}
      onDelete={punch ? () => excluir(punch) : undefined}
    />
  );
}
