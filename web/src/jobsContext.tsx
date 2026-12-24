// Lista de trabalhos da conta e qual está na tela.
import { PONTOS_MUDARAM } from './desfazer';
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, Settings, TodayResponse } from './api';
import { escolherTrabalho, guardarJob, Job, jobSelecionado } from './jobs';
import { cacheSettings, cacheToday, subscribe } from './offline';

type JobsCtx = {
  jobs: Job[];
  /** null com um trabalho só. */
  job: number | null;
  escolher: (id: number) => void;
  recarregar: () => Promise<void>;
};

const Ctx = createContext<JobsCtx>(null!);
const CACHE = 'tt:jobs';

function doCache(userId: number): Job[] {
  try {
    const salvo = JSON.parse(localStorage.getItem(CACHE) || 'null');
    return salvo?.userId === userId ? salvo.jobs : [];
  } catch {
    return [];
  }
}

export function JobsProvider({ userId, children }: { userId: number; children: ReactNode }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [job, setJob] = useState<number | null>(null);
  // a conta chega depois do primeiro desenho
  useEffect(() => {
    const salvos = doCache(userId);
    setJobs(salvos);
    setJob(salvos.length > 1 ? jobSelecionado() : null);
  }, [userId]);
  const { pathname } = useLocation();

  const recarregar = useCallback(async () => {
    if (!userId) return;
    try {
      const lista = await api.get<Job[]>('/api/jobs');
      const escolhido = escolherTrabalho(lista, jobSelecionado());
      guardarJob(escolhido);
      setJob(escolhido);
      setJobs(lista);
      localStorage.setItem(CACHE, JSON.stringify({ userId, jobs: lista }));
    } catch {
      // sem rede: fica o que veio do cache
    }
  }, [userId]);

  // o ponto de "registro aberto" muda ao bater ponto ou editar um dia
  useEffect(() => {
    recarregar();
  }, [recarregar, pathname]);
  useEffect(() => subscribe(() => void recarregar()), [recarregar]);
  useEffect(() => {
    const mudou = () => void recarregar();
    window.addEventListener(PONTOS_MUDARAM, mudou);
    return () => window.removeEventListener(PONTOS_MUDARAM, mudou);
  }, [recarregar]);

  // guarda o dia de cada trabalho ativo, para trocar entre eles sem internet
  const ativos = jobs.length > 1 ? jobs.filter((j) => !j.archived).map((j) => j.id).join() : '';
  useEffect(() => {
    for (const id of ativos ? ativos.split(',').map(Number) : []) {
      api.get<TodayResponse>(`/api/punches/today?job=${id}`).then((d) => cacheToday(d, id), () => {});
      api.get<Settings>(`/api/settings?job=${id}`).then((s) => cacheSettings(s, id), () => {});
    }
  }, [ativos]);

  const escolher = useCallback((id: number) => {
    guardarJob(id);
    setJob(id);
  }, []);

  return <Ctx.Provider value={{ jobs, job, escolher, recarregar }}>{children}</Ctx.Provider>;
}

export const useJobs = () => useContext(Ctx);
