/**
 * Runtime Hebrew -> English translator.
 *
 * The workflow pages contain hard-coded Hebrew. While the UI language is
 * English this module rewrites that text in the DOM (text nodes + a few
 * attributes) and in native dialogs (alert / confirm / prompt) using the
 * dictionary in `hebrewToEnglish.json`. The original Hebrew is remembered so
 * switching back to Hebrew restores it exactly.
 *
 * Only text that matches a dictionary entry is changed - user data such as
 * flow names that are not in the dictionary stays as typed.
 */
import dictionary from './hebrewToEnglish.json';

const HEBREW_CHAR = /[\u0590-\u05FF]/;
const TRANSLATED_ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt'];
const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Longest phrase first so that specific phrases win over their fragments.
// Matches must not be glued to other Hebrew letters (avoids corrupting words).
const rules: Array<[RegExp, string]> = Object.entries(dictionary as Record<string, string>)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([he, en]) => [
    new RegExp(`(?<![\\u0590-\\u05FF])${escapeRegExp(he)}(?![\\u0590-\\u05FF])`, 'g'),
    en,
  ]);

const cache = new Map<string, string>();

export function translateHebrew(text: string): string {
  if (!text || !HEBREW_CHAR.test(text)) return text;
  const cached = cache.get(text);
  if (cached !== undefined) return cached;
  let out = text;
  for (const [pattern, english] of rules) {
    // Replacement function => "$" in the English text is never special.
    out = out.replace(pattern, () => english);
    if (!HEBREW_CHAR.test(out)) break;
  }
  if (cache.size > 5000) cache.clear();
  cache.set(text, out);
  return out;
}

interface TextRecord { original: string; translated: string }
interface AttrRecord { original: string; translated: string }

const textNodes = new Map<Text, TextRecord>();
const attrNodes = new Map<Element, Map<string, AttrRecord>>();
let observer: MutationObserver | null = null;
let nativeDialogs: { alert: typeof window.alert; confirm: typeof window.confirm; prompt: typeof window.prompt } | null = null;

function translateTextNode(node: Text): void {
  const current = node.nodeValue ?? '';
  const record = textNodes.get(node);
  if (record && record.translated === current) return; // already ours
  if (!HEBREW_CHAR.test(current)) {
    if (record) textNodes.delete(node);
    return;
  }
  const translated = translateHebrew(current);
  if (translated === current) return;
  textNodes.set(node, { original: current, translated });
  node.nodeValue = translated;
}

function translateAttribute(el: Element, attr: string): void {
  const current = el.getAttribute(attr);
  if (current === null) return;
  const records = attrNodes.get(el);
  const record = records?.get(attr);
  if (record && record.translated === current) return;
  if (!HEBREW_CHAR.test(current)) {
    records?.delete(attr);
    return;
  }
  const translated = translateHebrew(current);
  if (translated === current) return;
  const map = records ?? new Map<string, AttrRecord>();
  map.set(attr, { original: current, translated });
  attrNodes.set(el, map);
  el.setAttribute(attr, translated);
}

function translateSubtree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    const parent = root.parentElement;
    if (!parent || !SKIPPED_TAGS.has(parent.tagName)) translateTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const rootEl = root as Element;
  if (SKIPPED_TAGS.has(rootEl.tagName)) return;

  const translateAttrs = (el: Element) => {
    for (const attr of TRANSLATED_ATTRIBUTES) translateAttribute(el, attr);
  };
  translateAttrs(rootEl);
  rootEl.querySelectorAll('[placeholder],[title],[aria-label],[alt]').forEach(translateAttrs);

  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (parent && SKIPPED_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      return HEBREW_CHAR.test(node.nodeValue ?? '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  const pending: Text[] = [];
  while (walker.nextNode()) pending.push(walker.currentNode as Text);
  pending.forEach(translateTextNode);
}

function handleMutations(mutations: MutationRecord[]): void {
  for (const mutation of mutations) {
    if (mutation.type === 'childList') {
      mutation.addedNodes.forEach(translateSubtree);
    } else if (mutation.type === 'characterData') {
      const parent = mutation.target.parentElement;
      if (!parent || !SKIPPED_TAGS.has(parent.tagName)) translateTextNode(mutation.target as Text);
    } else if (mutation.type === 'attributes' && mutation.attributeName) {
      translateAttribute(mutation.target as Element, mutation.attributeName);
    }
  }
}

function patchNativeDialogs(): void {
  if (nativeDialogs) return;
  nativeDialogs = {
    alert: window.alert.bind(window),
    confirm: window.confirm.bind(window),
    prompt: window.prompt.bind(window),
  };
  const originals = nativeDialogs;
  window.alert = (message?: unknown) => originals.alert(translateHebrew(String(message ?? '')));
  window.confirm = (message?: string) => originals.confirm(translateHebrew(message ?? ''));
  window.prompt = (message?: string, defaultValue?: string) =>
    originals.prompt(translateHebrew(message ?? ''), defaultValue);
}

function restoreNativeDialogs(): void {
  if (!nativeDialogs) return;
  window.alert = nativeDialogs.alert;
  window.confirm = nativeDialogs.confirm;
  window.prompt = nativeDialogs.prompt;
  nativeDialogs = null;
}

/** Start translating the page (and everything rendered later) to English. */
export function enableEnglishTranslation(): void {
  if (observer) return;
  patchNativeDialogs();
  translateSubtree(document.body);
  observer = new MutationObserver(handleMutations);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATED_ATTRIBUTES,
  });
}

/** Stop translating and put the original Hebrew text back. */
export function disableEnglishTranslation(): void {
  if (!observer) return;
  observer.disconnect();
  observer = null;
  restoreNativeDialogs();

  textNodes.forEach((record, node) => {
    if (node.isConnected && node.nodeValue === record.translated) node.nodeValue = record.original;
  });
  textNodes.clear();

  attrNodes.forEach((records, el) => {
    if (!el.isConnected) return;
    records.forEach((record, attr) => {
      if (el.getAttribute(attr) === record.translated) el.setAttribute(attr, record.original);
    });
  });
  attrNodes.clear();
}
