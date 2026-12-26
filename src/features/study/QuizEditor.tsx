import { useMemo, useRef, useState } from 'react';
import type { FileItem } from '../../domain/types';
import { TextLine } from '../../components/TextLine';
import { DescriptionField } from '../../components/DescriptionField';
import { Icon } from '../../components/Icon';
import { Pager, StudyScreen } from './StudyScreen';
import { newAnswer, newQuestion, questionProblem, QUIZ_EXT, QUIZ_MIME, quizBlob, type Answer, type Question } from './format';
import { useDraft } from '../drafts/useDraft';
import { DraftNotices } from '../drafts/DraftNotice';
import type { Draft } from '../../storage/drafts';
import { useStudySave } from './useStudySave';
import { DetailsButton } from './DetailsButton';
import { MathPreview } from '../../components/MathText';
import { tr } from '../../i18n';

const MAX_ANSWERS = 6;
const LETTERS = 'ABCDEF';

/** Multiple-Choice-Quiz anlegen/bearbeiten: eine Frage pro Seite. */
export function QuizEditor({ file, folderId, initial, initialName, initialDescription, restore, onClose }: { file?: FileItem; folderId?: string; initial?: Question[]; initialName?: string; initialDescription?: string; restore?: Draft; onClose: () => void }) {
  const [name, setName] = useState(initialName ?? file?.name ?? '');
  const [description, setDescription] = useState(initialDescription ?? file?.description ?? '');
  const [questions, setQuestions] = useState<Question[]>(() => (initial?.length ? initial : [newQuestion()]));
  const [index, setIndex] = useState(0);
  const start = useRef(JSON.stringify({ name, description, questions }));
  const { save, busy, err, setErr } = useStudySave({ file, folderId, ext: QUIZ_EXT, mime: QUIZ_MIME, base: restore ? restore.base ?? null : undefined, askOverwrite: !!restore });
  const questionRef = useRef<HTMLTextAreaElement>(null);

  const q = questions[Math.min(index, questions.length - 1)];
  const filled = questions.filter((x) => x.text.trim()).length;
  const dirty = !!restore || JSON.stringify({ name, description, questions }) !== start.current;
  const draft = useDraft({ kind: 'quiz', file, folderId, restore, dirty, snapshot: () => ({ name, description, data: questions }) });
  const bad = useMemo(() => new Set(questions.map((x, i) => (questionProblem(x) ? i : -1)).filter((i) => i >= 0)), [questions]);
  const problem = questionProblem(q);

  const update = (patch: Partial<Question>) => setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, ...patch } : x)));
  const updateAnswer = (id: string, patch: Partial<Answer>) => update({ answers: q.answers.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
  const go = (i: number) => {
    setIndex(i);
    setTimeout(() => questionRef.current?.focus(), 0);
  };
  const add = () => {
    setQuestions((prev) => [...prev.slice(0, index + 1), newQuestion(), ...prev.slice(index + 1)]);
    go(index + 1);
  };
  const remove = () => {
    if (q.text.trim() && !confirm(tr('Diese Frage löschen?'))) return;
    if (questions.length === 1) setQuestions([newQuestion()]);
    else {
      setQuestions((prev) => prev.filter((x) => x.id !== q.id));
      setIndex(Math.max(0, index - (index === questions.length - 1 ? 1 : 0)));
    }
  };
  const close = () => {
    if (dirty && !busy && !confirm(tr('Änderungen verwerfen?'))) return;
    draft.discard();
    onClose();
  };
  const submit = async () => {
    if (!name.trim()) return setErr(tr('Gib dem Quiz einen Namen.'));
    if (filled === 0) return setErr(tr('Füge mindestens eine Frage hinzu.'));
    if (bad.size) {
      const first = [...bad][0];
      setIndex(first);
      return setErr(tr('Frage {0}: {1}', first + 1, questionProblem(questions[first])));
    }
    if (await save(name, quizBlob(questions), description)) (draft.saved(), onClose());
  };

  return (
    <StudyScreen
      notice={<DraftNotices draft={draft} onClose={onClose} />}
      onLockClose={onClose}
      editing={file}
      title={file ? tr('Quiz bearbeiten') : tr('Neues Quiz')}
      subtitle={`${filled} ${filled === 1 ? tr('Frage##1') : tr('Fragen##n')}`}
      onClose={close}
      actions={
        
        <>
          {file && <DetailsButton file={file} onRenamed={setName} onDeleted={onClose} />}
          <button className="btn primary small" onClick={submit} disabled={busy}>
            {busy ? tr('Speichert …') : tr('Speichern')}
          </button>
        </>
      }
    >
      <div className="study-form">
        <div className="field">
          <div className="field-label">
            <span>{tr('Name')}</span>
          </div>
          <TextLine autoFocus={!file} value={name} onChange={setName} placeholder={tr('z. B. Quiz Lineare Algebra')} maxLength={120} enterKeyHint="next" onEnter={() => questionRef.current?.focus()} />
        </div>
        <DescriptionField value={description} onChange={setDescription} />

        <Pager index={index} count={questions.length} noun={tr('Frage')} onIndex={go} marks={bad} />

        <div className="card edit-card">
          <label className="field">
            <span className="field-label">{tr('Frage')}</span>
            <textarea ref={questionRef} rows={3} value={q.text} onChange={(e) => update({ text: e.target.value })} placeholder={tr('z. B. Was ist die Ableitung von $\\sin x$?')} />
            <MathPreview text={q.text} />
          </label>

          <div className="field">
            <div className="field-label">
              <span>{tr('Antworten')}</span>
              <span className="muted small">{tr('Häkchen = richtig (auch mehrere)')}</span>
            </div>
            <div className="answer-list">
              {q.answers.map((a, i) => (
                <div key={a.id} className={`answer-edit${a.correct ? ' correct' : ''}`}>
                  <button
                    type="button"
                    className="answer-toggle"
                    aria-pressed={a.correct}
                    aria-label={a.correct ? tr('Antwort {0} ist richtig', LETTERS[i]) : tr('Antwort {0} als richtig markieren', LETTERS[i])}
                    onClick={() => updateAnswer(a.id, { correct: !a.correct })}
                  >
                    {a.correct ? <Icon name="check" size={16} /> : LETTERS[i]}
                  </button>
                  <TextLine value={a.text} onChange={(text) => updateAnswer(a.id, { text })} placeholder={tr('Antwort {0}', LETTERS[i])} maxLength={500} />
                  {q.answers.length > 2 && (
                    <button type="button" className="icon-btn small" aria-label={tr('Antwort {0} entfernen', LETTERS[i])} onClick={() => update({ answers: q.answers.filter((x) => x.id !== a.id) })}>
                      <Icon name="close" size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <MathPreview text={q.answers.map((a, i) => (a.text.trim() ? `${LETTERS[i]}) ${a.text}` : '')).filter(Boolean).join('\n')} />
            {q.answers.length < MAX_ANSWERS && (
              <button type="button" className="btn ghost small" onClick={() => update({ answers: [...q.answers, newAnswer()] })}>
                <Icon name="plus" size={16} />{' '}{tr('Antwort')}
              </button>
            )}
          </div>

          <label className="field">
            <span className="field-label">
              <span>{tr('Erklärung')}</span>
              <span className="muted small">{tr('optional, wird nach dem Antworten gezeigt')}</span>
            </span>
            <textarea rows={2} value={q.explanation ?? ''} onChange={(e) => update({ explanation: e.target.value })} />
            <MathPreview text={q.explanation ?? ''} />
          </label>
          {problem && q.text.trim() && <p className="notice warning">{problem}</p>}
          <p className="muted small math-hint">{tr('Formeln:')}{' '}<code>$x^2$</code>{' '}{tr('im Text,')}{' '}<code>$$\int_0^1 x\,dx$$</code>{' '}{tr('in eigener Zeile.')}</p>
        </div>

        <div className="input-row">
          <button className="btn ghost danger" onClick={remove}>
            <Icon name="trash" size={18} />{' '}{tr('Frage löschen')}
          </button>
          <button className="btn primary grow" onClick={add}>
            <Icon name="plus" size={18} />{' '}{tr('Neue Frage')}
          </button>
        </div>
        {err && <p className="notice critical">{err}</p>}
      </div>
    </StudyScreen>
  );
}
