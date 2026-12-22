/** Como a tela "Hoje" se organiza. O primeiro é o padrão. */
export const VIEWS = ['linha', 'painel'] as const;

export type View = (typeof VIEWS)[number];

export const THEMES = ['nocturno', 'petroleo'] as const;

export type Theme = (typeof THEMES)[number];

const THEME_KEY = 'timetracker.theme';
const VIEW_KEY = 'timetracker.view';

export const THEME_META: Record<Theme, { name: string; description: string; color: string; darkColor: string }> = {
  nocturno: {
    name: 'Nocturno',
    description: 'Profundo, luminoso e confortável à noite.',
    color: '#eeefff',
    darkColor: '#070816',
  },
  petroleo: {
    name: 'Petróleo',
    description: 'Limpo, com verde-azulado e âmbar no intervalo.',
    color: '#f2f5f4',
    darkColor: '#0e1b1f',
  },
};

export const VIEW_META: Record<View, { name: string; description: string }> = {
  linha: { name: 'Linha do tempo', description: 'O dia em sequência, com a hora de saída em destaque.' },
  painel: { name: 'Painel', description: 'Cronômetro grande e a lista de registros.' },
};

// valor de um tema que não existe mais cai no padrão, o primeiro da lista
function ler<T extends string>(key: string, validos: readonly T[]): T {
  try {
    const saved = localStorage.getItem(key);
    return validos.includes(saved as T) ? (saved as T) : validos[0];
  } catch {
    return validos[0];
  }
}

function gravar(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A escolha continua valendo nesta sessão quando o armazenamento está bloqueado.
  }
}

export const readTheme = (): Theme => ler(THEME_KEY, THEMES);
export const readView = (): View => ler(VIEW_KEY, VIEWS);

function pintarBarra() {
  const escuro = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const meta = THEME_META[readTheme()];
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute('content', escuro ? meta.darkColor : meta.color);
}

export function applyTheme(theme: Theme, persist = true): void {
  document.documentElement.dataset.theme = theme;
  if (persist) gravar(THEME_KEY, theme);
  pintarBarra();
}

export function applyView(view: View, persist = true): void {
  document.documentElement.dataset.view = view;
  if (persist) gravar(VIEW_KEY, view);
}

export function initializeTheme() {
  applyTheme(readTheme(), false);
  applyView(readView(), false);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', pintarBarra);
}
