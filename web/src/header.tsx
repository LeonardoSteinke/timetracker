import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Espaço do cabeçalho fixo (App.tsx) onde cada tela põe o próprio título. */
export const HeaderSlot = createContext<HTMLElement | null>(null);

export function ScreenHeader({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }) {
  const slot = useContext(HeaderSlot);
  if (!slot) return null;
  return createPortal(
    <>
      {onBack && (
        <button type="button" className="hd-back" onClick={onBack} aria-label="Voltar">‹</button>
      )}
      <h1>{title}</h1>
      {children}
    </>,
    slot
  );
}

export function Stepper({ label, onPrev, onNext, unit }: { label: string; onPrev: () => void; onNext: () => void; unit: string }) {
  return (
    <div className="stepper">
      <button type="button" onClick={onPrev} aria-label={`${unit} anterior`}>‹</button>
      <span>{label}</span>
      <button type="button" onClick={onNext} aria-label={`${unit} seguinte`}>›</button>
    </div>
  );
}
