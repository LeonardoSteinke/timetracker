// Cores que só um tema usa: se uma delas aparece com o outro ativo, os temas se
// misturaram. As miniaturas da tela Temas mostram as duas de propósito.
export const SO_DO_TEMA = {
  nocturno: {
    light: ['#6655cc', '#5b4fbd', '#7564dc', '#eceeff', '#fafaff', '#e0e3fa', '#20213f', '#6b6e91', '#c7c9ea', '#e4e2fa', '#f0f0fb', '#ecebfa', '#d94c82', '#168c77', '#0f172a'],
    dark: ['#a99bff', '#7768dc', '#070816', '#111329', '#191c39', '#f2f0ff', '#999ab8', '#30335b', '#292650', '#171a34', '#202342', '#ff7eaa', '#5fe1ba', '#68d9c0', '#0f172a'],
  },
  petroleo: {
    light: ['#12766f', '#0d5e58', '#f2f5f4', '#e8eeed', '#132a30', '#546a70', '#d5dedd', '#b3362c', '#1d7a4f'],
    dark: ['#4cc3b5', '#38a89b', '#0e1b1f', '#16272c', '#1d3238', '#e6eeed', '#93a9ac', '#2b4146', '#f08478', '#63c796'],
  },
};

/** Roda dentro da página: devolve onde aparece alguma das cores proibidas. */
export function procurarCores(proibidas) {
  const alvo = new Map(
    proibidas.map((h) => [`${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)}`, h])
  );
  const achados = new Set();
  for (const el of document.querySelectorAll('html, body, body *')) {
    if (el.closest('.theme-preview') || !el.getClientRects().length) continue;
    for (const pseudo of [null, '::before', '::after']) {
      const s = getComputedStyle(el, pseudo);
      if (pseudo && (s.content === 'none' || s.display === 'none')) continue;
      const usados = [
        s.color,
        s.backgroundColor,
        s.backgroundImage,
        parseFloat(s.borderTopWidth) ? s.borderTopColor : '',
        parseFloat(s.borderLeftWidth) ? s.borderLeftColor : '',
        s.boxShadow,
      ].join(' ');
      for (const [, rgb] of usados.matchAll(/rgba?\((\d+, \d+, \d+)/g)) {
        if (!alvo.has(rgb)) continue;
        const nome = el.tagName.toLowerCase() + [...el.classList].map((c) => `.${c}`).join('');
        achados.add(`${alvo.get(rgb)} em ${nome}${pseudo ?? ''}`);
      }
    }
  }
  return [...achados];
}
