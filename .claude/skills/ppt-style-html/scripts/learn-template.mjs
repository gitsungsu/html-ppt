#!/usr/bin/env node
// Zero-dependency, offline-safe Corporate Template Learner for ppt-style-html.
// Works on locked-down corporate PCs using ONLY Node.js built-in modules (no npm installs, no Python, no PowerPoint COM).
//
// Subcommands:
//   node learn-template.mjs pptx <id> <a.pptx> [b.pptx ...] [--title "..."] [--desc "..."] [--primary <file.pptx>]
//   node learn-template.mjs image <id> <img1> [img2 ...] [--title "..."] [--desc "..."] [--logo <logo.png>] [--canvas WxH]
//   node learn-template.mjs finalize <id> [--spec <refined.json>]
//
// Outputs under <skill>/templates/local/decks/<id>/:
//   templates/template.json
//   templates/theme.css
//   templates/prototypes.html
//   templates/style_guide.md
//   assets/*           (extracted logos/backgrounds or provided --logo)
//   references/*       (for image inputs)
//   vision_brief.json  (for image inputs to refine via AI Vision)

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(__dirname, '../templates/local');
const DECKS_DIR = path.join(TEMPLATE_ROOT, 'decks');
const DECKS_INDEX = path.join(DECKS_DIR, 'decks_index.json');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const UNSUPPORTED_EXTS = new Set(['.emf', '.wmf', '.emz', '.wmz']);

// ------------------------------------------------------------------ CLI utils

const args = process.argv.slice(2);
const cmd = args[0];

function parseArgs(list) {
  const positionals = [];
  const opts = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = list[i + 1];
      if (next && !next.startsWith('--')) {
        opts[k] = next;
        i++;
      } else {
        opts[k] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, opts };
}

function sanitizeId(raw) {
  const clean = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9가-힣_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!clean) throw new Error('Template <id> must contain at least one alphanumeric/Korean character.');
  return clean;
}

// ------------------------------------------------------------------ Pure Node ZIP reader

function readZipEntries(buf) {
  // Find End of Central Directory (signature 0x06054b50)
  const minOffset = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a valid ZIP/PPTX file (EOCD not found).');
  const cdCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  let p = cdOffset;
  for (let i = 0; i < cdCount; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    entries.set(name, { name, method, compSize, localOffset });
  }
  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name.replace(/^\/+/, '')),
    read: (name) => {
      const e = entries.get(name.replace(/^\/+/, ''));
      if (!e) return null;
      const lp = e.localOffset;
      if (lp + 30 > buf.length || buf.readUInt32LE(lp) !== 0x04034b50) return null;
      const lnLen = buf.readUInt16LE(lp + 26);
      const lxLen = buf.readUInt16LE(lp + 28);
      const start = lp + 30 + lnLen + lxLen;
      const slice = buf.subarray(start, start + e.compSize);
      if (e.method === 0) return Buffer.from(slice);
      if (e.method === 8) return zlib.inflateRawSync(slice);
      throw new Error(`Unsupported ZIP compression method ${e.method} in ${e.name}`);
    },
    readText: (name) => {
      const b = entries.has(name.replace(/^\/+/, '')) ? null : undefined;
      void b;
      const e = entries.get(name.replace(/^\/+/, ''));
      if (!e) return null;
      const lp = e.localOffset;
      if (lp + 30 > buf.length || buf.readUInt32LE(lp) !== 0x04034b50) return null;
      const lnLen = buf.readUInt16LE(lp + 26);
      const lxLen = buf.readUInt16LE(lp + 28);
      const start = lp + 30 + lnLen + lxLen;
      const slice = buf.subarray(start, start + e.compSize);
      const raw = e.method === 0 ? slice : zlib.inflateRawSync(slice);
      return raw.toString('utf8');
    },
  };
}

function resolveZipPath(baseFile, target) {
  if (!target) return '';
  if (target.startsWith('/')) return target.slice(1);
  const dir = path.posix.dirname(baseFile);
  return path.posix.normalize(path.posix.join(dir, target)).replace(/^\/+/, '');
}

function parseRels(xml, baseFile) {
  const map = new Map();
  if (!xml) return map;
  const re = /<Relationship\b([^>]*?)\/?\s*>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const id = (attrs.match(/\bId="([^"]+)"/i) || [])[1];
    const target = (attrs.match(/\bTarget="([^"]+)"/i) || [])[1];
    const type = (attrs.match(/\bType="([^"]+)"/i) || [])[1] || '';
    if (id && target) {
      map.set(id, { id, type, target: /^https?:/i.test(target) ? target : resolveZipPath(baseFile, target) });
    }
  }
  return map;
}

function relsPathFor(partPath) {
  const dir = path.posix.dirname(partPath);
  const base = path.posix.basename(partPath);
  return `${dir === '.' ? '' : dir + '/'}_rels/${base}.rels`;
}

// ------------------------------------------------------------------ Colour & WCAG helpers

function normHex(raw) {
  if (!raw) return null;
  const h = String(raw).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(h)) return `#${h.toLowerCase()}`;
  return null;
}

