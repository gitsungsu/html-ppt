#!/usr/bin/env node
// Unified workspace, canvas, token, notes, and reusable template CLI for ppt-style-html.
// Brings full ppt-master parity (project_manager, update_spec, template create/list/apply, notes extraction)
// with zero extra dependencies.
//
// Usage:
//   node deck-ops.mjs init <projectDir> [--format ppt169|ppt43|banner|moments|xiaohongshu|story|a4|wechat|WxH]
//   node deck-ops.mjs formats
//   node deck-ops.mjs update-tokens <deck.html> [--set --primary=#123456 ...] [--font "Pretendard"]
//   node deck-ops.mjs extract-notes <deck.html> [notesDir]
//   node deck-ops.mjs template list
//   node deck-ops.mjs template create <id> --kind brand|style|layout|deck --from <deck.html> [--title "..."] [--desc "..."]
//   node deck-ops.mjs template apply <id> <deck.html> [--kind brand|style|layout|deck]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(__dirname, '..');
const TEMPLATE_ROOT = path.join(SKILL_DIR, 'templates', 'local');

export const CANVAS_FORMATS = {
  ppt169:      { id: 'ppt169',      label: 'PPT 16:9',            w: 1280, h: 720,  body: 24, padX: 68, padY: 36 },
  ppt43:       { id: 'ppt43',       label: 'PPT 4:3',             w: 1024, h: 768,  body: 22, padX: 56, padY: 38 },
  banner:      { id: 'banner',      label: 'Full-HD Banner 16:9', w: 1920, h: 1080, body: 36, padX: 96, padY: 56 },
  moments:     { id: 'moments',     label: 'Square 1:1 (IG)',     w: 1080, h: 1080, body: 30, padX: 64, padY: 64 },
  xiaohongshu: { id: 'xiaohongshu', label: 'Portrait 3:4 (RED)',  w: 1242, h: 1660, body: 44, padX: 72, padY: 84 },
  story:       { id: 'story',       label: 'Story / Reels 9:16',  w: 1080, h: 1920, body: 48, padX: 72, padY: 128 },
  a4:          { id: 'a4',          label: 'A4 Print Portrait',   w: 1240, h: 1754, body: 42, padX: 72, padY: 84 },
  wechat:      { id: 'wechat',      label: 'Article Header',      w: 900,  h: 383,  body: 24, padX: 44, padY: 28 },
};

export function resolveCanvas(spec = 'ppt169') {
  if (CANVAS_FORMATS[spec]) return CANVAS_FORMATS[spec];
  const m = String(spec).match(/^(\d{3,4})x(\d{3,4})$/i);
  if (m) {
    const w = Number(m[1]), h = Number(m[2]);
    const short = Math.min(w, h), long = Math.max(w, h);
    const span = Math.min(long, 3 * short);
    return {
      id: `${w}x${h}`,
      label: `Custom ${w}×${h}`,
      w, h,
      body: Math.max(18, Math.round(span * 0.029)),
      padX: Math.round(w * 0.055),
      padY: Math.round(h * 0.055),
    };
  }
  throw new Error(`Unknown canvas format "${spec}". Use one of ${Object.keys(CANVAS_FORMATS).join(', ')} or WxH.`);
}

const args = process.argv.slice(2);
const cmd = args[0];

const getOpt = (list, flag, def = null) => {
  const i = list.indexOf(flag);
  return i >= 0 && list[i + 1] && !list[i + 1].startsWith('--') ? list[i + 1] : def;
};
const getAllOpts = (list, flag) => {
  const res = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] === flag && list[i + 1]) res.push(list[i + 1]);
  }
  return res;
};

function parseRootTokens(html) {
  const m = html.match(/:root\s*\{([\s\S]*?)\}/);
  const tokens = {};
  if (!m) return tokens;
  const re = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;}\n]+)/g;
  let mm;
  while ((mm = re.exec(m[1])) !== null) {
    tokens[mm[1].trim()] = mm[2].trim();
  }
  return tokens;
}

