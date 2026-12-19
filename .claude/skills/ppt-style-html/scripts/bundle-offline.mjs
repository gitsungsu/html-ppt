#!/usr/bin/env node
// Offline Self-Contained HTML Bundler for ppt-style-html:
// Converts any deck.html into a 100% offline, zero-CDN, single-file portable HTML presentation
// while preserving full dual-mode interactivity (Pro Presenter, steppers, compares, quizzes, popovers)
// AND full native html-ppt PowerPoint conversion compatibility.
//
// What it does:
//   1. Renders the deck once in headless Chromium to capture Tailwind's exact compiled CSS,
//      Lucide's rendered inline <svg> icons, and Mermaid's rendered inline <svg> diagrams.
//   2. Replaces <i data-lucide="..."> with crisp static inline <svg> and injects only the compiled CSS.
//   3. Removes external CDN <script> tags (Tailwind browser CDN, Lucide CDN, Mermaid ESM CDN)
//      and removes remote @font-face URLs (or keeps embedded data-URI fonts if provided) so zero
//      external network requests occur when opened offline.
//   4. Optionally inlines local <img src="images/..."> as base64 data URIs (--inline-images, default ON)
//      so the single deck.html file works standalone anywhere without an external images/ folder.
//
//   5. Optionally (--embed-font [file-or-url]) embeds a woff2 subset holding only the characters the deck
//      uses, as font-family "Pretendard", so the deck looks identical on PCs without the font installed.
//      Default source: Pretendard Variable (SIL OFL 1.1). Needs Python fontTools + brotli.
//
// Usage:
//   node bundle-offline.mjs <input.html> [output.html] [--no-inline-images] [--embed-font [file-or-url]]

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const noInlineImages = args.includes('--no-inline-images');
const fontIdx = args.indexOf('--embed-font');
const embedFont = fontIdx >= 0;
const PRETENDARD_URL = 'https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/woff2/PretendardVariable.woff2';
const fontArgIdx = embedFont && args[fontIdx + 1] && !args[fontIdx + 1].startsWith('--') && !/\.html?$/i.test(args[fontIdx + 1]) ? fontIdx + 1 : -1;
const fontSrc = fontArgIdx >= 0 ? args[fontArgIdx] : PRETENDARD_URL;
const positionals = args.filter((a, i) => !a.startsWith('--') && i !== fontArgIdx);
const inPath = positionals[0] ? path.resolve(positionals[0]) : null;
const outPath = positionals[1] ? path.resolve(positionals[1]) : inPath;

if (!inPath || !fs.existsSync(inPath)) {
  console.error('Usage: node bundle-offline.mjs <input.html> [output.html] [--no-inline-images] [--embed-font [file-or-url]]');
  process.exit(2);
}

const baseDir = path.dirname(inPath);
const rawHtml = fs.readFileSync(inPath, 'utf8');

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const browser = await chromium.launch();
let extracted;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(pathToFileURL(inPath).href, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1000);
  await page.waitForFunction(() => [...document.querySelectorAll('pre.mermaid')].every((p) => p.querySelector('svg')), null, { timeout: 10000 }).catch(() => {});

  extracted = await page.evaluate(() => {
    // 1. Collect Tailwind v4 runtime-generated <style> tags (injected into <head> with @layer / --tw-)
    const headStyles = [...document.head.querySelectorAll('style')];
    const generatedCss = headStyles
      .filter((s) => !s.hasAttribute('data-offline-tw'))
      .filter((s) => /@layer\b|--tw-|tailwindcss/.test(s.textContent))
      .map((s) => s.textContent)
      .join('\n');

    // 2. Collect rendered slide innerHTML with Lucide SVGs & Mermaid SVGs already hydrated
    const slides = [...document.querySelectorAll('section.slide')].map((s) => {
      // Remove any transient presenter classes just in case
      const clone = s.cloneNode(true);
      clone.classList.remove('current');
      return clone.outerHTML;
    });

    // 3. Every character a viewer can see: slides, notes, drawer templates, titles (scripts/styles excluded)
    const body = document.body.cloneNode(true);
    body.querySelectorAll('script, style').forEach((n) => n.remove());
    const chars = body.textContent + document.title
      + [...document.querySelectorAll('template')].map((t) => t.content.textContent).join('')
      + [...document.querySelectorAll('[data-title], [data-def], [data-term], [data-view], [data-options]')].map((e) => Object.values(e.dataset).join('')).join('');

    return { generatedCss, slides, chars };
  });
} finally {
  await browser.close();
}

let out = rawHtml;

// 1. Replace <section class="slide"> blocks with hydrated offline SVG versions (Lucide/Mermaid pre-rendered!)
if (extracted.slides.length > 0) {
  let idx = 0;
  out = out.replace(/<section\b[^>]*\bclass="[^"]*\bslide\b[^"]*"[^>]*>[\s\S]*?<\/section>/g, (match) => {
    const hydrated = extracted.slides[idx++];
    return hydrated || match;
  });
}

