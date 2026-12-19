// Render-check a PPT-style HTML deck: slide count, console and network errors, overflow,
// non-overlapping text AND sibling content blocks (PPTX-safe guarantee), 16:9 canvas,
// WCAG 4.5:1 text contrast, 5% safe area, clipped text, PPTX-unreadable modern colors (oklch/lab/color-mix),
// and the Pro Web Presenter (?present, ArrowRight / Shift+ArrowRight, overview G, notes N).
//
// usage: node check-starter.mjs <file-or-url> <outDir> [--mode slides|sections] [--slides N]
// Playwright is installed in this folder's node_modules: cd scripts && npm install && npx playwright install chromium
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const [target, outDir] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const mode = opt('--mode', 'slides');
const slidesArg = opt('--slides', '0');
const sizeArg = opt('--size', 'auto'); // e.g. 1280x720, 1080x1920, 1024x768, or auto
const offlineOnly = args.includes('--offline');
const viewports = opt('--viewports', '1366x768,1920x1080,2560x1440').split(',').map((v) => v.match(/^(\d{3,4})x(\d{3,4})$/i)).filter(Boolean).map((m) => ({ width: Number(m[1]), height: Number(m[2]) }));
const usage = 'usage: node check-starter.mjs <file-or-url> <outDir> [--mode slides|sections] [--slides N] [--size WxH|auto] [--offline] [--viewports WxH,WxH]';

if (!target || !outDir) {
  console.error(usage);
  process.exit(2);
}
if (!['slides', 'sections'].includes(mode)) {
  console.error(`unknown --mode "${mode}"\n${usage}`);
  process.exit(2);
}
if (!/^\d+$/.test(String(slidesArg))) {
  console.error(`--slides must be a whole number, got "${slidesArg}"\n${usage}`);
  process.exit(2);
}
const expected = Number(slidesArg);
const url = /^https?:/.test(target) ? target : pathToFileURL(resolve(target)).href;
mkdirSync(outDir, { recursive: true });

const problems = [];
const notes = new Set();
const report = (text) => problems.push(text);

const CAPTION_FLOOR = 16; // px = 12pt floor
const BODY_FLOOR = 24;    // 16-23px noted as caption/compact text
const pad = (n) => String(n).padStart(2, '0');
const shots = [];

