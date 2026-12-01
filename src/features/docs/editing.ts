// Kleine Korrekturen beim Tippen und Einfügen im Text-Dokument, wo sich die Browser ungeschickt verhalten:
// - Enter in einer „leeren“ Zeile, in der nur ein unsichtbares Hilfszeichen (hinter Formeln/Erklärungen) steht,
//   macht sonst endlos neue Punkte statt die Liste zu verlassen.
// - Enter am Ende einer Erklärung nimmt die Erklärung sonst in die neue Zeile mit.
// - Punkte (oder Absätze mit Punkten) in einen bestehenden Punkt einfügen: sonst landen sie als Unterliste
//   mitten im Punkt oder als leere, nicht löschbare Absätze darin.

const ZW = /​/g;
const LIST_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, pre';

/** Element, in dem der (zugeklappte) Cursor steht. */
function caretBlock(root: HTMLElement): { block: HTMLElement; node: Node; offset: number } | null {
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return null;
  const node = sel.anchorNode;
  if (!node || !root.contains(node)) return null;
  const el = node instanceof HTMLElement ? node : node.parentElement;
  const block = el?.closest(LIST_BLOCKS) as HTMLElement | null;
  if (!block || !root.contains(block)) return null;
  return { block, node, offset: sel.anchorOffset };
}

/** Steht in diesem Stück nichts Sichtbares (nur Hilfszeichen, Leerraum, Zeilenumbrüche, leere Hüllen)? */
function invisible(n: Node | DocumentFragment): boolean {
  if ((n.textContent ?? '').replace(ZW, '').trim()) return false;
  const el = n as Element;
  return !el.querySelector?.('img, span.math, figure, hr, ul, ol, input, div.cols');
}

/**
 * Vor Enter (beforeinput „insertParagraph“): unsichtbare Reste aufräumen, damit der Browser richtig entscheidet.
 * - Zeile wirkt leer, enthält aber Hilfszeichen -> wirklich leeren (dann verlässt Enter die Liste).
 * - Hinter dem Cursor stehen nur noch Hilfszeichen -> entfernen (sonst wandern sie in jede neue Zeile mit).
 */
export function beforeEnter(root: HTMLElement) {
  const at = caretBlock(root);
  if (!at) return;
  const { block } = at;
  // Listenpunkt mit Unterliste: nur den eigenen Text betrachten, die Unterliste bleibt.
  const own = Array.from(block.childNodes).filter((c) => !(c instanceof HTMLElement && c.matches('ul, ol')));
  const ownFrag = document.createDocumentFragment();
  own.forEach((c) => ownFrag.appendChild(c.cloneNode(true)));
  const hasZw = (block.textContent ?? '').includes('​') || !!block.querySelector('span.gloss');
  if (hasZw && invisible(ownFrag) && own.length) {
    own.forEach((c) => c.remove());
    const br = document.createElement('br');
    block.insertBefore(br, block.firstChild);
    const sel = document.getSelection()!;
    sel.collapse(block, 0);
    return;
  }
  // Rest der Zeile hinter dem Cursor (bis zu einer Unterliste) nur Hilfszeichen? Dann weg damit.
  const r = document.createRange();
  r.setStart(at.node, at.offset);
  const sub = Array.from(block.children).find((c) => c.matches('ul, ol'));
  if (sub) r.setEndBefore(sub);
  else r.setEnd(block, block.childNodes.length);
  const rest = r.cloneContents();
  if ((rest.textContent ?? '').includes('​') && invisible(rest) && !rest.querySelector('br')) {
    r.deleteContents();
    // Der Cursor bleibt am Anfang des gelöschten Stücks (= Zeilenende).
    document.getSelection()?.collapse(r.startContainer, r.startOffset);
  }
}

/** Nach Enter: leere Erklärungs-Hüllen, die der Browser in die neue Zeile mitgenommen hat, auflösen. */
export function afterEnter(root: HTMLElement) {
  const at = caretBlock(root);
  if (!at) return;
  const sel = document.getSelection()!;
  let moved = false;
  at.block.querySelectorAll<HTMLElement>('span.gloss').forEach((g) => {
    if (!invisible(g)) return;
    const hadCaret = g.contains(sel.anchorNode);
    const kids = Array.from(g.childNodes).filter((c) => !(c.nodeType === Node.TEXT_NODE && !(c.textContent ?? '').replace(ZW, '')));
    g.replaceWith(...kids);
    if (hadCaret) moved = true;
  });
  if (moved) {
    if (!at.block.firstChild) at.block.appendChild(document.createElement('br'));
    sel.collapse(at.block, 0);
  }
}