function patchRootTokens(html, updates) {
  return html.replace(/(:root\s*\{)([\s\S]*?)(\})/, (full, open, body, close) => {
    let next = body;
    for (const [rawKey, val] of Object.entries(updates)) {
      const k = rawKey.startsWith('--') ? rawKey : `--${rawKey}`;
      const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(${esc}\\s*:\\s*)([^;}\\n]+)`);
      if (re.test(next)) next = next.replace(re, `$1${val}`);
      else next = `${next.trimEnd()}\n    ${k}: ${val};\n  `;
    }
    return `${open}${next}${close}`;
  });
}

function stripTags(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function loadTemplateIndex() {
  const kinds = ['brands', 'styles', 'layouts', 'decks'];
  const all = [];
  for (const dirName of kinds) {
    const idxPath = path.join(TEMPLATE_ROOT, dirName, `${dirName}_index.json`);
    if (!fs.existsSync(idxPath)) continue;
    try {
      const items = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
      if (Array.isArray(items)) all.push(...items);
    } catch { /* ignore */ }
  }
  return all;
}

if (cmd === 'formats') {
  console.log(JSON.stringify(Object.values(CANVAS_FORMATS), null, 2));
  process.exit(0);
}

if (cmd === 'init') {
  const target = args[1];
  if (!target) { console.error('Usage: node deck-ops.mjs init <projectDir> [--format ppt169]'); process.exit(2); }
  const projectDir = path.resolve(target);
  const fmt = resolveCanvas(getOpt(args, '--format', 'ppt169'));
  for (const d of ['sources', 'images', 'notes', 'audio', 'confirm_ui', 'live_editor']) {
    fs.mkdirSync(path.join(projectDir, d), { recursive: true });
  }
  const meta = {
    schema_version: 1,
    created_at: new Date().toISOString(),
    project_name: path.basename(projectDir),
    canvas: fmt,
  };
  fs.writeFileSync(path.join(projectDir, 'project.json'), JSON.stringify(meta, null, 2), 'utf8');
  console.log(JSON.stringify({ ok: true, projectDir, canvas: fmt }, null, 2));
  process.exit(0);
}

if (cmd === 'update-tokens') {
  const deckPath = args[1] ? path.resolve(args[1]) : null;
  if (!deckPath || !fs.existsSync(deckPath)) {
    console.error('Usage: node deck-ops.mjs update-tokens <deck.html> --set --primary=#123456 [--font "Pretendard"]');
    process.exit(2);
  }
  const pairs = getAllOpts(args, '--set');
  const font = getOpt(args, '--font', null);
  const updates = {};
  for (const p of pairs) {
    const eq = p.indexOf('=');
    if (eq > 0) updates[p.slice(0, eq).trim()] = p.slice(eq + 1).trim();
  }
  let html = fs.readFileSync(deckPath, 'utf8');
  if (Object.keys(updates).length > 0) html = patchRootTokens(html, updates);
  if (font) {
    html = html.replace(/(body\s*\{[\s\S]*?font-family\s*:\s*)([^;]+)/, `$1"${font}", "Malgun Gothic", sans-serif`);
  }
  fs.writeFileSync(deckPath, html, 'utf8');
  console.log(JSON.stringify({ ok: true, deckPath, updated_tokens: updates, updated_font: font || null }, null, 2));
  process.exit(0);
}

if (cmd === 'extract-notes') {
  const deckPath = args[1] ? path.resolve(args[1]) : null;
  if (!deckPath || !fs.existsSync(deckPath)) {
    console.error('Usage: node deck-ops.mjs extract-notes <deck.html> [notesDir]');
    process.exit(2);
  }
  const notesDir = args[2] ? path.resolve(args[2]) : path.join(path.dirname(deckPath), 'notes');
  fs.mkdirSync(notesDir, { recursive: true });
  const html = fs.readFileSync(deckPath, 'utf8');
  const slides = [...html.matchAll(/<section\b[^>]*\bclass="[^"]*\bslide\b[^"]*"[^>]*>([\s\S]*?)<\/section>/g)];
  const written = [];
  const totalLines = [];
  slides.forEach((m, idx) => {
    const body = m[1];
    const titleMatch = body.match(/<h[123]\b[^>]*>([\s\S]*?)<\/h[123]>/i);
    const title = titleMatch ? stripTags(titleMatch[1]).replace(/\s+/g, ' ') : `Slide ${idx + 1}`;
    const noteMatch = body.match(/<aside\b[^>]*\bclass="[^"]*\bnotes\b[^"]*"[^>]*>([\s\S]*?)<\/aside>/i);
    const text = noteMatch ? stripTags(noteMatch[1]) : '';
    const stem = `slide_${String(idx + 1).padStart(2, '0')}`;
    const outPath = path.join(notesDir, `${stem}.md`);
    fs.writeFileSync(outPath, `${text}\n`, 'utf8');
    written.push({ slide: idx + 1, file: outPath, chars: text.length, empty: text.length === 0 });
    totalLines.push(`## Slide ${idx + 1}: ${title}\n\n${text || '(노트 없음)'}\n`);
  });
  fs.writeFileSync(path.join(notesDir, 'total.md'), totalLines.join('\n'), 'utf8');
  console.log(JSON.stringify({ ok: true, slides: slides.length, notesDir, files: written }, null, 2));
  process.exit(0);
}