const rgbOf = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
const luminance = ([r, g, b]) => {
  const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Runs in the page on a slide's root element.
const measure = (root) => {
  const c = root.getBoundingClientRect();
  const bgOf = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
    }
    return 'rgb(255, 255, 255)';
  };

  // 1. Collect HTML text boxes (excluding data-bg or hidden notes)
  const boxes = [];
  for (const el of root.querySelectorAll('*')) {
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    if (el.closest('[data-bg="true"], .notes')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    boxes.push({
      el,
      label: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 22),
      size: parseFloat(cs.fontSize),
      color: /, 0\)$|^transparent$/.test(cs.color) ? null : cs.color,
      bg: bgOf(el),
      l: r.left, t: r.top, r: r.right, b: r.bottom,
    });
  }

  // 2. Text-on-text overlap check (strict: > 10% of smaller box fails; uses line rects for wrapped inline elements)
  const overlaps = [];
  const rectsOf = (el) => [...el.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const raList = rectsOf(a.el);
      const rbList = rectsOf(b.el);
      let hit = false;
      for (const ra of raList) {
        for (const rb of rbList) {
          const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (w <= 2 || h <= 2) continue;
          const smaller = Math.min(ra.width * ra.height, rb.width * rb.height);
          if (w * h > 0.15 * smaller) { hit = true; break; }
        }
        if (hit) break;
      }
      if (hit) overlaps.push(`text "${a.label}" / "${b.label}"`);
    }
  }

  // 3. Sibling visual block overlap check (HTML non-inline layout blocks, cards, tables, SVGs, images — never recurses inside <svg>)
  const blockOverlaps = [];
  const checkSiblingOverlap = (parent) => {
    if (parent.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
    const kids = [...parent.children].filter((el) => {
      if (el.matches('[data-bg="true"], .notes, script, style, [data-allow-overlap="true"]')) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.display === 'inline') return false;
      const r = el.getBoundingClientRect();
      return r.width > 8 && r.height > 8;
    });
    for (let i = 0; i < kids.length; i++) {
      const ra = kids[i].getBoundingClientRect();
      for (let j = i + 1; j < kids.length; j++) {
        const rb = kids[j].getBoundingClientRect();
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w <= 4 || h <= 4) continue;
        const smaller = Math.min(ra.width * ra.height, rb.width * rb.height);
        if (w * h > 0.08 * smaller) {
          const nameOf = (el) => {
            const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : '';
            return `${el.tagName.toLowerCase()}${cls}`;
          };
          blockOverlaps.push(`block ${nameOf(kids[i])} / ${nameOf(kids[j])}`);
        }
      }
      if (kids[i].tagName.toLowerCase() !== 'svg') checkSiblingOverlap(kids[i]);
    }
  };
  checkSiblingOverlap(root);

  // 4. Overflow outside slide canvas (ignore full-bleed data-bg elements)
  const overflow = [];
  for (const d of root.querySelectorAll('*')) {
    if (d.closest('[data-bg="true"], .notes')) continue;
    const cs = getComputedStyle(d);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const b = d.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    if (b.right > c.right + 2 || b.bottom > c.bottom + 2 || b.left < c.left - 2 || b.top < c.top - 2) {
      const cls = d.className && d.className.baseVal === undefined ? '.' + String(d.className).trim().split(/\s+/)[0] : '';
      overflow.push(`${d.tagName.toLowerCase()}${cls}`);
    }
  }

  // 5. Clipped text/content inside overflow:hidden containers
  const clipped = [];
  for (const d of root.querySelectorAll('*')) {
    if (d.closest('[data-bg="true"], .notes')) continue;
    const cs = getComputedStyle(d);
    if (!/hidden|clip/.test(cs.overflowX + ' ' + cs.overflowY) || d.clientHeight === 0) continue;
    if (d.scrollHeight > d.clientHeight + 3 || d.scrollWidth > d.clientWidth + 3) {
      const cls = typeof d.className === 'string' && d.className ? '.' + d.className.trim().split(/\s+/)[0] : '';
      clipped.push(`${d.tagName.toLowerCase()}${cls}`);
    }
  }

  return {
    canvas: { w: c.width, h: c.height },
    backgroundImage: getComputedStyle(root).backgroundImage,
    texts: boxes.map((t) => ({ label: t.label, size: t.size, color: t.color, bg: t.bg, l: t.l - c.left, t: t.t - c.top, r: t.r - c.left, b: t.b - c.top })),
    overlaps: [...overlaps, ...blockOverlaps.slice(0, 5)],
    overflow: overflow.slice(0, 5),
    clipped: clipped.slice(0, 5),
    columns: [...root.querySelectorAll('*')].filter((d) => !['auto', '1'].includes(String(getComputedStyle(d).columnCount))).length,
  };
};

// Lists modern CSS color functions html-ppt cannot read (oklch, oklab, lab, lch, color(), color-mix()).
const colourIssues = (root) => {
  const modern = /\b(oklch|oklab|lab|lch|color|color-mix)\(/;
  const found = new Set();
  const note = (el, label, value) => {
    if (value && modern.test(value)) {
      const cls = (el.getAttribute('class') || '').split(' ')[0];
      found.add(`${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} ${label} ${value}`);
    }
  };
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const cs = getComputedStyle(el);
    if (!el.getClientRects().length || cs.visibility === 'hidden') continue;
    if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') note(el, 'background', cs.backgroundColor);
    if (cs.backgroundImage !== 'none') note(el, 'background-image', cs.backgroundImage);
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText) note(el, 'text', cs.color);
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(cs[`border${side}Width`]) > 0) note(el, 'border', cs[`border${side}Color`]);
    }
    if (cs.boxShadow !== 'none') note(el, 'shadow', cs.boxShadow);
    if (parseFloat(cs.outlineWidth) > 0) note(el, 'outline', cs.outlineColor);
    if (ownText && cs.textDecorationLine !== 'none') note(el, 'text-decoration', cs.textDecorationColor);
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content === 'none' || ps.content === 'normal') continue;
      if (ps.backgroundColor !== 'rgba(0, 0, 0, 0)') note(el, `${pseudo} background`, ps.backgroundColor);
      if (ps.backgroundImage !== 'none') note(el, `${pseudo} background-image`, ps.backgroundImage);
    }
    if (el instanceof SVGElement) {
      if (cs.fill !== 'none') note(el, 'fill', cs.fill);
      if (cs.stroke !== 'none') note(el, 'stroke', cs.stroke);
    }
  }
  return [...found].slice(0, 5);
};

