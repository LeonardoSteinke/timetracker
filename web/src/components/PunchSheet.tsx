import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { somarMinutos } from '../views';
import { resumoDia } from '../day';

/** Folha de baixo para corrigir, excluir ou incluir registros. */
export default function PunchSheet({
  title, initial, sugestao = '', outros, busy, error, onSave, onDelete, onClose,
}: {
  title: string;
  /** '' = registro novo */
  initial: string;
  /** Horário já preenchido num registro novo (o iOS mostra o campo vazio em branco). */
  sugestao?: string;
  /** Os demais registros do dia, para mostrar como ele vai ficar. */
  outros: string[];
  busy: boolean;
  error: string;
  /** Um horário, ou dois quando se adiciona um intervalo (saída e volta). */
  onSave: (horas: string[]) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [time, setTime] = useState(initial || sugestao);
  const [intervalo, setIntervalo] = useState(false);
  const [saida, setSaida] = useState('12:00');
  const [volta, setVolta] = useState('13:00');

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onClose]);

  const horas = intervalo ? [saida, volta] : [time];
  const valido = intervalo ? !!saida && saida < volta : !!time;
  const campo = (rotulo: string, valor: string, muda: (v: string) => void) => (
    <input className="sheet-time" type="time" aria-label={rotulo} value={valor} onChange={(e) => muda(e.target.value)} disabled={busy} />
  );

  return createPortal(
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          if (!valido) return;
          if (time === initial && initial) onClose();
          else onSave(horas);
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="sheet-close" onClick={onClose}>Cancelar</button>
        </header>

        {!initial && (
          <div className="sheet-modes" role="group" aria-label="O que adicionar">
            <button type="button" aria-pressed={!intervalo} onClick={() => setIntervalo(false)}>Um registro</button>
            <button type="button" aria-pressed={intervalo} onClick={() => setIntervalo(true)}>Intervalo</button>
          </div>
        )}

        {intervalo ? (
          <div className="sheet-pair">
            <label>Saída{campo('Saída', saida, setSaida)}</label>
            <label>Volta{campo('Volta', volta, setVolta)}</label>
          </div>
        ) : (
          campo('Horário', time, setTime)
        )}

        {initial && (
          <div className="sheet-steps">
            {[-5, -1, 1, 5].map((d) => (
              <button key={d} type="button" disabled={busy} onClick={() => setTime((t) => somarMinutos(t, d))}>
                {d > 0 ? `+${d}` : `−${-d}`} min
              </button>
            ))}
          </div>
        )}

        <p className="sheet-preview" aria-live="polite">
          {valido ? <>O dia fica: <strong>{resumoDia([...outros, ...horas])}</strong></> : intervalo ? 'A volta precisa ser depois da saída.' : 'Informe o horário.'}
        </p>

        {error && <div className="error">{error}</div>}

        <button className="sheet-save" disabled={busy || !valido}>
          {initial ? 'Salvar horário' : intervalo ? 'Adicionar intervalo' : 'Adicionar registro'}
        </button>
        {onDelete && (
          <>
            <button type="button" className="sheet-delete" disabled={busy} onClick={onDelete}>Excluir registro</button>
            <p className="muted small">Sem ele: {resumoDia(outros)}</p>
          </>
        )}
        {!initial && !intervalo && <p className="muted small">Entrada ou saída é decidido pela ordem dos horários.</p>}
      </form>
    </div>,
    document.body
  );
}
