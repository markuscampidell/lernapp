// Texte, die fertig auf Deutsch vom Server kommen (Supabase: supabase/*.sql) – [English, Italiano].
// Ändert sich dort ein Text, hier mit anpassen; sonst erscheint er auf Deutsch.

type Pair = [en: string, it: string];

/** Feste Texte: Fehlermeldungen und Überschriften von Neuigkeiten/Benachrichtigungen. */
export const SERVER_TEXTS: Record<string, Pair> = {
  'Nur die Person, die den Eintrag erstellt hat, oder der Besitzer kann die Rechte ändern.': [
    'Only the person who created the item or the owner can change its permissions.',
    'Solo chi ha creato l’elemento o il proprietario può modificarne le autorizzazioni.',
  ],
  'Der Ordner enthält Einträge von anderen, die du nicht löschen darfst.': [
    'The folder contains items by others that you’re not allowed to delete.',
    'La cartella contiene elementi di altri che non puoi eliminare.',
  ],
  'Der Ordner enthält Einträge von anderen Personen.': ['The folder contains items by other people.', 'La cartella contiene elementi di altre persone.'],
  'Ein geteilter Ordner kann nur in einem eigenen geteilten Ordner liegen.': [
    'A shared folder can only be inside one of your own shared folders.',
    'Una cartella condivisa può stare solo in una tua cartella condivisa.',
  ],
  'Ein geteilter Ordner kann nicht in sich selbst liegen.': ['A shared folder can’t be inside itself.', 'Una cartella condivisa non può stare dentro se stessa.'],
  'Ein Ordner kann nicht in einen anderen geteilten Ordner wechseln.': [
    'A folder can’t be moved to a different shared folder.',
    'Una cartella non può passare a un’altra cartella condivisa.',
  ],
  'Der oberste geteilte Ordner kann nicht verschoben werden.': ['The top shared folder can’t be moved.', 'La cartella condivisa principale non può essere spostata.'],
  'Ungültiger oberster Ordner.': ['Invalid top folder.', 'Cartella principale non valida.'],
  'Der Zielordner gehört nicht zu diesem geteilten Ordner.': [
    'The destination folder doesn’t belong to this shared folder.',
    'La cartella di destinazione non appartiene a questa cartella condivisa.',
  ],
  'Ein Ordner kann nicht in sich selbst verschoben werden.': ['A folder can’t be moved into itself.', 'Una cartella non può essere spostata dentro se stessa.'],
  'Eine Datei kann nicht in einen anderen geteilten Ordner wechseln.': [
    'A file can’t be moved to a different shared folder.',
    'Un file non può passare a un’altra cartella condivisa.',
  ],
  'Nicht angemeldet.': ['Not logged in.', 'Accesso non effettuato.'],
  'Du kannst die Ordner nicht an dich selbst übergeben.': ['You can’t hand the folders over to yourself.', 'Non puoi passare le cartelle a te stesso.'],
  'Diese Person gibt es nicht mehr.': ['This person no longer exists.', 'Questa persona non esiste più.'],
  'Antwort gehört nicht zu dieser Datei.': ['The reply doesn’t belong to this file.', 'La risposta non appartiene a questo file.'],
  'Bitte kurz warten.': ['Please wait a moment.', 'Aspetta un attimo.'],
  'Neuer Kommentar': ['New comment', 'Nuovo commento'],
  'Neue Antwort': ['New reply', 'Nuova risposta'],
  'Neuer geteilter Ordner': ['New shared folder', 'Nuova cartella condivisa'],
  'Ordner übergeben': ['Folders handed over', 'Cartelle ricevute'],
  'Deine Datei wurde geändert': ['Your file was changed', 'Il tuo file è stato modificato'],
  'Dein Ordner wurde geändert': ['Your folder was changed', 'La tua cartella è stata modificata'],
  'Benachrichtigungen funktionieren auf diesem Gerät.': ['Notifications work on this device.', 'Le notifiche funzionano su questo dispositivo.'],
  // Kommt nicht vom Server, sondern aus public/sw.js (geteilter Text ohne Datei).
  'Geteilter Text': ['Shared text', 'Testo condiviso'],
};

