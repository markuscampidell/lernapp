import { useState } from 'react';
import type { FileItem } from '../../domain/types';
import { DetailsLockNotice, useDetailsLock } from '../../cloud/editing';
import { pathOf } from '../../domain/tree';
import { useLibrary } from '../../state/Library';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/Icon';
import { TextLine } from '../../components/TextLine';
import { FolderPicker } from '../../components/FolderPicker';
import { fileKind, formatDate, formatSize, fullName, KIND_LABEL } from '../../lib/files';
import { tr } from '../../i18n';

/**
 * Details einer Datei (ⓘ): Name, Beschreibung, Ort, Rechte, Löschen.
 * Wer die Datei nicht ändern darf, sieht alles nur zum Lesen.
 */
export function FileEditorSheet({ file, onClose, onDeleted }: { file: FileItem; onClose: () => void; onDeleted?: () => void }) {
  const { folders, updateFile, deleteFile, deleteProblem, moveProblem, canModify, online, me, userName } = useLibrary();
  const [name, setName] = useState(file.name);
  const [description, setDescription] = useState(file.description ?? '');
  const [folderId, setFolderId] = useState(file.folderId);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Nur eine Person gleichzeitig bearbeitet die Details einer geteilten Datei.
  const lock = useDetailsLock(file, canModify(file) && online);
  const editable = canModify(file) && (!file.shareId || online) && !lock.locked;
  const canDelete = !deleteProblem([], [file.id]) && !lock.locked;
  const showSave = editable && !lock.locked;
  const kind = fileKind(file);

  const attempt = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      onClose();
      after?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Das hat nicht geklappt.'));
      setBusy(false);
    }
  };
  const save = () =>
    attempt(async () => {
      if (editable) await updateFile(file, { name, description, folderId });
    });
  const remove = () => confirm(tr('„{0}“ löschen?', fullName(file))) && attempt(() => deleteFile(file.id), onDeleted);

  return (
    
    <>
      <Sheet
        title={tr('Details')}
        onClose={onClose}
        footer={
          
          <>
            {canDelete && (
              <button className="btn ghost danger" onClick={remove} disabled={busy}>
                <Icon name="trash" size={18} />{' '}{tr('Löschen')}
              </button>
            )}
            {showSave ? (
              <button className="btn primary grow" disabled={!name.trim() || busy} onClick={save}>
                {tr('Speichern')}
              </button>
            ) : (
              <button className="btn ghost grow" onClick={onClose}>
                {tr('Schließen')}
              </button>
            )}
          </>
        }
      >
        <p className="muted small details-meta">
          {tr('{0} · {1} · hinzugefügt am {2}', KIND_LABEL[kind], formatSize(file.size), formatDate(file.createdAt))}
          {file.shareId && tr(' von {0}', file.createdBy === me?.id ? tr('dir') : userName(file.createdBy))}
        </p>
        <div className="field">
          <div className="field-label">
            <span>{tr('Name')}</span>
          </div>
          <div className="input-row">
            <TextLine value={name} onChange={setName} maxLength={200} enterKeyHint="done" onEnter={() => name.trim() && editable && save()} disabled={!editable} />
            {file.ext && <span className="unit">.{file.ext}</span>}
          </div>
        </div>
        <div className="field">
          <div className="field-label">
            <span>{tr('Beschreibung')}</span>
            {editable && <span className="muted small">{tr('optional')}</span>}
          </div>
          {editable ? (
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
          ) : (
            <p className="pre-wrap">{description || <span className="muted">{tr('Keine Beschreibung')}</span>}</p>
          )}
        </div>
        <div className="field">
          <div className="field-label">
            <span>{tr('Ordner##einer')}</span>
          </div>
          <button className="card card-btn row-card" onClick={() => setPicking(true)} disabled={!editable}>
            <Icon name="folder" />
            <div className="card-main">
              <span className="wrap-text">{pathOf(folders, folderId).map((p) => p.name).join(' / ')}</span>
            </div>
            {editable && <span className="link">{tr('Verschieben')}</span>}
          </button>
        </div>
        <DetailsLockNotice {...lock} noun={tr('dieser Datei')} />
        {!editable && file.shareId && !lock.locked && (
          <p className="muted small">{online ? tr('Du darfst diese Datei nur ansehen.') : tr('Offline – Änderungen sind gerade nicht möglich.')}</p>
        )}
        {err && <p className="notice critical">{err}</p>}
      </Sheet>
      {picking && (
        <FolderPicker
          title={tr('Verschieben nach')}
          startId={folderId}
          isDisabled={(id) => id !== file.folderId && !!moveProblem([], [file.id], id)}
          onPick={(id) => {
            if (id) setFolderId(id);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
