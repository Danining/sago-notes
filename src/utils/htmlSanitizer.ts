/**
 * Strict DOM-based HTML whitelist sanitizer for Sago Notes rich text blocks.
 * Neutralizes XSS vectors (<script>, <iframe>, on* handlers, javascript: URIs,
 * malicious CSS) while preserving Sago Notes inline formatting, Cloze tapes,
 * [[WikiLinks]], Footnote refs, and KaTeX inline math spans.
 */

const ALLOWED_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'mark',
  'code',
  'br',
  'span',
  'sup',
  'sub',
  'a',
  // KaTeX MathML/HTML presentation tags inside .sago-inline-math
  'math',
  'semantics',
  'mrow',
  'mi',
  'mn',
  'mo',
  'msup',
  'msub',
  'msubsup',
  'mfrac',
  'msqrt',
  'mroot',
  'mtable',
  'mtr',
  'mtd',
  'mtext',
  'mspace',
  'annotation',
]);

const SAFE_COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|transparent|inherit|currentcolor|var\(--[a-z0-9-]+\))$/i;
const SAFE_FONT_SIZE_RE = /^(1[0-9]|2[0-9]|3[0-6])px$|^(0?\.\d+|1(?:\.\d+)?|2(?:\.\d+)?)(rem|em)$/i;
const SAFE_URL_RE = /^(https?:|mailto:|#)/i;

const SAGO_ALLOWED_CLASSES = new Set([
  'sago-cloze',
  'sago-wikilink',
  'sago-footnote-ref',
  'sago-inline-math',
  'sago-inline-code',
]);

function sanitizeStyleAttribute(rawStyle: string): string {
  const safeParts: string[] = [];
  const declarations = rawStyle.split(';');
  for (const decl of declarations) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!val || /expression|url\s*\(|javascript:|import/i.test(val)) continue;

    if (prop === 'color' || prop === 'background-color') {
      if (SAFE_COLOR_RE.test(val)) safeParts.push(`${prop}: ${val}`);
    } else if (prop === 'font-size') {
      if (SAFE_FONT_SIZE_RE.test(val)) safeParts.push(`font-size: ${val}`);
    } else if (prop === 'border-radius' && /^\d{1,2}px$/.test(val)) {
      safeParts.push(`border-radius: ${val}`);
    } else if (prop === 'padding' && /^0\s+[0-9]{1,2}px$/.test(val)) {
      safeParts.push(`padding: ${val}`);
    }
  }
  return safeParts.join('; ');
}

function sanitizeNode(node: Node, doc: Document, insideKatex: boolean): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  // Hard-drop dangerous elements and their children completely
  if (
    tag === 'script' ||
    tag === 'style' ||
    tag === 'iframe' ||
    tag === 'object' ||
    tag === 'embed' ||
    tag === 'form' ||
    tag === 'input' ||
    tag === 'button' ||
    tag === 'textarea' ||
    tag === 'meta' ||
    tag === 'link' ||
    tag === 'svg'
  ) {
    // Preserve KaTeX decorative SVG only inside verified .sago-inline-math
    if (tag === 'svg' && insideKatex) {
      const cloned = el.cloneNode(true) as HTMLElement;
      cloned.querySelectorAll('script, foreignObject').forEach((bad) => bad.remove());
      for (const attr of Array.from(cloned.attributes)) {
        if (attr.name.toLowerCase().startsWith('on')) cloned.removeAttribute(attr.name);
      }
      return cloned;
    }
    return null;
  }

  // Convert block wrappers from pasted HTML (div/p) into clean inline + line breaks
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const cleanChild = sanitizeNode(child, doc, insideKatex);
      if (cleanChild) frag.appendChild(cleanChild);
    }
    if ((tag === 'div' || tag === 'p' || tag === 'li') && frag.childNodes.length > 0) {
      frag.appendChild(doc.createElement('br'));
    }
    return frag;
  }

  const cleanEl = doc.createElement(tag);
  const classList = Array.from(el.classList || []);
  const isInlineMath = classList.includes('sago-inline-math');
  const nextInsideKatex = insideKatex || isInlineMath;

  // Preserve safe classes
  const keptClasses = nextInsideKatex
    ? classList.filter((c) => /^[a-z0-9_-]+$/i.test(c))
    : classList.filter((c) => SAGO_ALLOWED_CLASSES.has(c));
  if (keptClasses.length > 0) {
    cleanEl.setAttribute('class', keptClasses.join(' '));
  }

  // Preserve safe attributes strictly by whitelist
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    const val = attr.value;
    if (name.startsWith('on')) continue;

    if (name === 'style') {
      if (nextInsideKatex) {
        if (!/expression|url\s*\(|javascript:/i.test(val)) {
          cleanEl.setAttribute('style', val);
        }
      } else {
        const cleanStyle = sanitizeStyleAttribute(val);
        if (cleanStyle) cleanEl.setAttribute('style', cleanStyle);
      }
    } else if (name === 'href' && tag === 'a') {
      if (SAFE_URL_RE.test(val.trim())) {
        cleanEl.setAttribute('href', val.trim());
        cleanEl.setAttribute('rel', 'noopener noreferrer');
        cleanEl.setAttribute('target', '_blank');
      }
    } else if (name === 'title' || name === 'aria-hidden' || name === 'contenteditable') {
      if (name === 'contenteditable' && val !== 'false') continue;
      cleanEl.setAttribute(name, val);
    } else if (
      name === 'data-cloze-id' ||
      name === 'data-revealed' ||
      name === 'data-link-target' ||
      name === 'data-footnote-id' ||
      name === 'data-footnote-num' ||
      name === 'data-latex' ||
      name === 'encoding'
    ) {
      cleanEl.setAttribute(name, val);
    }
  }

  for (const child of Array.from(el.childNodes)) {
    const cleanChild = sanitizeNode(child, doc, nextInsideKatex);
    if (cleanChild) cleanEl.appendChild(cleanChild);
  }

  return cleanEl;
}

export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof DOMParser === 'undefined') {
    return rawHtml
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }
  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const root = parsed.body.firstElementChild;
  if (!root) return '';

  const outDoc = document.implementation.createHTMLDocument('');
  const container = outDoc.createElement('div');
  for (const child of Array.from(root.childNodes)) {
    const clean = sanitizeNode(child, outDoc, false);
    if (clean) container.appendChild(clean);
  }
  // Remove stray trailing <br> introduced by single-paragraph paste wrappers
  return container.innerHTML.replace(/(?:<br\s*\/?>)+$/i, '');
}