/**
 * Texte mit Namen darin: [Muster, English, Italiano]; {0}, {1} … = Klammern im Muster. Das erste passende gilt.
 * Der Kommentar steht zuerst: Er enthält frei geschriebenen Text, der sonst wie ein anderes Muster aussehen könnte.
 */
export const SERVER_RULES: [pattern: string, en: string, it: string][] = [
  ['^([\\w-]+) zu „(.+?)“: (.*)$', '{0} on “{1}”: {2}', '{0} su “{1}”: {2}'],
  ['^Neu in „(.+)“$', 'New in “{0}”', 'Novità in “{0}”'],
  ['^Aktualisiert: „(.+)“$', 'Updated: “{0}”', 'Aggiornato: “{0}”'],
  ['^([\\w-]+) hat „(.+)“ mit dir geteilt\\.$', '{0} shared “{1}” with you.', '{0} ha condiviso “{1}” con te.'],
  ['^([\\w-]+) hat einen Ordner mit dir geteilt\\.$', '{0} shared a folder with you.', '{0} ha condiviso una cartella con te.'],
  [
    '^([\\w-]+) hat das Konto gelöscht und dir die eigenen geteilten Ordner übergeben\\. Du hast 30 Tage Zeit, sie zu übernehmen\\.$',
    '{0} deleted their account and handed their shared folders over to you. You have 30 days to take them over.',
    '{0} ha eliminato l’account e ti ha lasciato le proprie cartelle condivise. Hai 30 giorni per prenderle in carico.',
  ],
  ['^([\\w-]+) hat die Datei „(.+)“ hinzugefügt\\.$', '{0} added the file “{1}”.', '{0} ha aggiunto il file “{1}”.'],
  ['^([\\w-]+) hat den Ordner „(.+)“ hinzugefügt\\.$', '{0} added the folder “{1}”.', '{0} ha aggiunto la cartella “{1}”.'],
  ['^([\\w-]+) hat den Ordner „(.+)“ umbenannt \\(vorher „(.+)“\\)\\.$', '{0} renamed the folder “{1}” (previously “{2}”).', '{0} ha rinominato la cartella “{1}” (prima “{2}”).'],
  ['^([\\w-]+) hat den Ordner „(.+)“ die Beschreibung geändert\\.$', '{0} changed the description of the folder “{1}”.', '{0} ha modificato la descrizione della cartella “{1}”.'],
  ['^([\\w-]+) hat den Ordner „(.+)“ das Bild geändert\\.$', '{0} changed the image of the folder “{1}”.', '{0} ha cambiato l’immagine della cartella “{1}”.'],
  ['^([\\w-]+) hat den Ordner „(.+)“ verschoben\\.$', '{0} moved the folder “{1}”.', '{0} ha spostato la cartella “{1}”.'],
  ['^([\\w-]+) hat „(.+)“ umbenannt \\(vorher „(.+)“\\)\\.$', '{0} renamed “{1}” (previously “{2}”).', '{0} ha rinominato “{1}” (prima “{2}”).'],
  ['^([\\w-]+) hat „(.+)“ die Beschreibung geändert\\.$', '{0} changed the description of “{1}”.', '{0} ha modificato la descrizione di “{1}”.'],
  ['^([\\w-]+) hat „(.+)“ geändert\\.$', '{0} changed “{1}”.', '{0} ha modificato “{1}”.'],
  ['^([\\w-]+) hat „(.+)“ verschoben\\.$', '{0} moved “{1}”.', '{0} ha spostato “{1}”.'],
  ['^([\\w-]+) hat „(.+)“ überarbeitet\\.$', '{0} revised “{1}”.', '{0} ha rielaborato “{1}”.'],
];