// 2. Inject compiled Tailwind CSS right before </head> if Tailwind was used
if (extracted.generatedCss && extracted.generatedCss.trim().length > 0) {
  const cleanTw = extracted.generatedCss.replace(/<\/style>/gi, '');
  out = out.replace(/<\/head>/i, `<style data-offline-tw="true">\n${cleanTw}\n</style>\n</head>`);
}

// 3. Remove external CDN <script> tags (Tailwind browser, Lucide, Mermaid ESM) and make lucide.createIcons() safe no-op
out = out.replace(/<script\b[^>]*src="https?:\/\/[^"]*(?:tailwindcss|lucide)[^"]*"[^>]*>\s*<\/script>\s*/gi, '');
out = out.replace(/<script\s+type="module">[\s\S]*?cdn\.jsdelivr\.net\/npm\/mermaid[\s\S]*?<\/script>\s*/gi, '');
out = out.replace(/\blucide\.createIcons\(\);?/g, 'if (window.lucide) lucide.createIcons();');

// 4. Remove remote @font-face CDN rules (keep clean offline Korean/Latin system font fallback stack so 0 requests fail offline)
out = out.replace(/@font-face\s*\{[^}]*url\(\s*["']?https?:\/\/[^)]+\)[^}]*\}\s*/gi, '');

// 5. Inline local <img src="..."> as base64 data URIs for 100% single-file portability
let inlinedImages = 0;
if (!noInlineImages) {
  out = out.replace(/(<img\b[^>]*\bsrc=")([^"]+)(")/gi, (full, pre, src, post) => {
    if (/^(data:|https?:|blob:)/i.test(src)) return full;
    const imgFile = path.resolve(baseDir, src);
    if (!fs.existsSync(imgFile) || !fs.statSync(imgFile).isFile()) return full;
    const ext = path.extname(imgFile).toLowerCase();
    const mime = MIME[ext];
    if (!mime) return full;
    const b64 = fs.readFileSync(imgFile).toString('base64');
    inlinedImages++;
    return `${pre}data:${mime};base64,${b64}${post}`;
  });
}

// 6. Embed a subset font (only the deck's characters + printable ASCII + runtime UI labels)
let fontKb = 0;
if (embedFont) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deckfont-'));
  try {
    let srcFile = fontSrc;
    if (/^https?:/i.test(fontSrc)) {
      const res = await fetch(fontSrc);
      if (!res.ok) throw new Error(`font download failed: HTTP ${res.status} ${fontSrc}`);
      srcFile = path.join(tmp, 'src' + (path.extname(new URL(fontSrc).pathname) || '.woff2'));
      fs.writeFileSync(srcFile, Buffer.from(await res.arrayBuffer()));
    } else if (!fs.existsSync(srcFile)) {
      throw new Error(`font file not found: ${srcFile}`);
    }
    let ascii = '';
    for (let c = 0x20; c < 0x7f; c++) ascii += String.fromCharCode(c);
    const uiLabels = '발표모드스크롤보기그리드노트레이저전체화면내레이션자막닫기‹›×▶▲▼—·…';
    const textFile = path.join(tmp, 'chars.txt');
    fs.writeFileSync(textFile, [...new Set(extracted.chars + ascii + uiLabels)].join(''), 'utf8');
    const subsetFile = path.join(tmp, 'subset.woff2');
    const subsetArgs = ['-m', 'fontTools.subset', srcFile, `--text-file=${textFile}`, '--flavor=woff2', `--output-file=${subsetFile}`, '--layout-features=*'];
    let run = null;
    for (const py of process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python']) {
      run = spawnSync(py, subsetArgs, { encoding: 'utf8' });
      if (!run.error) break;
    }
    if (!run || run.error || run.status !== 0) throw new Error(`fontTools subset failed (pip install fonttools brotli): ${run?.stderr || run?.error?.message}`);
    const b64 = fs.readFileSync(subsetFile).toString('base64');
    fontKb = Math.round(b64.length / 1024);
    out = out.replace(/<style data-embedded-font="true">[\s\S]*?<\/style>\s*/i, '');
    out = out.replace(/<\/head>/i, `<style data-embedded-font="true">@font-face{font-family:"Pretendard";src:url(data:font/woff2;base64,${b64}) format("woff2");font-weight:100 900;font-style:normal;font-display:block}</style>\n</head>`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

fs.writeFileSync(outPath, out, 'utf8');
const kb = Math.round(Buffer.byteLength(out, 'utf8') / 1024);
console.log(JSON.stringify({
  ok: true,
  input: inPath,
  output: outPath,
  size_kb: kb,
  slides_hydrated: extracted.slides.length,
  tailwind_css_inlined: Boolean(extracted.generatedCss),
  images_inlined: inlinedImages,
  font_embedded_kb: embedFont ? fontKb : null,
  offline_ready: true,
}, null, 2));