if (cmd === 'template') {
  const sub = args[1];
  const kindDirMap = { brand: 'brands', style: 'styles', layout: 'layouts', deck: 'decks' };

  if (sub === 'list') {
    console.log(JSON.stringify(loadTemplateIndex(), null, 2));
    process.exit(0);
  }

  if (sub === 'create') {
    const id = args[2];
    const kind = getOpt(args, '--kind', 'brand');
    const fromPath = getOpt(args, '--from', null);
    const title = getOpt(args, '--title', id);
    const desc = getOpt(args, '--desc', '');
    if (!id || !kindDirMap[kind] || !fromPath || !fs.existsSync(fromPath)) {
      console.error('Usage: node deck-ops.mjs template create <id> --kind brand|style|layout|deck --from <deck.html> [--title "..."] [--desc "..."]');
      process.exit(2);
    }
    const raw = fs.readFileSync(path.resolve(fromPath), 'utf8');
    const tokens = parseRootTokens(raw);
    const styleMatch = raw.match(/<style>([\s\S]*?)<\/style>/i);
    const profileMatch = raw.match(/<!--\s*style-profile([\s\S]*?)-->/i);
    const slides = [...raw.matchAll(/<section\b[^>]*\bclass="[^"]*\bslide\b[^"]*"[^>]*>[\s\S]*?<\/section>/g)].map((m) => m[0]);
    const sizeW = raw.match(/section\.slide\s*\{[^}]*width\s*:\s*(\d+)px/);
    const sizeH = raw.match(/section\.slide\s*\{[^}]*height\s*:\s*(\d+)px/);
    const canvas = { w: sizeW ? Number(sizeW[1]) : 1280, h: sizeH ? Number(sizeH[1]) : 720 };

    const dirName = kindDirMap[kind];
    const wsDir = path.join(TEMPLATE_ROOT, dirName, id);
    fs.mkdirSync(path.join(wsDir, 'templates'), { recursive: true });

    const spec = {
      schema_version: 1,
      id,
      kind,
      title,
      description: desc || (profileMatch ? profileMatch[1].trim().split('\n')[0] : ''),
      created_at: new Date().toISOString(),
      canvas,
      tokens,
      profile_comment: profileMatch ? profileMatch[1].trim() : '',
    };
    fs.writeFileSync(path.join(wsDir, 'templates', 'template.json'), JSON.stringify(spec, null, 2), 'utf8');
    if (styleMatch && ['style', 'layout', 'deck'].includes(kind)) {
      fs.writeFileSync(path.join(wsDir, 'templates', 'theme.css'), styleMatch[1].trim() + '\n', 'utf8');
    }
    if (['layout', 'deck'].includes(kind) && slides.length > 0) {
      // Save representative prototype slides (up to 4: cover, dense, breathing/alt, closing)
      const picks = [slides[0], slides[1], slides[Math.floor(slides.length / 2)], slides[slides.length - 1]]
        .filter((v, idx, arr) => v && arr.indexOf(v) === idx);
      fs.writeFileSync(path.join(wsDir, 'templates', 'prototypes.html'), picks.join('\n\n'), 'utf8');
    }

    // Update kind index
    const idxPath = path.join(TEMPLATE_ROOT, dirName, `${dirName}_index.json`);
    let index = [];
    if (fs.existsSync(idxPath)) {
      try { index = JSON.parse(fs.readFileSync(idxPath, 'utf8')); } catch { index = []; }
    }
    const entry = { id, kind, title, description: spec.description, canvas, tokens, root: wsDir };
    index = index.filter((x) => x.id !== id);
    index.push(entry);
    fs.writeFileSync(idxPath, JSON.stringify(index, null, 2), 'utf8');
    console.log(JSON.stringify({ ok: true, workspace: wsDir, entry }, null, 2));
    process.exit(0);
  }

  if (sub === 'apply') {
    const id = args[2];
    const deckPath = args[3] ? path.resolve(args[3]) : null;
    const kind = getOpt(args, '--kind', null);
    if (!id || !deckPath || !fs.existsSync(deckPath)) {
      console.error('Usage: node deck-ops.mjs template apply <id> <deck.html> [--kind brand|style|layout|deck]');
      process.exit(2);
    }
    const all = loadTemplateIndex();
    const hit = all.find((x) => x.id === id && (!kind || x.kind === kind));
    if (!hit) { console.error(`Template "${id}" not found in ${TEMPLATE_ROOT}`); process.exit(1); }
    const spec = JSON.parse(fs.readFileSync(path.join(hit.root, 'templates', 'template.json'), 'utf8'));
    let html = fs.readFileSync(deckPath, 'utf8');
    if (spec.tokens && Object.keys(spec.tokens).length > 0) {
      html = patchRootTokens(html, spec.tokens);
    }
    fs.writeFileSync(deckPath, html, 'utf8');
    console.log(JSON.stringify({ ok: true, applied: hit.id, kind: hit.kind, deckPath, tokens: spec.tokens }, null, 2));
    process.exit(0);
  }
}

console.error('Usage: node deck-ops.mjs <init|formats|update-tokens|extract-notes|template> ...');
process.exit(2);
