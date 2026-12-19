#!/usr/bin/env node
// Turns Live Slide Editor revision notes (live_editor/annotations.json) into surgical edit targets:
// for each pending note it prints the exact source line range and the element's source text (data: URIs elided),
// so the agent reads and edits only those lines instead of regenerating or re-reading the deck.
//
// usage: node annotations.mjs <deck.html>                 list pending notes with their source line ranges
//        node annotations.mjs <deck.html> --done id[,id]  move applied notes to live_editor/annotations.done.json
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const usage = 'usage: node annotations.mjs <deck.html> [--done id[,id...]]';
const args = process.argv.slice(2);
const deckPath = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : null;
if (!deckPath || !fs.existsSync(deckPath)) { console.error(usage); process.exit(2); }

const dir = path.join(path.dirname(deckPath), 'live_editor');
const annPath = path.join(dir, 'annotations.json');
const donePath = path.join(dir, 'annotations.done.json');
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } };
const notes = readJson(annPath, []);

const doneAt = args.indexOf('--done');
if (doneAt >= 0) {
  const ids = new Set((args[doneAt + 1] || '').split(',').map((s) => s.trim()).filter(Boolean));
  if (!ids.size) { console.error(usage); process.exit(2); }
  const moved = notes.filter((a) => ids.has(a.id));
  const unknown = [...ids].filter((id) => !moved.some((a) => a.id === id));
  fs.writeFileSync(annPath, JSON.stringify(notes.filter((a) => !ids.has(a.id)), null, 2), 'utf8');
  const stamped = moved.map((a) => ({ ...a, appliedAt: new Date().toISOString() }));
  fs.writeFileSync(donePath, JSON.stringify([...readJson(donePath, []), ...stamped], null, 2), 'utf8');
  console.log(`marked done: ${moved.length} · still pending: ${notes.length - moved.length}${unknown.length ? ` · unknown ids: ${unknown.join(', ')}` : ''}`);
  process.exit(unknown.length ? 1 : 0);
}
if (!notes.length) { console.log('no pending annotations'); process.exit(0); }

const src = fs.readFileSync(deckPath, 'utf8');

// 1. Resolve each note's child-index path in a script-free parse: the same clean DOM the editor saves from.
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
let targets;
try {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.setContent(src, { waitUntil: 'domcontentloaded' });
  targets = await page.evaluate((list) => {
    const slides = [...document.querySelectorAll('section.slide')];
    return list.map((a) => {
      const slide = slides[a.slideIndex];
      if (!slide) return { error: `slide ${a.slideNo} no longer exists` };
      let el = slide;
      for (const i of a.path || []) el = el && el.children[i];
      if (!el) return { error: 'element path no longer resolves (the slide changed after the note was pinned)' };
      return {
        tag: el.localName,
        nth: el === slide ? -1 : [...slide.querySelectorAll(el.localName)].indexOf(el),
        cls: el.getAttribute('class') || '',
        title: (slide.querySelector('h1, h2, h3')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40),
      };
    });
  }, notes);
} finally {
  await browser.close();
}

// 2. Map the element back to source offsets. Comments, raw-text elements and <template> contents are masked,
//    so the n-th start tag in the source is the n-th element of that name in the DOM.
const mask = new Uint8Array(src.length);
for (const m of src.matchAll(/<!--[\s\S]*?-->/g)) mask.fill(1, m.index, m.index + m[0].length);
for (const m of src.matchAll(/<(script|style|textarea|title|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi)) {
  mask.fill(1, m.index + m[0].indexOf('>') + 1, m.index + m[0].lastIndexOf('</'));
}
const startTagEnd = (i) => {
  for (let k = i, q = null; k < src.length; k++) {
    const c = src[k];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') return k + 1;
  }
  return src.length;
};
const tagStarts = (name, from, to) => {
  const re = new RegExp(`<${name}(?=[\\s/>])`, 'gi');
  re.lastIndex = from;
  const out = [];
  for (let m; (m = re.exec(src)) && m.index < to;) if (!mask[m.index]) out.push(m.index);
  return out;
};
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const elementEnd = (name, start) => {
  const st = startTagEnd(start);
  if (VOID.has(name.toLowerCase()) || src[st - 2] === '/') return st;
  const re = new RegExp(`<(/?)${name}(?=[\\s/>])`, 'gi');
  re.lastIndex = st;
  let depth = 1;
  for (let m; (m = re.exec(src));) {
    if (mask[m.index]) continue;
    if (m[1]) { if (--depth === 0) return startTagEnd(m.index); } else if (src[startTagEnd(m.index) - 2] !== '/') depth++;
  }
  return src.length;
};
const lineStarts = [0];
for (let i = 0; i < src.length; i++) if (src[i] === '\n') lineStarts.push(i + 1);
const lineOf = (off) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= off) lo = mid; else hi = mid - 1; } return lo + 1; };
const slideStarts = tagStarts('section', 0, src.length)
  .filter((i) => /\bclass\s*=\s*["'][^"']*\bslide\b/.test(src.slice(i, startTagEnd(i))));
const shown = (text) => {
  const t = text.replace(/data:[^"')\s]{120,}/g, (d) => `data:…[${Math.round(d.length / 1024)} KB elided]`);
  return t.length > 1600 ? `${t.slice(0, 1600)}\n…(${t.length - 1600} more chars — read the line range)` : t;
};

console.log(`${notes.length} pending note(s) in ${path.basename(deckPath)}. Edit only these line ranges in place; never regenerate the deck.\n`);
let bad = 0;
notes.forEach((a, k) => {
  const t = targets[k];
  console.log(`[${a.id}] slide ${a.slideNo}${t.title ? ` «${t.title}»` : ''}`);
  console.log(`  request: ${a.note}`);
  if (t.error) { bad++; console.log(`  ! ${t.error} — locate it by the pinned text: "${a.snippet || ''}"\n`); return; }
  const sStart = slideStarts[a.slideIndex];
  const sEnd = elementEnd('section', sStart);
  const start = t.nth < 0 ? sStart : tagStarts(t.tag, startTagEnd(sStart), sEnd)[t.nth];
  if (start === undefined) { bad++; console.log(`  ! could not map <${t.tag}> #${t.nth} to the source — locate it by the pinned text: "${a.snippet || ''}"\n`); return; }
  const end = elementEnd(t.tag, start);
  const startTag = src.slice(start, startTagEnd(start));
  const clsOk = !t.cls || startTag.includes(t.cls.split(/\s+/)[0]);
  console.log(`  target: <${t.tag}${t.cls ? ` class="${t.cls}"` : ''}> · lines ${lineOf(start)}-${lineOf(end - 1)}${clsOk ? '' : ' · ! class mismatch, confirm before editing'}`);
  console.log(shown(src.slice(start, end)).split('\n').map((l) => `    ${l}`).join('\n'));
  console.log('');
});
console.log(`after editing: node annotations.mjs ${path.basename(deckPath)} --done <id,...> · then re-run check-starter.mjs and look only at the touched slides`);
process.exit(bad ? 1 : 0);
