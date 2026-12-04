// Ícones de linha usados em botões e rótulos, no mesmo traço dos ícones do
// menu inferior e de Ajustes. Herdam a cor do texto (stroke: currentColor) e
// escalam com a fonte (1.15em), então funcionam em qualquer tema — ao contrário
// de emoji, que muda de desenho e de cor em cada sistema.

import type { ReactNode } from 'react';

export type IconName = 'bell' | 'mail' | 'calendar' | 'download' | 'close' | 'timer' | 'install';

const PATHS: Record<IconName, ReactNode> = {
  bell: (
    <>
      <path d="M6.5 16h11l-1.2-2v-3.5a4.3 4.3 0 0 0-8.6 0V14Z" />
      <path d="M10 18.5h4" />
    </>
  ),
  mail: (
    <>
      <rect x="4" y="6.5" width="16" height="11" rx="1.5" />
      <path d="m5 8 7 5 7-5" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 9h16M8.5 13h7M8.5 16.5h4" />
    </>
  ),
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />,
  close: <path d="M7 7l10 10M17 7 7 17" />,
  install: (
    <>
      <rect x="6.5" y="3" width="11" height="18" rx="2" />
      <path d="M12 7.5v6.5M9.5 11.5 12 14l2.5-2.5M10.5 18h3" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13" r="7" />
      <path d="M12 9.5V13l2.2 1.5M10 3.5h4" />
    </>
  ),
};

/** Ícone decorativo: o texto ao lado (ou o aria-label do botão) dá o sentido. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
