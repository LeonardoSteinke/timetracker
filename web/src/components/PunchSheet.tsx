import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { somarMinutos } from '../views';

/** Folha de baixo para corrigir, excluir ou incluir um registro. */
export default function PunchSheet({
  title, initial, sugestao = '', busy, error, onSave, onDelete, onClose,
}: {
  title: string;
  /** '' = registro novo */
  initial: string;
  /** Horário já preenchido num registro novo (o iOS mostra o campo vazio em branco). */
  sugestao?: string;
  busy: boolean;
  error: string;
  onSave: (time: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [time, setTime] = useState(initial || sugestao);
  // excluir pede um segundo toque no mesmo botão, sem janela do navegador
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onClose]);

  return createPortal(
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          if (!time) return;
          if (time === initial) onClose();
          else onSave(time);
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="sheet-close" onClick={onClose}>Cancelar</button>
        </header>

        <input className="sheet-time" type="time" aria-label="Horário" value={time} onChange={(e) => setTime(e.target.value)} disabled={busy} />

        {initial && (
          <div className="sheet-steps">
            {[-5, -1, 1, 5].map((d) => (
              <button key={d} type="button" disabled={busy} onClick={() => setTime((t) => somarMinutos(t, d))}>
                {d > 0 ? `+${d}` : `−${-d}`} min
              </button>
            ))}
          </div>
        )}

        {error && <div className="error">{error}</div>}

        <button className="sheet-save" disabled={busy || !time}>
          {initial ? 'Salvar horário' : 'Adicionar registro'}
        </button>
        {onDelete && (
          <button type="button" className={`sheet-delete${confirmando ? ' is-armed' : ''}`} disabled={busy} onClick={() => (confirmando ? onDelete() : setConfirmando(true))}>
            {confirmando ? 'Toque de novo para excluir' : 'Excluir registro'}
          </button>
        )}
        {!initial && <p className="muted small">Entrada ou saída é decidido pela ordem dos horários.</p>}
      </form>
    </div>,
    document.body
  );
}