function hexToRgb(hex) {
  const h = normHex(hex);
  if (!h) return [0, 0, 0];
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function rgbToHex(r, g, b) {
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mixHex(hexA, hexB, t = 0.5) {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function relLum(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const l1 = relLum(a), l2 = relLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function chroma(hex) {
  const [r, g, b] = hexToRgb(hex);
  return Math.max(r, g, b) - Math.min(r, g, b);
}

function ensureContrast(fg, bg, minRatio = 4.5) {
  if (contrastRatio(fg, bg) >= minRatio) return normHex(fg);
  const target = relLum(bg) > 0.45 ? '#111827' : '#f8fafc';
  for (let i = 1; i <= 10; i++) {
    const mixed = mixHex(fg, target, i / 10);
    if (contrastRatio(mixed, bg) >= minRatio) return mixed;
  }
  return target;
}

function weightedMode(map) {
  let best = null, bestW = -1;
  for (const [k, w] of map.entries()) {
    if (w > bestW) { best = k; bestW = w; }
  }
  return best;
}

function addWeight(map, key, w = 1) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + w);
}

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function majorityVote(values, primaryVal) {
  const counts = new Map();
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    const key = typeof v === 'string' ? v : JSON.stringify(v);
    counts.set(key, { val: v, count: (counts.get(key)?.count || 0) + 1 });
  }
  if (!counts.size) return { value: null, conflict: false };
  const sorted = [...counts.values()].sort((a, b) => b.count - a.count);
  const tied = sorted.length > 1 && sorted[0].count === sorted[1].count;
  if (tied && primaryVal !== undefined && primaryVal !== null && primaryVal !== '') {
    return { value: primaryVal, conflict: true };
  }
  return { value: sorted[0].val, conflict: tied };
}

function cleanFontName(name) {
  if (!name) return null;
  const n = String(name).trim().replace(/^\+m[jn]-.+$/i, '').replace(/\s+(Regular|Bold|Light|Medium|SemiBold|ExtraBold|Black|Thin)$/i, '').trim();
  return n || null;
}

// ------------------------------------------------------------------ Image header dimensions (PNG / JPEG / WebP)

function getImageDimensions(buf, ext) {
  const e = String(ext || '').toLowerCase();
  if (e === '.png' && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if ((e === '.jpg' || e === '.jpeg') && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      const len = buf.readUInt16BE(i + 2);
      i += 2 + len;
    }
  }
  if (e === '.webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  if (e === '.svg') {
    const txt = buf.toString('utf8', 0, Math.min(buf.length, 4096));
    const vb = txt.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/i);
    if (vb) return { w: Math.round(Number(vb[1])), h: Math.round(Number(vb[2])) };
  }
  return { w: 1280, h: 720 };
}

function normalizeCanvas(w, h) {
  if (!w || !h) return { w: 1280, h: 720 };
  const ratio = w / h;
  if (Math.abs(ratio - 16 / 9) < 0.08) return { w: 1280, h: 720 };
  if (Math.abs(ratio - 4 / 3) < 0.08) return { w: 1024, h: 768 };
  return { w: 1280, h: Math.round(1280 / ratio) };
}

// ------------------------------------------------------------------ PPTX extractor

function parseThemeColors(themeXml) {
  const palette = {};
  const scheme = (themeXml.match(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/i) || [])[0] || '';
  const keys = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  for (const k of keys) {
    const blk = (scheme.match(new RegExp(`<a:${k}\\b[\\s\\S]*?<\\/a:${k}>`, 'i')) || [])[0] || '';
    const srgb = (blk.match(/<a:srgbClr\b[^>]*val="([0-9a-fA-F]{6})"/i) || [])[1];
    const sys = (blk.match(/<a:sysClr\b[^>]*lastClr="([0-9a-fA-F]{6})"/i) || [])[1];
    if (srgb || sys) palette[k] = normHex(srgb || sys);
  }
  return palette;
}

