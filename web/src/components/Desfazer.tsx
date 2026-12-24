import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Oferta, ouvirOfertas, PONTOS_MUDARAM } from '../desfazer';

const TEMPO_MS = 8000;

export default function Desfazer() {
  const [oferta, setOferta] = useState<Oferta | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => ouvirOfertas((o) => { setErro(''); setOferta(o); }), []);

  useEffect(() => {
    if (!oferta) return;
    const t = window.setTimeout(() => setOferta(null), TEMPO_MS);
    return () => window.clearTimeout(t);
  }, [oferta, erro]);

  if (!oferta) return null;

  async function voltar() {
    const atual = oferta!;
    setOferta(null);
    try {
      await atual.desfazer();
      window.dispatchEvent(new Event(PONTOS_MUDARAM));
    } catch (e) {
      setErro((e as Error).message);
      setOferta(atual);
    }
  }

  return createPortal(
    <div className="undo-toast" role="status">
      <span>{erro || oferta.texto}</span>
      <button type="button" onClick={voltar}>Desfazer</button>
    </div>,
    document.body
  );
}
