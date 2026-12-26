import { LANG, LANGUAGES, setLanguage, tr } from '../../i18n';

/** Einstellungen → Auf diesem Gerät: Sprache der App. Der Wechsel lädt die App neu. */
export function LanguageSetting() {
  return (
    
    <>
      <h3 className="section-title">{tr('Sprache')}</h3>
      <div className="card stack">
        <div className="segmented" role="group" aria-label={tr('Sprache')}>
          {LANGUAGES.map((l) => (
            <button key={l.id} type="button" lang={l.id} className={l.id === LANG ? 'on' : ''} aria-pressed={l.id === LANG} onClick={() => setLanguage(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
        <p className="muted small">{tr('Gilt nur für dieses Gerät. Deine Ordner und Dateien werden nicht übersetzt.')}</p>
      </div>
    </>
  );
}