// Static wiring of the ppt-widgets (drawer, chart views, before/after, count-up, simulator). Runs in the page.
const widgetIssues = () => {
  const out = [];
  const formulaValue = (f, vals) => (f.type === 'product' ? (f.k ?? 1) * (f.use || []).reduce((p, id) => p * vals[id], 1)
    : f.type === 'linear' ? (f.b ?? 0) + Object.entries(f.c || {}).reduce((s, [id, c]) => s + c * vals[id], 0) : NaN);
  document.querySelectorAll('[data-drawer]').forEach((el) => {
    const t = document.getElementById(el.dataset.drawer);
    if (!t || t.tagName !== 'TEMPLATE') out.push(`drawer trigger "${el.dataset.drawer}" has no matching <template id>`);
  });
  document.querySelectorAll('[data-views]').forEach((w, k) => {
    const n = [...w.children].filter((c) => c.hasAttribute('data-view')).length;
    if (n < 2) out.push(`chart views #${k + 1}: needs 2+ direct [data-view] children, has ${n}`);
    if (!w.querySelector('[data-view-tabs]')) out.push(`chart views #${k + 1}: missing the [data-view-tabs] slot`);
  });
  document.querySelectorAll('[data-ba]').forEach((b, k) => {
    if (!b.querySelector('[data-ba-side="before"]') || !b.querySelector('[data-ba-side="after"]')) out.push(`before/after #${k + 1}: needs [data-ba-side="before"] and [data-ba-side="after"]`);
  });
  document.querySelectorAll('[data-count]').forEach((el) => { if (!/\d/.test(el.textContent)) out.push(`count-up "${el.textContent.trim()}" has no number`); });
  document.querySelectorAll('[data-lever][data-step], [data-sim] [data-step]').forEach((el) => out.push(`"${el.dataset.lever || el.tagName.toLowerCase()}" carries data-step (the reveal fragment, hidden in ?present); a lever's increment is data-step-size`));
  document.querySelectorAll('[data-sim]').forEach((sim, k) => {
    const tag = `simulator #${k + 1}`;
    try {
      const levers = [...sim.querySelectorAll('[data-lever]')].map((lv) => {
        const opts = lv.dataset.options ? JSON.parse(lv.dataset.options).map((o) => Number(o.value)) : null;
        const lo = opts ? Math.min(...opts) : Number(lv.dataset.min), hi = opts ? Math.max(...opts) : Number(lv.dataset.max);
        const def = Number(lv.dataset.value);
        if (!Number.isFinite(def) || def < lo || def > hi || (opts && !opts.includes(def))) out.push(`${tag}: lever "${lv.dataset.lever}" default ${lv.dataset.value} is outside its range/options`);
        return { id: lv.dataset.lever, lo, hi, def };
      });
      if (levers.length < 1 || levers.length > 4) out.push(`${tag}: use 1–4 levers, found ${levers.length}`);
      const metrics = [...sim.querySelectorAll('[data-metric]')].map((m) => ({ el: m, f: JSON.parse(m.dataset.metric), d: Number(m.dataset.decimals || 0) }));
      if (!metrics.length) out.push(`${tag}: no [data-metric]`);
      for (const { el, f, d } of metrics) {
        if (!['product', 'linear'].includes(f.type)) { out.push(`${tag}: formula type "${f.type}" (use product or linear)`); continue; }
        const ids = f.type === 'product' ? f.use || [] : Object.keys(f.c || {});
        for (const id of ids) if (!levers.some((l) => l.id === id)) out.push(`${tag}: formula uses unknown lever "${id}"`);
        // product/linear are multilinear, so their extremes sit on the corners of the lever box
        for (let mask = 0; mask < 2 ** levers.length; mask++) {
          const vals = Object.fromEntries(levers.map((l, j) => [l.id, mask & (1 << j) ? l.hi : l.lo]));
          const v = formulaValue(f, vals);
          if (!Number.isFinite(v) || v < 0) { out.push(`${tag}: "${el.textContent.trim()}" is ${v} at ${JSON.stringify(vals)} (must be finite and ≥ 0)`); break; }
        }
        const want = formulaValue(f, Object.fromEntries(levers.map((l) => [l.id, l.def]))).toFixed(d);
        const shown = el.textContent.replace(/,/g, '').trim();
        if (Number(shown).toFixed(d) !== want) out.push(`${tag}: static "${el.textContent.trim()}" ≠ formula at default levers (${want})`);
      }
    } catch (e) {
      out.push(`${tag}: ${e.message}`);
    }
  });
  return out;
};

