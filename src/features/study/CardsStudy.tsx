import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/Icon';
import { StudyScreen } from './StudyScreen';
import { shuffled, type Card } from './format';
import { MathText } from '../../components/MathText';
import { ResultMeter } from '../../components/ResultMeter';
import { nextDue, type Grade, type ProgressMap } from './progress';
import { tr } from '../../i18n';

interface Round {
  /** Noch nicht gezeigte Karten; die erste ist die aktuelle. Jede Karte kommt pro Runde genau einmal dran. */
  queue: string[];
  known: number;
  /** Karten, bei denen "Nochmal" gewählt wurde – sie kommen erst in der nächsten Runde wieder (beim Wiederholen: gleich nochmal). */
  missed: string[];
  /** Beim Wiederholen: wie oft „Nochmal“ gedrückt wurde (für die Zusammenfassung). */
  again: number;
  /** Für den Balken: pro Karte das letzte Ergebnis (gewusst = grün, „Nochmal“ = rot), in der Reihenfolge der ersten Antwort. */
  marks: { id: string; ok: boolean }[];
}

const formatIn = (ms: number) => {
  const days = Math.round((ms - Date.now()) / 86_400_000);
  if (days <= 0) return tr('heute');
  if (days === 1) return tr('morgen');
  return tr('in {0} Tagen', days);
};

/**
 * Lernmodus: Karte ansehen, umdrehen, bewerten.
 * review = „Wiederholen“: nur fällige Karten, „Nochmal“-Karten kommen in derselben Runde wieder; jede Antwort zählt für den Lernstand.
 * Sonst „Alle lernen“: jede Karte einmal, „Nochmal“-Karten am Ende wiederholbar.
 */
