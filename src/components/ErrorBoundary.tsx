import { Component, type ReactNode } from 'react';
import { tr } from '../i18n';

/** Fängt Abstürze ab, damit nie ein leerer Bildschirm bleibt. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="view">
        <div className="empty">
          <p className="empty-title">{tr('Hoppla, da ist etwas schiefgelaufen.')}</p>
          <p className="muted small">{tr('Deine Ordner und Dateien sind sicher gespeichert.')}</p>
          <p className="muted small mono">{this.state.error.message}</p>
          <div className="input-row center">
            <button className="btn primary" onClick={() => this.setState({ error: null })}>
              {tr('Erneut versuchen')}
            </button>
            <button className="btn ghost" onClick={() => location.reload()}>
              {tr('Neu laden')}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