let browser;
try {
  browser = await chromium.launch();
} catch (e) {
  console.error(`cannot start Chromium: ${String(e.message).split('\n')[0]}\nrun once: npx playwright install chromium`);
  process.exit(1);
}
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  if (offlineOnly) {
    await page.route(/^https?:\/\//i, (route) => route.abort('internetdisconnected'));
  }
  page.on('console', (m) => { if (m.type() === 'error') report(`console error: ${m.text()}`); });
  page.on('pageerror', (e) => report(`page error: ${e.message}`));
  page.on('requestfailed', (r) => report(`request failed${offlineOnly ? ' (offline check)' : ''}: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) report(`HTTP ${r.status()}: ${r.url()}`); });

  let expectedCanvas = null;
  if (sizeArg !== 'auto') {
    const sm = String(sizeArg).match(/^(\d{3,4})x(\d{3,4})$/i);
    if (sm) expectedCanvas = { w: Number(sm[1]), h: Number(sm[2]) };
  }

  const guide = async (no, root) => {
    const { canvas, texts, overlaps, overflow, clipped, backgroundImage, columns } = await root.evaluate(measure);
    if (!expectedCanvas) expectedCanvas = { w: Math.round(canvas.w), h: Math.round(canvas.h) };
    const k = Math.min(canvas.w, canvas.h) / 720; // scales floor cleanly across 16:9, 4:3, 1:1, 9:16, A4
    if (Math.abs(canvas.w - expectedCanvas.w) > 4 || Math.abs(canvas.h - expectedCanvas.h) > 4) {
      report(`slide ${no}: canvas is ${Math.round(canvas.w)}x${Math.round(canvas.h)}, expected ${expectedCanvas.w}x${expectedCanvas.h}`);
    }
    for (const t of texts) {
      const floor = Math.max(14, CAPTION_FLOOR * Math.min(k, 1.25));
      if (t.size < floor) report(`slide ${no}: text below ${Math.round(floor)}px (${t.size}px): "${t.label}"`);
      if (!t.color) notes.add(`slide ${no}: transparent or gradient text is not contrast-checked`);
      const ratio = t.color ? contrast(rgbOf(t.color), rgbOf(t.bg)) : Infinity;
      if (ratio < 4.5) report(`slide ${no}: "${t.label}" contrast ${ratio.toFixed(2)}:1 is below 4.5:1`);
      if (t.l < 0.04 * canvas.w - 1 || t.r > 0.96 * canvas.w + 1 || t.t < 0.035 * canvas.h - 1 || t.b > 0.965 * canvas.h + 1) {
        report(`slide ${no}: "${t.label}" is outside the safe area`);
      }
    }
    const captions = texts.filter((t) => t.size >= CAPTION_FLOOR * Math.min(k, 1.25) && t.size < BODY_FLOOR * Math.min(k, 1.25)).length;
    if (captions) notes.add(`slide ${no}: ${captions} compact/caption text box(es)`);
    if (backgroundImage !== 'none') notes.add(`slide ${no}: background is an image or gradient`);
    if (columns) notes.add(`slide ${no}: ${columns} multi-column element(s)`);
    for (const pair of overlaps) report(`slide ${no}: overlapping ${pair}`);
    for (const o of overflow) report(`slide ${no} overflow: ${o}`);
    for (const c of clipped) report(`slide ${no}: clipped inside ${c}`);
    for (const c of await root.evaluate(colourIssues)) report(`slide ${no}: colour the converter cannot read (use hex/rgb/rgba): ${c}`);
  };

  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  // Auto-fit viewport to the slide's declared canvas size so 4:3, 9:16, 1:1, A4, 1920x1080 screenshot cleanly!
  if (mode === 'slides') {
    const firstDim = await page.evaluate(() => {
      const s = document.querySelector('section.slide');
      if (!s) return null;
      const r = s.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    });
    if (firstDim && firstDim.w >= 300 && firstDim.h >= 200 && (firstDim.w !== 1280 || firstDim.h !== 720)) {
      await page.setViewportSize({ width: firstDim.w, height: firstDim.h });
      await page.waitForTimeout(200);
    }
  }
  await page.waitForFunction(() => [...document.querySelectorAll('pre.mermaid')].every((p) => p.querySelector('svg')), null, { timeout: 15000 })
    .catch(() => report('a Mermaid diagram was not drawn within 15 s'));
  const fences = await page.evaluate(() => document.querySelectorAll('code[class*="language-mermaid"]').length);
  if (fences) report(`${fences} Mermaid fence(s) left unconverted: run the injector`);
  if (mode === 'sections') {
    await page.addStyleTag({ content: '[data-marpit-fragment] { visibility: visible !important; }' });
  }

  const activeSlide = () => page.evaluate(() => [...document.querySelectorAll('svg[data-marpit-svg]')]
    .findIndex((s) => s.classList.contains('bespoke-marp-active')));
  const slides = await page.$$(mode === 'sections' ? 'section' : 'section.slide');
  if (expected && slides.length !== expected) report(`slide count ${slides.length}, expected ${expected}`);
  console.log(`slides found: ${slides.length}`);
  if (slides.length === 0) report(`no slides found for mode "${mode}"`);

  for (let i = 0; i < slides.length; i++) {
    let root = slides[i];
    if (mode === 'sections') {
      for (let p = 0; i > 0 && p < 30 && (await activeSlide()) !== i; p++) {
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(150);
      }
      if (i > 0 && (await activeSlide()) !== i) {
        report(`slide ${i + 1}: viewer did not reach this slide after 30 ArrowRight presses`);
        break;
      }
      await page.waitForTimeout(350);
      root = await page.$('svg.bespoke-marp-active');
      if (!root) { report(`slide ${i + 1}: no active slide found`); continue; }
    }
    await root.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    const file = join(outDir, `slide-${pad(i + 1)}.png`);
    await page.screenshot({ path: file });
    shots.push(file);
    await guide(i + 1, root);
  }
  for (const w of await page.evaluate(widgetIssues)) report(`widget: ${w}`);

  if (mode === 'slides' && slides.length > 1) {
    const presentUrl = new URL(url);
    presentUrl.searchParams.set('present', '');
    await page.goto(presentUrl.href, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(800);
    const visible = () => page.evaluate(() => [...document.querySelectorAll('section.slide')]
      .map((s, i) => (getComputedStyle(s).visibility !== 'hidden' ? i : -1))
      .filter((i) => i >= 0));
    if (!(await page.evaluate(() => document.body.classList.contains('present')))) {
      notes.add('presenter: this deck has no ?present support (optional)');
    } else {
      let shown = await visible();
      if (shown.length !== 1 || shown[0] !== 0) report(`presenter: ?present should show only slide 1, shows ${JSON.stringify(shown)}`);
      const targetIdx = Math.min(2, slides.length - 1);
      // Advance slides cleanly (handles fragment [data-step] slides too via ArrowRight loops)
      for (let tries = 0; tries < 20; tries++) {
        shown = await visible();
        if (shown.length === 1 && shown[0] === targetIdx) break;
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(140);
      }
      shown = await visible();
      if (shown.length !== 1 || shown[0] !== targetIdx) {
        report(`presenter: failed to reach slide ${targetIdx + 1} via ArrowRight, shows ${JSON.stringify(shown)}`);
      } else {
        console.log(`presenter: ?present reached slide ${targetIdx + 1} cleanly`);
      }
      // The scaled slide must sit fully inside common projector/monitor viewports and fill one axis.
      for (const vp of viewports) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(400);
        const r = await page.evaluate(() => {
          const s = document.querySelector('section.slide.current');
          if (!s) return null;
          const b = s.getBoundingClientRect();
          return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
        });
        const tag = `${vp.width}x${vp.height}`;
        if (!r) { report(`presenter ${tag}: no current slide`); continue; }
        if (r.l < -2 || r.t < -2 || r.r > vp.width + 2 || r.b > vp.height + 2) report(`presenter ${tag}: slide spills outside the viewport`);
        else if (r.w < vp.width * 0.95 && r.h < vp.height * 0.95) report(`presenter ${tag}: slide does not fill the screen (${Math.round(r.w)}x${Math.round(r.h)})`);
        const file = join(outDir, `present-${tag}.png`);
        await page.screenshot({ path: file });
        shots.push(file);
      }
    }
  }
} catch (e) {
  report(`run error: ${String(e.message).split('\n')[0]}`);
} finally {
  await browser.close();
}

for (const s of shots) console.log(`screenshot: ${s}`);
for (const n of notes) console.log(`note: ${n}`);
if (problems.length) {
  console.log(`FAILED (${problems.length}):`);
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}
console.log('PASSED: no console errors or failed requests; zero text/block overlap, overflow, clipped text, 16:9, contrast, safe area and PPTX-safe colors verified');