/** Inhalt eines eingefügten Absatzes/Punkts als Listenpunkt (Absätze im Punkt aufgelöst, Unterlisten bleiben). */
function toItem(src: Element, like: HTMLElement): HTMLLIElement {
  const li = document.createElement('li');
  const align = (src as HTMLElement).style?.textAlign;
  if (align) li.style.textAlign = align;
  if (src.tagName === 'LI' && src.getAttribute('data-id') && like.closest('ul')?.classList.contains('checklist')) li.dataset.id = src.getAttribute('data-id')!;
  let needBreak = false;
  for (const c of Array.from(src.childNodes)) {
    if (c instanceof HTMLElement && c.matches('p, h1, h2, h3, h4, h5, h6, blockquote, pre')) {
      if (needBreak) li.appendChild(document.createElement('br'));
      li.append(...Array.from(c.childNodes));
      needBreak = true;
    } else {
      if (needBreak && !(c instanceof HTMLElement && c.matches('ul, ol')) && (c.textContent ?? '').trim()) {
        li.appendChild(document.createElement('br'));
        needBreak = false;
      }
      li.appendChild(c);
    }
  }
  // <br> ganz am Ende eines Punkts mit Text ist überflüssig (sonst eine leere Zeile im Punkt).
  while (li.lastChild instanceof HTMLBRElement && li.childNodes.length > 1) li.lastChild.remove();
  if (!li.firstChild) li.appendChild(document.createElement('br'));
  return li;
}

/**
 * Bereinigtes HTML in einen Listenpunkt einfügen, wenn es ganze Punkte bzw. mehrere Absätze enthält:
 * Jeder Punkt/Absatz wird ein eigener Punkt neben dem aktuellen (der aktuelle wird am Cursor geteilt).
 * Gibt false zurück, wenn das nicht zutrifft (dann fügt der Browser selbst ein).
 */
export function pasteIntoList(root: HTMLElement, html: string): boolean {
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const node = sel.anchorNode;
  const el = node instanceof HTMLElement ? node : node?.parentElement;
  const li = el?.closest('li') as HTMLLIElement | null;
  if (!li || !root.contains(li)) return false;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const top = Array.from(tpl.content.childNodes).filter((n) => !(n.nodeType === Node.TEXT_NODE && !(n.textContent ?? '').trim()));
  // Diagramme, Spalten, Bilder als eigene Blöcke: dafür passt ein Listenpunkt nicht – wie bisher einfügen.
  if (top.some((n) => n instanceof HTMLElement && n.matches('figure, div, hr, img'))) return false;
  const hasList = top.some((n) => n instanceof HTMLElement && n.matches('ul, ol'));
  const blocks = top.filter((n) => n instanceof HTMLElement && n.matches('p, h1, h2, h3, h4, h5, h6, blockquote, pre'));
  if (!hasList && blocks.length < 2) return false;

  // Neue Punkte zusammenstellen
  const items: HTMLLIElement[] = [];
  let loose: HTMLElement | null = null;
  for (const n of top) {
    if (n instanceof HTMLElement && n.matches('ul, ol')) {
      loose = null;
      for (const c of Array.from(n.children)) if (c.tagName === 'LI') items.push(toItem(c, li));
    } else if (n instanceof HTMLElement && n.matches('p, h1, h2, h3, h4, h5, h6, blockquote, pre, li')) {
      loose = null;
      items.push(toItem(n, li));
    } else {
      // Text/Fett/… zwischen Blöcken: ein eigener Punkt
      if (!loose) {
        loose = document.createElement('li');
        items.push(loose as HTMLLIElement);
      }
      loose.appendChild(n);
    }
  }
  if (!items.length) return false;
  const checklist = !!li.parentElement?.classList.contains('checklist');
  if (!checklist) items.forEach((i) => i.removeAttribute('data-id'));

  // Markierten Text zuerst löschen, dann den Punkt am Cursor teilen.
  if (!sel.isCollapsed) document.execCommand('delete');
  const caret = sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!caret || !li.isConnected || !li.contains(caret.startContainer)) return false;
  const r = document.createRange();
  r.setStart(caret.startContainer, caret.startOffset);
  r.setEnd(li, li.childNodes.length);
  const right = r.extractContents();
  const rightLi = li.cloneNode(false) as HTMLLIElement;
  rightLi.removeAttribute('data-id');
  rightLi.appendChild(right);
  const out: HTMLLIElement[] = [...items];
  const rightLists = Array.from(rightLi.children).filter((c) => c.matches('ul, ol'));
  const rightText = Array.from(rightLi.childNodes).filter((c) => !rightLists.includes(c as Element));
  if (rightText.some((c) => !invisible(c))) out.push(rightLi);
  // Nur noch die Unterliste des Punkts übrig (Cursor stand am Ende seines Texts): sie gehört dann unter den letzten neuen Punkt.
  else if (rightLists.length) items[items.length - 1].append(...rightLists);
  const leftEmpty = invisible(li) && !li.querySelector('ul, ol');
  if (leftEmpty) li.replaceWith(...out);
  else li.after(...out);
  // Leere Text-Reste/Zeilenumbrüche am Ende des linken Teils entfernen
  if (!leftEmpty) while (li.lastChild && li.childNodes.length > 1 && (li.lastChild instanceof HTMLBRElement || (li.lastChild.nodeType === Node.TEXT_NODE && !(li.lastChild.textContent ?? '').replace(ZW, '')))) li.lastChild.remove();

  // Cursor ans Ende des letzten eingefügten Punkts (vor einer Unterliste)
  const last = items[items.length - 1];
  const end = document.createRange();
  const sub = Array.from(last.children).find((c) => c.matches('ul, ol'));
  if (sub) end.setStartBefore(sub);
  else {
    end.selectNodeContents(last);
    end.collapse(false);
    if (last.lastChild instanceof HTMLBRElement) end.setStartBefore(last.lastChild);
  }
  end.collapse(true);
  sel.removeAllRanges();
  sel.addRange(end);
  return true;
}
