/** Aviso de "registro excluído" com a volta. Fica fora das telas para sobreviver à navegação. */
export type Oferta = { texto: string; desfazer: () => Promise<unknown> };

export const PONTOS_MUDARAM = 'tt:pontos';
const ouvintes = new Set<(o: Oferta) => void>();

export function oferecerDesfazer(oferta: Oferta) {
  ouvintes.forEach((fn) => fn(oferta));
}

export function ouvirOfertas(fn: (o: Oferta) => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}
