import { useState } from 'react';
import {
  applyTheme,
  applyView,
  readTheme,
  readView,
  THEME_META,
  THEMES,
  VIEW_META,
  VIEWS,
  type Theme,
  type View,
} from '../../theme';
import { SettingsHeader } from './shared';

export default function SettingsTemas() {
  const [view, setView] = useState<View>(() => readView());

  const [theme, setTheme] = useState<Theme>(() => readTheme());

  function chooseTheme(next: Theme) {
    applyTheme(next);
    setTheme(next);
  }

  function chooseView(next: View) {
    applyView(next);
    setView(next);
  }

  return (
    <div className="page themes-page">
      <SettingsHeader title="Temas" />
      <p className="muted theme-intro">
        Escolha a visualização da tela Hoje e as cores deste aparelho. As cores acompanham a aparência clara ou escura do sistema.
      </p>

      <h3 className="theme-section">Visualização da tela Hoje</h3>
      <div className="theme-grid" role="radiogroup" aria-label="Visualização da tela Hoje">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={view === v}
            className={`theme-option view-option${view === v ? ' is-active' : ''}`}
            onClick={() => chooseView(v)}
          >
            <span className="theme-preview" aria-hidden="true">
              <span className={`view-mini is-${v}`}>{v === 'painel' && <b />}<i /><i /><i /></span>
            </span>
            <span className="theme-option-copy">
              <strong>{VIEW_META[v].name}</strong>
              <small>{VIEW_META[v].description}</small>
            </span>
            <span className="theme-check" aria-hidden="true">{view === v ? '✓' : ''}</span>
          </button>
        ))}
      </div>

      <h3 className="theme-section">Cores</h3>
      <div className="theme-grid" role="radiogroup" aria-label="Cores">
        {THEMES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={theme === t}
            className={`theme-option theme-preview-${t}${theme === t ? ' is-active' : ''}`}
            onClick={() => chooseTheme(t)}
          >
            <span className="theme-preview" aria-hidden="true">
              <span className="theme-preview-top"><i /><i /><i /></span>
              <span className="theme-preview-time">08:42</span>
              <span className="theme-preview-line"><i /><i /></span>
            </span>
            <span className="theme-option-copy">
              <strong>{THEME_META[t].name}</strong>
              <small>{THEME_META[t].description}</small>
            </span>
            <span className="theme-check" aria-hidden="true">{theme === t ? '✓' : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