export function CardsStudy({
  title,
  cards,
  onClose,
  review = false,
  onGrade,
  progress,
  allIdsForNext,
}: {
  title: string;
  cards: Card[];
  onClose: () => void;
  review?: boolean;
  onGrade?: (cardId: string, grade: Grade) => void;
  progress?: ProgressMap;
  /** Alle Karten der Datei (für „nächste Wiederholung …“). */
  allIdsForNext?: string[];
}) {
  const [mix, setMix] = useState(true);
  const [reverse, setReverse] = useState(false);
  const [only, setOnly] = useState<string[] | null>(null);
  // Nur neu beginnen, wenn sich wirklich andere Karten ergeben (nicht bei jedem Neuladen der Datei).
  const idsKey = cards.map((c) => c.id).join('|');
  const allIds = useMemo(() => (idsKey ? idsKey.split('|') : []), [idsKey]);
  const makeRound = useCallback(
    (ids: string[] = allIds): Round => ({ queue: mix ? shuffled(ids) : [...ids], known: 0, missed: [], again: 0, marks: [] }),
    [allIds, mix],
  );
  const [round, setRound] = useState<Round>(() => makeRound());
  const [flipped, setFlipped] = useState(false);

  // Einstellungen geändert -> neu beginnen. (Beim Wiederholen nicht: die fälligen Karten ändern sich durchs Lernen selbst.)
  useEffect(() => {
    if (review && round.known + round.again > 0) return;
    setRound(makeRound(only ?? undefined));
    setFlipped(false);
  }, [makeRound, only]);

  const total = review ? allIds.length : round.known + round.missed.length + round.queue.length;
  const shown = review ? Math.min(total, round.known) : total - round.queue.length;
  const card = cards.find((c) => c.id === round.queue[0]);
  const done = !card;

  const answer = useCallback(
    (grade: Grade) => {
      const id = round.queue[0];
      if (!id) return;
      onGrade?.(id, grade);
      setRound((r) => {
        const [first, ...rest] = r.queue;
        if (first !== id) return r;
        const ok = grade !== 'again';
        const marks = r.marks.some((m) => m.id === id) ? r.marks.map((m) => (m.id === id ? { id, ok } : m)) : [...r.marks, { id, ok }];
        r = { ...r, marks };
        if (ok) return { ...r, queue: rest, known: r.known + 1 };
        // Wiederholen: gleich nochmal (ans Ende), sonst für die nächste Runde merken.
        return review
          ? { ...r, queue: [...rest, id], again: r.again + 1, missed: r.missed.includes(id) ? r.missed : [...r.missed, id] }
          : { ...r, queue: rest, missed: [...r.missed, id] };
      });
      setFlipped(false);
    },
    [round.queue, onGrade, review],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (done) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && (e.key === 'ArrowRight' || e.key === '3')) answer('good');
      else if (flipped && (e.key === 'ArrowDown' || e.key === '2')) answer('hard');
      else if (flipped && (e.key === 'ArrowLeft' || e.key === '1')) answer('again');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [done, flipped, answer]);

  const hard = round.missed;
  const next = review && done && progress && allIdsForNext ? nextDue(progress, allIdsForNext) : null;
  const [a, b] = card ? (reverse ? [card.back, card.front] : [card.front, card.back]) : ['', ''];

  return (
    <StudyScreen
      title={title}
      subtitle={done ? tr('Fertig') : review ? tr('Wiederholen · noch {0}', round.queue.length) : tr('Karte {0} von {1} · {2} gewusst', shown + 1, total, round.known)}
      onClose={onClose}
      actions={
        
        <>
          <button className={`icon-btn toggle${mix ? ' on' : ''}`} aria-pressed={mix} aria-label={tr('Mischen')} title={tr('Mischen')} onClick={() => setMix(!mix)}>
            <Icon name="shuffle" />
          </button>
          <button className={`icon-btn toggle${reverse ? ' on' : ''}`} aria-pressed={reverse} aria-label={tr('Rückseite zuerst')} title={tr('Rückseite zuerst')} onClick={() => setReverse(!reverse)}>
            <Icon name="swap" />
          </button>
        </>
      }
    >
      <div className="study-play">
        <ResultMeter total={total} marks={round.marks.map((m) => (m.ok ? 'ok' : 'bad'))} />

        {done && review ? (
          <div className="card study-done">
            <p className="study-big">🎉</p>
            <h2>{tr('Für heute geschafft!')}</h2>
            <p className="muted">
              {tr('{0} {1} wiederholt{2}{3}', round.known, round.known === 1 ? tr('Karte##1') : tr('Karten##n'), round.again > 0 ? tr(' – {0}× „Nochmal“.', round.again) : '.', next ? tr(' Nächste Wiederholung: {0}.', formatIn(next)) : '')}
            </p>
            <div className="input-row wrap center">
              <button className="btn primary" onClick={onClose}>
                {tr('Fertig')}
              </button>
            </div>
          </div>
        ) : done ? (
          <div className="card study-done">
            <p className="study-big">🎉</p>
            <h2>{tr('Geschafft!')}</h2>
            <p className="muted">
              {tr('{0} {1} gelernt{2}', total, total === 1 ? tr('Karte##1') : tr('Karten##n'), hard.length > 0 ? tr(' – {0} gewusst, {1} zum Wiederholen.', round.known, hard.length) : tr(' – alle gewusst.'))}
            </p>
            <div className="input-row wrap center">
              {hard.length > 0 && (
                <button className="btn primary" onClick={() => (only?.join() === hard.join() ? setRound(makeRound(hard)) : setOnly(hard))}>
                  {tr('Nur die schweren ({0})', hard.length)}
                </button>
              )}
              <button className={`btn ${hard.length ? 'ghost' : 'primary'}`} onClick={() => (only ? setOnly(null) : setRound(makeRound()))}>
                {tr('Alle nochmal')}
              </button>
              <button className="btn ghost" onClick={onClose}>
                {tr('Fertig')}
              </button>
            </div>
          </div>
        ) : (
          
          <>
            <button className={`flashcard${flipped ? ' flipped' : ''}`} onClick={() => setFlipped(!flipped)} aria-label={flipped ? tr('Rückseite – tippen zum Umdrehen') : tr('Vorderseite – tippen zum Umdrehen')}>
              <span className="flashcard-inner">
                <span className="flashcard-face front">
                  <span className="flashcard-label">{reverse ? tr('Rückseite') : tr('Vorderseite')}</span>
                  <span className="flashcard-text">{a ? <MathText text={a} /> : <span className="muted">{tr('(leer)')}</span>}</span>
                </span>
                <span className="flashcard-face back">
                  <span className="flashcard-label">{reverse ? tr('Vorderseite') : tr('Rückseite')}</span>
                  <span className="flashcard-text">{b ? <MathText text={b} /> : <span className="muted">{tr('(leer)')}</span>}</span>
                </span>
              </span>
            </button>
            {flipped ? (
              <div className="input-row grade-row">
                <button className="btn ghost grow again-btn" onClick={() => answer('again')} title={tr('Taste 1 / ←')}>
                  {tr('Nochmal')}
                </button>
                <button className="btn ghost grow hard-btn" onClick={() => answer('hard')} title={tr('Taste 2 / ↓')}>
                  {tr('Unsicher')}
                </button>
                <button className="btn primary grow" onClick={() => answer('good')} title={tr('Taste 3 / →')}>
                  <Icon name="check" size={18} />{' '}{tr('Gewusst')}
                </button>
              </div>
            ) : (
              <button className="btn primary block" onClick={() => setFlipped(true)}>
                {tr('Umdrehen')}
              </button>
            )}
            <p className="muted small center-text">
              {review
                ? tr('Gewusst → kommt erst in ein paar Tagen wieder (immer seltener). Unsicher → morgen. Nochmal → gleich noch einmal.')
                : tr('Tippe auf die Karte zum Umdrehen. Jede Karte kommt einmal dran – „Nochmal“-Karten kannst du am Ende wiederholen.')}
            </p>
          </>
        )}
      </div>
    </StudyScreen>
  );
}