function parseThemeFonts(themeXml) {
  const pick = (tag) => {
    const blk = (themeXml.match(new RegExp(`<a:${tag}\\b[\\s\\S]*?<\\/a:${tag}>`, 'i')) || [])[0] || '';
    const latin = cleanFontName((blk.match(/<a:latin\b[^>]*typeface="([^"]+)"/i) || [])[1]);
    const ea = cleanFontName((blk.match(/<a:ea\b[^>]*typeface="([^"]+)"/i) || [])[1]);
    const hang = cleanFontName((blk.match(/<a:font\b[^>]*script="Hang"[^>]*typeface="([^"]+)"/i) || [])[1]);
    return { latin, ea: hang || ea };
  };
  return { major: pick('majorFont'), minor: pick('minorFont') };
}

function parseXmlSrgb(xmlBlock, palette) {
  if (!xmlBlock) return null;
  const srgb = (xmlBlock.match(/<a:srgbClr\b[^>]*val="([0-9a-fA-F]{6})"/i) || [])[1];
  if (srgb) return normHex(srgb);
  const scheme = (xmlBlock.match(/<a:schemeClr\b[^>]*val="([^"]+)"/i) || [])[1];
  if (scheme) {
    const map = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
    return palette[map[scheme] || scheme] || null;
  }
  return null;
}

function extractPptxSample(filePath) {
  const buf = fs.readFileSync(filePath);
  const zip = readZipEntries(buf);
  const baseName = path.basename(filePath);
  const warnings = [];

  const presXml = zip.readText('ppt/presentation.xml');
  if (!presXml) throw new Error(`${filePath}: missing ppt/presentation.xml`);
  const szMatch = presXml.match(/<p:sldSz\b([^>]*)/i);
  const cx = Number(((szMatch?.[1] || '').match(/\bcx="(\d+)"/i) || [])[1] || 12192000);
  const cy = Number(((szMatch?.[1] || '').match(/\bcy="(\d+)"/i) || [])[1] || 6858000);
  const canvas = normalizeCanvas(cx, cy);
  const scaleX = canvas.w / cx;
  const scaleY = canvas.h / cy;

  const themeFile = zip.names.find((n) => /^ppt\/theme\/theme1\.xml$/i.test(n)) || zip.names.find((n) => /^ppt\/theme\/theme\d+\.xml$/i.test(n));
  const themeXml = themeFile ? zip.readText(themeFile) : '';
  const palette = themeXml ? parseThemeColors(themeXml) : {};
  const themeFonts = themeXml ? parseThemeFonts(themeXml) : { major: {}, minor: {} };

  // Slide-level observed styles
  const titleFontW = new Map(), bodyFontW = new Map();
  const titleColW = new Map(), bodyColW = new Map(), accentColW = new Map();
  const titleSizeW = new Map(), bodySizeW = new Map();
  const titleBoxes = [], bodyBoxes = [];
  const tableHeaderFillW = new Map(), tableHeaderTextW = new Map();
  const slideMediaHits = new Map(); // mediaPath -> { count, box, ext, data }

  const slideFiles = zip.names
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

  const readRuns = (spXml, isTitle) => {
    const runRe = /<a:r\b[\s\S]*?<\/a:r>/gi;
    let rm;
    while ((rm = runRe.exec(spXml)) !== null) {
      const rXml = rm[0];
      const txt = (rXml.match(/<a:t>([\s\S]*?)<\/a:t>/i) || [])[1] || '';
      const weight = Math.max(1, txt.trim().length);
      if (!txt.trim()) continue;
      const rPr = (rXml.match(/<a:rPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:rPr>)/i) || []);
      const rAttrs = rPr[1] || '';
      const rInner = rPr[2] || '';
      const sz = Number((rAttrs.match(/\bsz="(\d+)"/i) || [])[1] || 0);
      if (sz > 0) {
        const px = Math.round((sz / 100) * (canvas.w / 960));
        if (px >= 10 && px <= 96) addWeight(isTitle ? titleSizeW : bodySizeW, px, weight);
      }
      const fEa = cleanFontName((rInner.match(/<a:ea\b[^>]*typeface="([^"]+)"/i) || [])[1]);
      const fLat = cleanFontName((rInner.match(/<a:latin\b[^>]*typeface="([^"]+)"/i) || [])[1]);
      if (fEa || fLat) addWeight(isTitle ? titleFontW : bodyFontW, fEa || fLat, weight);
      const fill = (rInner.match(/<a:solidFill\b[\s\S]*?<\/a:solidFill>/i) || [])[0];
      const col = parseXmlSrgb(fill, palette);
      if (col) {
        addWeight(isTitle ? titleColW : bodyColW, col, weight);
        if (chroma(col) >= 42) addWeight(accentColW, col, weight);
      }
    }
  };

  const scanPictures = (xml, rels, countMap, isMasterOrLayout) => {
    const picRe = /<p:pic\b[\s\S]*?<\/p:pic>/gi;
    let pm;
    while ((pm = picRe.exec(xml)) !== null) {
      const pic = pm[0];
      const embed = (pic.match(/<a:blip\b[^>]*r:embed="([^"]+)"/i) || [])[1];
      if (!embed || !rels.has(embed)) continue;
      const target = rels.get(embed).target;
      const ext = path.posix.extname(target).toLowerCase();
      if (UNSUPPORTED_EXTS.has(ext)) {
        warnings.push(`${target}: ${ext.toUpperCase()} skipped`);
        continue;
      }
      if (!IMAGE_EXTS.has(ext)) continue;
      const off = pic.match(/<a:off\b[^>]*x="(-?\d+)"[^>]*y="(-?\d+)"/i);
      const ex = pic.match(/<a:ext\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/i);
      const box = off && ex ? {
        x: Math.round(Number(off[1]) * scaleX),
        y: Math.round(Number(off[2]) * scaleY),
        w: Math.round(Number(ex[1]) * scaleX),
        h: Math.round(Number(ex[2]) * scaleY),
      } : null;
      const cur = countMap.get(target) || { count: 0, box, ext, isChrome: isMasterOrLayout };
      cur.count++;
      if (isMasterOrLayout) cur.isChrome = true;
      if (!cur.box && box) cur.box = box;
      countMap.set(target, cur);
    }
  };

  // Master & layouts
  for (const part of zip.names.filter((n) => /^ppt\/(slideMasters\/slideMaster|slideLayouts\/slideLayout)\d+\.xml$/i.test(n))) {
    const xml = zip.readText(part);
    const rels = parseRels(zip.readText(relsPathFor(part)), part);
    scanPictures(xml, rels, slideMediaHits, true);
  }

  for (const sf of slideFiles) {
    const xml = zip.readText(sf);
    const rels = parseRels(zip.readText(relsPathFor(sf)), sf);
    scanPictures(xml, rels, slideMediaHits, false);

    // Shapes (title vs body)
    const spRe = /<p:sp\b[\s\S]*?<\/p:sp>/gi;
    let sm;
    while ((sm = spRe.exec(xml)) !== null) {
      const sp = sm[0];
      const phType = ((sp.match(/<p:ph\b[^>]*type="([^"]+)"/i) || [])[1] || '').toLowerCase();
      const isTitle = phType === 'title' || phType === 'ctrtitle';
      const isBody = phType === 'body' || phType === 'obj' || phType === 'subtitle';
      readRuns(sp, isTitle);
      const off = sp.match(/<a:off\b[^>]*x="(-?\d+)"[^>]*y="(-?\d+)"/i);
      const ex = sp.match(/<a:ext\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/i);
      if (off && ex) {
        const box = {
          x: Math.round(Number(off[1]) * scaleX),
          y: Math.round(Number(off[2]) * scaleY),
          w: Math.round(Number(ex[1]) * scaleX),
          h: Math.round(Number(ex[2]) * scaleY),
        };
        if (isTitle && box.w > 80 && box.h > 20) titleBoxes.push(box);
        if (isBody && box.w > 120 && box.h > 40) bodyBoxes.push(box);
      }
      // Solid fills on shapes contribute to accent observation
      const spPrFill = (sp.match(/<p:spPr\b[\s\S]*?<a:solidFill\b[\s\S]*?<\/a:solidFill>/i) || [])[0];
      const shapeCol = parseXmlSrgb(spPrFill, palette);
      if (shapeCol && chroma(shapeCol) >= 42) addWeight(accentColW, shapeCol, 6);
    }

    // Tables (first row header fill & text)
    const tblRe = /<a:tbl\b[\s\S]*?<\/a:tbl>/gi;
    const tm = tblRe.exec(xml);
    if (tm) {
      const firstRow = (tm[0].match(/<a:tr\b[\s\S]*?<\/a:tr>/i) || [])[0] || '';
      const firstCell = (firstRow.match(/<a:tc\b[\s\S]*?<\/a:tc>/i) || [])[0] || '';
      const tcPr = (firstCell.match(/<a:tcPr\b[\s\S]*?<\/a:tcPr>/i) || [])[0] || '';
      const fill = parseXmlSrgb((tcPr.match(/<a:solidFill\b[\s\S]*?<\/a:solidFill>/i) || [])[0], palette);
      const txtCol = parseXmlSrgb((firstCell.match(/<a:rPr\b[\s\S]*?<a:solidFill\b[\s\S]*?<\/a:solidFill>/i) || [])[0], palette);
      if (fill) addWeight(tableHeaderFillW, fill, 1);
      if (txtCol) addWeight(tableHeaderTextW, txtCol, 1);
    }
  }

  // Pick repeated / chrome images
  const threshold = Math.max(1, Math.ceil(slideFiles.length * 0.6));
  const chromeAssets = [];
  for (const [target, info] of slideMediaHits.entries()) {
    if (!info.isChrome && info.count < threshold) continue;
    const data = zip.read(target);
    if (!data) continue;
    const hash = crypto.createHash('sha1').update(data).digest('hex').slice(0, 8);
    const stem = path.posix.basename(target, info.ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const areaRatio = info.box ? (info.box.w * info.box.h) / (canvas.w * canvas.h) : 0;
    const role = areaRatio >= 0.8 ? 'background' : (info.box && info.box.w < 340 && info.box.h < 160 ? 'logo' : 'chrome');
    chromeAssets.push({
      fileName: `${stem}-${hash}${info.ext}`,
      data,
      role,
      box: info.box,
      source: `${baseName}!${target}`,
    });
  }

  const pickBoxMedian = (boxes) => boxes.length ? {
    x: median(boxes.map((b) => b.x)),
    y: median(boxes.map((b) => b.y)),
    w: median(boxes.map((b) => b.w)),
    h: median(boxes.map((b) => b.h)),
  } : null;

  return {
    file: baseName,
    slideCount: slideFiles.length,
    canvas,
    palette,
    themeFonts,
    observed: {
      titleFont: weightedMode(titleFontW),
      bodyFont: weightedMode(bodyFontW),
      titleColor: weightedMode(titleColW),
      bodyColor: weightedMode(bodyColW),
      accentColor: weightedMode(accentColW),
      titleSize: weightedMode(titleSizeW),
      bodySize: weightedMode(bodySizeW),
      tableHeader: weightedMode(tableHeaderFillW),
      tableHeaderText: weightedMode(tableHeaderTextW),
      titleBox: pickBoxMedian(titleBoxes),
      bodyBox: pickBoxMedian(bodyBoxes),
    },
    chromeAssets,
    warnings,
  };
}

// ------------------------------------------------------------------ Derive tokens & artifacts

function deriveTokens(spec) {
  const pal = spec.palette || {};
  const obs = spec.observed || {};
  const bg = normHex(spec.tokens?.['--bg'] || pal.lt1 || '#ffffff');
  const surface = normHex(spec.tokens?.['--surface'] || pal.lt2 || (relLum(bg) > 0.5 ? '#f3f4f8' : '#1e293b'));
  const rawPrimary = normHex(spec.tokens?.['--primary'] || obs.titleColor || pal.dk2 || pal.accent1 || '#14335c');
  const rawAccent = normHex(spec.tokens?.['--accent'] || obs.accentColor || pal.accent2 || pal.accent1 || '#e8710a');
  const rawAccent2 = normHex(spec.tokens?.['--accent-2'] || pal.accent3 || pal.accent4 || '#0f766e');
  const rawText = normHex(spec.tokens?.['--text'] || obs.bodyColor || pal.dk1 || '#111827');
  const primary = ensureContrast(rawPrimary, bg, 4.5);
  const text = ensureContrast(rawText, bg, 4.5);
  const muted = ensureContrast(normHex(spec.tokens?.['--muted'] || mixHex(text, bg, 0.38)), bg, 4.5);
  const accent = normHex(rawAccent);
  const accent2 = ensureContrast(rawAccent2, bg, 4.5);
  const divider = normHex(spec.tokens?.['--divider'] || mixHex(text, bg, 0.8));
  const primarySoft = normHex(spec.tokens?.['--primary-soft'] || mixHex(primary, bg, 0.88));
  const tblHeader = normHex(spec.tokens?.['--table-header'] || obs.tableHeader || primary);
  const tblHeaderText = ensureContrast(normHex(spec.tokens?.['--table-header-text'] || obs.tableHeaderText || '#ffffff'), tblHeader, 4.5);
  return {
    '--bg': bg,
    '--surface': surface,
    '--primary': primary,
    '--primary-soft': primarySoft,
    '--accent': accent,
    '--accent-2': accent2,
    '--text': text,
    '--muted': muted,
    '--divider': divider,
    '--table-header': tblHeader,
    '--table-header-text': tblHeaderText,
  };
}

function buildThemeCss(spec) {
  const t = spec.tokens;
  const w = spec.canvas?.w || 1280;
  const h = spec.canvas?.h || 720;
  const titleFont = spec.fonts?.title || 'Pretendard';
  const bodyFont = spec.fonts?.body || 'Pretendard';
  const padX = spec.layout_zones?.padX ?? 68;
  const padTop = spec.layout_zones?.padTop ?? 48;
  const padBottom = spec.layout_zones?.padBottom ?? 44;

  const tokenLines = Object.entries(t).map(([k, v]) => `  ${k}: ${v};`).join('\n');
  return `/* Generated by ppt-style-html/scripts/learn-template.mjs — Template: ${spec.id} */
:root {
  --slide-w: ${w}px;
  --slide-h: ${h}px;
${tokenLines}
  --font-title: "${titleFont}", "Malgun Gothic", "Segoe UI", sans-serif;
  --font-body: "${bodyFont}", "Malgun Gothic", "Segoe UI", sans-serif;
  --m-page: 260ms; --m-first: 180ms; --m-stagger: 90ms; --m-reveal: 700ms; --m-ease: cubic-bezier(.2, .7, .2, 1);
}
* { box-sizing: border-box; }
body { margin: 0; padding: 24px 0; background: #e5e7eb; font-family: var(--font-body); font-variant-numeric: tabular-nums; color: var(--text); }
section.slide { position: relative; width: var(--slide-w); height: var(--slide-h); margin: 0 auto 24px; padding: ${padTop}px ${padX}px ${padBottom}px; overflow: hidden; background: var(--bg); color: var(--text); word-break: keep-all; display: flex; flex-direction: column; }
section.slide .notes { display: none; }
h1, h2, h3, p { margin: 0; }
.tpl-topbar { position: absolute; left: 0; right: 0; top: 0; height: 8px; background: var(--primary); }
.tpl-accent-line { position: absolute; left: 0; top: 0; width: 180px; height: 8px; background: var(--accent); }
.tpl-logo { position: absolute; right: ${padX}px; top: 22px; max-height: 36px; max-width: 160px; object-fit: contain; }
.kicker { font-size: 16px; font-weight: 700; letter-spacing: 0.08em; color: var(--accent-2); text-transform: uppercase; }
.title { margin-top: 8px; font-family: var(--font-title); font-size: 36px; line-height: 1.22; font-weight: 800; color: var(--primary); }
.lead { margin-top: 8px; font-size: 19px; line-height: 1.45; color: var(--muted); }
.foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--divider); display: flex; justify-content: space-between; align-items: center; font-size: 16px; color: var(--muted); }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 26px; margin-top: 22px; flex: 1; min-height: 0; }
.panel { background: var(--surface); border: 1px solid var(--divider); border-radius: 12px; padding: 20px 22px; }
.panel-white { background: var(--bg); border: 2px solid var(--divider); border-radius: 12px; padding: 20px 22px; }
.accent-bar { border-left: 5px solid var(--primary); padding-left: 16px; }
.pill { display: inline-block; padding: 4px 12px; border-radius: 999px; background: var(--primary-soft); color: var(--primary); font-size: 16px; font-weight: 700; }
table.clean { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 16px; }
table.clean th { background: var(--table-header); color: var(--table-header-text); text-align: left; padding: 10px 12px; font-weight: 700; }
table.clean td { padding: 10px 12px; border-bottom: 1px solid var(--divider); vertical-align: top; line-height: 1.4; color: var(--text); }
table.clean tr:nth-child(even) td { background: var(--surface); }
.img-annot-stage { position: relative; border: 1px solid var(--divider); border-radius: 12px; background: var(--surface); }
.img-annot-stage img { display: block; width: 100%; height: 100%; border-radius: 11px; }
.img-annot-caption { position: absolute; background: #ffffff; border-radius: 8px; padding: 8px 12px; color: #111827; box-sizing: border-box; font-family: var(--font-body); z-index: 5; }
.img-annot-caption .ct { font-size: 17px; font-weight: 700; line-height: 1.25; color: #111827; }
.img-annot-caption .cd { font-size: 16px; line-height: 1.35; color: #334155; margin-top: 3px; }
body.present { margin: 0; padding: 0; background: #090d16; overflow: hidden; }
body.present section.slide { position: fixed; left: 50%; top: 50%; margin: 0; visibility: hidden; opacity: 0; transform: translate(-50%, -48%) scale(var(--fit, 1)); transition: opacity var(--m-page) ease, transform var(--m-page) ease; }
body.present section.slide.current { visibility: visible; opacity: 1; transform: translate(-50%, -50%) scale(var(--fit, 1)); }
@page { size: ${w}px ${h}px; margin: 0; }
@media print {
  body { padding: 0; background: none; }
  body > :not(section.slide) { display: none !important; }
  section.slide { margin: 0; break-after: page; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  section.slide:last-of-type { break-after: auto; }
}
`;
}

function logoHtml(spec) {
  const logo = (spec.chrome?.assets || []).find((a) => a.role === 'logo');
  if (!logo) return '';
  return `\n  <img class="tpl-logo" data-allow-overlap="true" src="assets/${logo.fileName}" alt="${spec.title} logo">`;
}

function buildPrototypesHtml(spec) {
  const t = spec.tokens;
  const brand = spec.title || spec.id;
  const chrome = `<div class="tpl-topbar" data-allow-overlap="true"></div><div class="tpl-accent-line" data-allow-overlap="true"></div>${logoHtml(spec)}`;

  return `<!-- Prototype 1: Cover -->
<section class="slide" data-rhythm="anchor" data-transition="fade" data-layout="cover">
  ${chrome}
  <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:20px">
    <span class="pill" style="align-self:flex-start">${brand}</span>
    <h1 style="font-family:var(--font-title);font-size:56px;line-height:1.18;font-weight:800;color:${t['--primary']};max-width:920px">회사 표준 양식 기반 핵심 보고서 제목</h1>
    <p style="font-size:22px;line-height:1.5;color:${t['--muted']};max-width:780px">학습된 색상·폰트·여백·헤더·푸터 규칙을 모든 슬라이드에 일관되게 적용합니다.</p>
  </div>
  <div class="foot"><span>${brand} · 작성 부서 / 일자</span><span>01 / 04</span></div>
  <aside class="notes">표지 슬라이드입니다. 발표 제목·부제목·작성 정보를 입력하세요.</aside>
</section>

<!-- Prototype 2: Content Split -->
<section class="slide" data-rhythm="dense" data-transition="fade" data-layout="split-hero">
  ${chrome}
  <p class="kicker">01 · KEY SUMMARY</p>
  <h2 class="title">핵심 메시지를 한 문장의 주장형 제목으로 작성합니다</h2>
  <p class="lead">근거 데이터와 실행 항목을 좌우 비대칭 영역으로 나눠 한눈에 파악할 수 있습니다.</p>
  <div class="grid-2">
    <div class="panel accent-bar" style="display:flex;flex-direction:column;gap:12px">
      <h3 style="font-size:22px;color:${t['--primary']}">핵심 현황 및 원인</h3>
      <p style="font-size:18px;line-height:1.5;color:${t['--text']}">• 주요 지표 변화와 원인 요인을 3줄 이내로 요약합니다.</p>
      <p style="font-size:18px;line-height:1.5;color:${t['--text']}">• 수치는 반드시 단위·기간·출처를 함께 명시합니다.</p>
    </div>
    <div class="panel-white" style="display:flex;flex-direction:column;gap:12px">
      <h3 style="font-size:22px;color:${t['--accent-2']}">향후 조치 및 일정</h3>
      <p style="font-size:18px;line-height:1.5;color:${t['--text']}">• 담당자·목표 완료일·기대 효과를 간결히 적습니다.</p>
      <p style="font-size:18px;line-height:1.5;color:${t['--text']}">• 의사결정이 필요한 요청 사항을 강조합니다.</p>
    </div>
  </div>
  <div class="foot"><span>${brand}</span><span>02 / 04</span></div>
  <aside class="notes">기본 2열 분할 본문 슬라이드입니다.</aside>
</section>

<!-- Prototype 3: Annotated Image + Decomposable SVG Callout -->
<section class="slide" data-rhythm="dense" data-transition="fade" data-layout="annotated-image">
  ${chrome}
  <p class="kicker">02 · ANNOTATED VISUAL</p>
  <h2 class="title">첨부 이미지 위에 SVG 도형·캡션을 올려 핵심을 설명합니다</h2>
  <p class="lead">라이브 에디터의 도형·캡션 탭에서 이미지를 교체하고 박스와 설명을 드래그해 수정할 수 있습니다.</p>
  <div class="img-annot-stage" data-stage-w="740" data-stage-h="410" style="width:740px;height:410px;margin-top:20px" data-annots-json='[{"id":"p_1","type":"box","badge":"1","term":"핵심 강조 구역","desc":"첨부 이미지의 주요 포인트를 표시합니다.","color":"${t['--accent']}","strokeWidth":3,"dashed":false,"x":70,"y":76,"w":240,"h":130,"cx":766,"cy":24,"cw":360}]'>
    <svg data-allow-overlap="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 410" style="position:absolute;inset:0;width:100%;height:100%;background:${t['--surface']};border-radius:11px">
      <rect x="30" y="30" width="680" height="350" rx="10" fill="${t['--bg']}" stroke="${t['--divider']}" stroke-width="2" stroke-dasharray="8 6"/>
      <text x="370" y="300" text-anchor="middle" font-size="22" font-weight="700" fill="${t['--muted']}" font-family="Pretendard, Malgun Gothic, sans-serif">여기에 회사 이미지를 첨부하세요 (도형·캡션 탭)</text>
    </svg>
    <svg class="img-annot-svg" data-allow-overlap="true" data-annot-layer="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 410" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible">
      <rect x="70" y="76" width="240" height="130" rx="8" fill="${t['--accent']}" fill-opacity="0.12" stroke="${t['--accent']}" stroke-width="3"/>
      <circle cx="70" cy="76" r="15" fill="${t['--accent']}" stroke="#ffffff" stroke-width="2"/>
      <text x="70" y="81" text-anchor="middle" font-size="15" font-weight="700" fill="#ffffff" font-family="Pretendard, Malgun Gothic, sans-serif">1</text>
    </svg>
    <div class="img-annot-caption" data-allow-overlap="true" data-annot-id="p_1" style="left:766px;top:24px;width:360px;border:2px solid ${t['--accent']};border-left:5px solid ${t['--accent']}">
      <div class="ct">1. 핵심 강조 구역</div>
      <div class="cd">용어와 간단한 설명을 캡션으로 분리해 가독성을 높입니다.</div>
    </div>
  </div>
  <div class="foot"><span>${brand}</span><span>03 / 04</span></div>
  <aside class="notes">이미지 위 SVG 도형·캡션 주석 표준 골격입니다.</aside>
</section>

<!-- Prototype 4: Table Summary -->
<section class="slide" data-rhythm="dense" data-transition="fade" data-layout="table-summary">
  ${chrome}
  <p class="kicker">03 · DATA TABLE</p>
  <h2 class="title">학습된 표 헤더 색상과 여백으로 정돈된 요약 테이블</h2>
  <p class="lead">항목별 비교·일정·이슈 현황을 회사 표준 표 스타일로 일관되게 표현합니다.</p>
  <table class="clean">
    <thead>
      <tr><th style="width:180px">구분</th><th>주요 내용</th><th style="width:160px">담당</th><th style="width:160px">상태</th></tr>
    </thead>
    <tbody>
      <tr><td><strong>항목 A</strong></td><td>요약 설명을 1~2줄로 간결하게 작성합니다.</td><td>팀 A</td><td>진행 중</td></tr>
      <tr><td><strong>항목 B</strong></td><td>측정 조건·단위·샘플 수를 함께 기록합니다.</td><td>팀 B</td><td>검토 대기</td></tr>
      <tr><td><strong>항목 C</strong></td><td>리스크 및 대응 방안을 명시합니다.</td><td>팀 C</td><td>완료</td></tr>
    </tbody>
  </table>
  <div class="foot"><span>${brand}</span><span>04 / 04</span></div>
  <aside class="notes">회사 표준 표 헤더 스타일이 적용된 요약 슬라이드입니다.</aside>
</section>
`;
}

function buildStyleGuideMd(spec) {
  const t = spec.tokens;
  const assets = (spec.chrome?.assets || []).map((a) => `- \`assets/${a.fileName}\` (role: \`${a.role}\`, source: \`${a.source || '-'}\`)`).join('\n') || '- (없음 — 필요 시 `--logo` 옵션으로 추가)';
  return `# ${spec.title} (\`${spec.id}\`) 양식 가이드

- **출처 유형**: \`${spec.source_type}\`
- **캔버스**: \`${spec.canvas.w} × ${spec.canvas.h}\`
- **폰트**: 제목 \`${spec.fonts?.title || 'Pretendard'}\` / 본문 \`${spec.fonts?.body || 'Pretendard'}\`

## 컬러 토큰 (\`:root\`, hex-only)

| 토큰 | 값 | 용도 |
| --- | --- | --- |
${Object.entries(t).map(([k, v]) => `| \`${k}\` | \`${v}\` | - |`).join('\n')}

## 추출/연결된 에셋
${assets}

## 작성 시 준수 규칙
1. 모든 슬라이드에 \`.tpl-topbar\`, \`.tpl-accent-line\`, 로고(\`.tpl-logo\`, 있는 경우), \`.foot\`를 일관되게 유지합니다.
2. 글자 크기는 본문·캡션 **최소 16px**, 색상은 hex만 사용합니다.
3. 첨부 이미지 주석은 \`.img-annot-stage\` + 분해 가능 inline \`<svg>\`(marker/filter 금지) + \`.img-annot-caption\` 패턴을 사용합니다.
4. **보안 주의**: 이 템플릿에 사내 로고·자료가 포함된 경우 **외부/공개 GitHub에 절대 push하지 마세요.**
`;
}

function writeWorkspace(spec, wsDir) {
  const tplDir = path.join(wsDir, 'templates');
  fs.mkdirSync(tplDir, { recursive: true });
  fs.mkdirSync(path.join(wsDir, 'assets'), { recursive: true });

  spec.tokens = deriveTokens(spec);
  fs.writeFileSync(path.join(tplDir, 'template.json'), JSON.stringify(spec, null, 2), 'utf8');
  fs.writeFileSync(path.join(tplDir, 'theme.css'), buildThemeCss(spec), 'utf8');
  fs.writeFileSync(path.join(tplDir, 'prototypes.html'), buildPrototypesHtml(spec), 'utf8');
  fs.writeFileSync(path.join(tplDir, 'style_guide.md'), buildStyleGuideMd(spec), 'utf8');

  // Update portable decks_index.json
  let index = [];
  if (fs.existsSync(DECKS_INDEX)) {
    try { index = JSON.parse(fs.readFileSync(DECKS_INDEX, 'utf8')); } catch { index = []; }
  }
  const entry = {
    id: spec.id,
    kind: 'deck',
    title: spec.title,
    description: spec.description || '',
    source_type: spec.source_type,
    canvas: spec.canvas,
    tokens: spec.tokens,
    fonts: spec.fonts,
    root: `decks/${spec.id}`,
  };
  index = index.filter((x) => x.id !== spec.id);
  index.push(entry);
  fs.writeFileSync(DECKS_INDEX, JSON.stringify(index, null, 2), 'utf8');
  return entry;
}

// ------------------------------------------------------------------ Subcommands

const { positionals, opts } = parseArgs(args.slice(1));

if (cmd === 'pptx') {
  const id = sanitizeId(positionals[0]);
  const files = positionals.slice(1).map((f) => path.resolve(f));
  if (!files.length) {
    console.error('Usage: node learn-template.mjs pptx <id> <a.pptx> [b.pptx ...] [--title "..."] [--desc "..."] [--primary <file.pptx>]');
    process.exit(2);
  }
  for (const f of files) {
    if (!fs.existsSync(f)) { console.error(`File not found: ${f}`); process.exit(2); }
  }

  const samples = files.map((f) => extractPptxSample(f));
  const primaryName = opts.primary ? path.basename(opts.primary) : samples[0].file;
  const primary = samples.find((s) => s.file === primaryName) || samples[0];

  const conflicts = [];
  const mergeScalar = (label, getter) => {
    const res = majorityVote(samples.map(getter), getter(primary));
    if (res.conflict) conflicts.push({ field: label, chosen: res.value, primary: primary.file });
    return res.value;
  };

  const palette = {};
  for (const k of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']) {
    const v = mergeScalar(`palette.${k}`, (s) => s.palette[k]);
    if (v) palette[k] = v;
  }

  const titleFont = mergeScalar('fonts.title', (s) => s.observed.titleFont || s.themeFonts.major.ea || s.themeFonts.major.latin) || 'Pretendard';
  const bodyFont = mergeScalar('fonts.body', (s) => s.observed.bodyFont || s.themeFonts.minor.ea || s.themeFonts.minor.latin) || 'Pretendard';

  const wsDir = path.join(DECKS_DIR, id);
  const assetsDir = path.join(wsDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const savedAssets = [];
  const seenNames = new Set();
  for (const s of samples) {
    for (const a of s.chromeAssets) {
      if (seenNames.has(a.fileName)) continue;
      seenNames.add(a.fileName);
      fs.writeFileSync(path.join(assetsDir, a.fileName), a.data);
      savedAssets.push({ fileName: a.fileName, role: a.role, box: a.box, source: a.source });
    }
  }

  const spec = {
    schema_version: 2,
    id,
    kind: 'deck',
    source_type: 'pptx',
    sources: samples.map((s) => ({ file: s.file, slides: s.slideCount })),
    title: opts.title || id,
    description: opts.desc || `${samples.length}개 PPTX 샘플에서 학습한 회사 양식`,
    created_at: new Date().toISOString(),
    canvas: primary.canvas,
    palette,
    fonts: { title: titleFont, body: bodyFont },
    observed: {
      titleColor: mergeScalar('observed.titleColor', (s) => s.observed.titleColor),
      bodyColor: mergeScalar('observed.bodyColor', (s) => s.observed.bodyColor),
      accentColor: mergeScalar('observed.accentColor', (s) => s.observed.accentColor),
      titleSize: mergeScalar('observed.titleSize', (s) => s.observed.titleSize),
      bodySize: mergeScalar('observed.bodySize', (s) => s.observed.bodySize),
      tableHeader: mergeScalar('observed.tableHeader', (s) => s.observed.tableHeader),
      tableHeaderText: mergeScalar('observed.tableHeaderText', (s) => s.observed.tableHeaderText),
      titleBox: primary.observed.titleBox,
      bodyBox: primary.observed.bodyBox,
    },
    layout_zones: { padX: 68, padTop: 48, padBottom: 44 },
    chrome: { assets: savedAssets },
    conflicts,
    warnings: samples.flatMap((s) => s.warnings),
  };

  const entry = writeWorkspace(spec, wsDir);
  console.log(JSON.stringify({ ok: true, workspace: wsDir, entry, assets: savedAssets.length, conflicts, warnings: spec.warnings }, null, 2));
  process.exit(0);
}

if (cmd === 'image') {
  const id = sanitizeId(positionals[0]);
  const files = positionals.slice(1).map((f) => path.resolve(f));
  if (!files.length) {
    console.error('Usage: node learn-template.mjs image <id> <img1> [img2 ...] [--title "..."] [--desc "..."] [--logo <logo.png>]');
    process.exit(2);
  }
  for (const f of files) {
    if (!fs.existsSync(f)) { console.error(`Image not found: ${f}`); process.exit(2); }
  }

  const wsDir = path.join(DECKS_DIR, id);
  const refsDir = path.join(wsDir, 'references');
  const assetsDir = path.join(wsDir, 'assets');
  fs.mkdirSync(refsDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const refs = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const ext = path.extname(f).toLowerCase();
    const buf = fs.readFileSync(f);
    const dims = getImageDimensions(buf, ext);
    const name = `ref_${String(i + 1).padStart(2, '0')}${ext}`;
    fs.writeFileSync(path.join(refsDir, name), buf);
    refs.push({ file: `references/${name}`, orig: path.basename(f), ...dims });
  }

  const savedAssets = [];
  if (opts.logo && fs.existsSync(path.resolve(opts.logo))) {
    const lPath = path.resolve(opts.logo);
    const lExt = path.extname(lPath).toLowerCase();
    const lName = `logo${lExt}`;
    fs.copyFileSync(lPath, path.join(assetsDir, lName));
    savedAssets.push({ fileName: lName, role: 'logo', box: null, source: path.basename(lPath) });
  }

  let canvas = normalizeCanvas(refs[0].w, refs[0].h);
  if (opts.canvas && /^\d{3,4}x\d{3,4}$/i.test(opts.canvas)) {
    const [cw, ch] = opts.canvas.toLowerCase().split('x').map(Number);
    canvas = { w: cw, h: ch };
  }

  const brief = {
    id,
    title: opts.title || id,
    canvas,
    references: refs,
    assets: savedAssets,
    instructions: 'AI Vision으로 references/ 이미지를 열어 배경(--bg), 표면(--surface), 주조색(--primary), 강조색(--accent), 보조색(--accent-2), 본문(--text), 표 헤더(--table-header), 폰트(fonts.title/body)를 추출한 뒤 JSON 파일로 저장하고 `node learn-template.mjs finalize ' + id + ' --spec <refined.json>`을 실행하세요.',
  };
  fs.writeFileSync(path.join(wsDir, 'vision_brief.json'), JSON.stringify(brief, null, 2), 'utf8');

  const spec = {
    schema_version: 2,
    id,
    kind: 'deck',
    source_type: 'image',
    sources: refs,
    title: opts.title || id,
    description: opts.desc || `${refs.length}장 이미지 샘플에서 학습한 회사 양식`,
    created_at: new Date().toISOString(),
    canvas,
    palette: { lt1: '#ffffff', lt2: '#f3f4f8', dk1: '#111827', dk2: '#14335c', accent1: '#e8710a', accent2: '#0f766e' },
    fonts: { title: 'Pretendard', body: 'Pretendard' },
    layout_zones: { padX: 68, padTop: 48, padBottom: 44 },
    chrome: { assets: savedAssets },
    needs_vision_refinement: true,
  };

  const entry = writeWorkspace(spec, wsDir);
  console.log(JSON.stringify({ ok: true, workspace: wsDir, vision_brief: path.join(wsDir, 'vision_brief.json'), entry, assets: savedAssets.length }, null, 2));
  process.exit(0);
}

if (cmd === 'finalize') {
  const id = sanitizeId(positionals[0]);
  const wsDir = path.join(DECKS_DIR, id);
  const specPath = path.join(wsDir, 'templates', 'template.json');
  if (!fs.existsSync(specPath)) {
    console.error(`Template "${id}" not found at ${specPath}`);
    process.exit(1);
  }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  if (opts.spec) {
    const patch = JSON.parse(fs.readFileSync(path.resolve(opts.spec), 'utf8'));
    if (patch.title) spec.title = patch.title;
    if (patch.description) spec.description = patch.description;
    if (patch.canvas) spec.canvas = { ...spec.canvas, ...patch.canvas };
    if (patch.palette) spec.palette = { ...(spec.palette || {}), ...patch.palette };
    if (patch.tokens) spec.tokens = { ...(spec.tokens || {}), ...patch.tokens };
    if (patch.fonts) spec.fonts = { ...(spec.fonts || {}), ...patch.fonts };
    if (patch.layout_zones) spec.layout_zones = { ...(spec.layout_zones || {}), ...patch.layout_zones };
    if (patch.chrome) spec.chrome = { ...(spec.chrome || {}), ...patch.chrome };
    spec.needs_vision_refinement = false;
  }
  spec.finalized_at = new Date().toISOString();
  const entry = writeWorkspace(spec, wsDir);
  console.log(JSON.stringify({ ok: true, workspace: wsDir, entry }, null, 2));
  process.exit(0);
}

console.error('Usage: node learn-template.mjs <pptx|image|finalize> <id> ...');
process.exit(2);
