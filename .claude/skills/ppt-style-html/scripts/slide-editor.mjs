#!/usr/bin/env node
// Post-build Live Visual Slide Editor for ppt-style-html:
// - Live 1280x720 preview + thumbnail rail
// - Direct click-to-edit text, typography, colors, drag/arrow nudge, and :root token live tuner
// - Per-element AI revision annotations saved to <projectDir>/live_editor/annotations.json
// - Interactive ?present preview toggle, one-click quality check (check-starter.mjs), and PPTX export (html-ppt)
// - Clean surgical patching of deck.html (never bakes Tailwind/Lucide runtime DOM mutations back into source)
//
// Usage:
//   node slide-editor.mjs <deckHtmlPath> [--port 6160] [--no-browser] [--timeout 7200]
//   node slide-editor.mjs <deckHtmlPath> --shutdown

import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const getOpt = (f, def) => {
  const idx = args.indexOf(f);
  return idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : def;
};
const positionals = args.filter((a, i) => !a.startsWith('--') && !['--port', '--timeout'].includes(args[i - 1]));
const deckInput = positionals[0] ? path.resolve(positionals[0]) : null;

if (!deckInput) {
  console.error('Usage: node slide-editor.mjs <deck.html> [--port 6160] [--no-browser] [--timeout 7200] | --shutdown');
  process.exit(2);
}

const deckPath = fs.existsSync(deckInput) && fs.statSync(deckInput).isDirectory()
  ? path.join(deckInput, 'deck.html')
  : deckInput;
const projectDir = path.dirname(deckPath);
const editorDir = path.join(projectDir, 'live_editor');
const lockPath = path.join(editorDir, 'lock.json');
const annotationsPath = path.join(editorDir, 'annotations.json');
const editsLogPath = path.join(editorDir, 'edits.jsonl');

const readJsonSafe = (p) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
};

const httpRequest = (port, method, urlPath) => new Promise((resolve) => {
  const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, timeout: 2500 }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, body }));
  });
  req.on('error', () => resolve(null));
  req.on('timeout', () => { req.destroy(); resolve(null); });
  req.end();
});

const findFreePort = (startPort) => new Promise((resolve, reject) => {
  const tryPort = (p) => {
    const srv = net.createServer();
    srv.once('error', () => {
      if (p > startPort + 100) reject(new Error('No free port found'));
      else tryPort(p + 1);
    });
    srv.once('listening', () => srv.close(() => resolve(p)));
    srv.listen(p, '127.0.0.1');
  };
  tryPort(startPort);
});

const openBrowser = (url) => {
  if (hasFlag('--no-browser')) return;
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch { /* ignore */ }
};

if (hasFlag('--shutdown')) {
  const lock = readJsonSafe(lockPath);
  if (lock?.port) {
    await httpRequest(lock.port, 'POST', '/api/shutdown');
    if (lock.pid) {
      try { process.kill(lock.pid); } catch { /* ignore */ }
    }
  }
  try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
  console.log('slide-editor: shut down');
  process.exit(0);
}

if (!fs.existsSync(deckPath)) {
  console.error(`slide-editor: deck file not found: ${deckPath}`);
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

const listProjectImages = (projDir) => {
  const imgDir = path.join(projDir, 'images');
  if (!fs.existsSync(imgDir)) return [];
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (IMAGE_EXTS.has(path.extname(ent.name).toLowerCase())) {
        out.push(path.relative(projDir, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(imgDir);
  return out.sort();
};

const saveUploadedImage = (projDir, filename, dataUrl) => {
  const imgDir = path.join(projDir, 'images');
  fs.mkdirSync(imgDir, { recursive: true });
  const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) throw new Error('Invalid image dataUrl');
  const rawBase = path.basename(String(filename || 'upload.png')).replace(/[^a-zA-Z0-9._-가-힣]/g, '_');
  let ext = path.extname(rawBase).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) {
    const mime = m[1].toLowerCase();
    ext = mime.includes('jpeg') ? '.jpg' : mime.includes('webp') ? '.webp' : mime.includes('gif') ? '.gif' : mime.includes('svg') ? '.svg' : '.png';
  }
  const stem = (ext ? rawBase.slice(0, -path.extname(rawBase).length) : rawBase) || 'upload';
  let finalName = `${stem}${ext}`;
  let idx = 2;
  while (fs.existsSync(path.join(imgDir, finalName))) {
    finalName = `${stem}_${idx}${ext}`;
    idx++;
  }
  fs.writeFileSync(path.join(imgDir, finalName), Buffer.from(m[2], 'base64'));
  return `images/${finalName}`;
};

const findHtmlPptScript = () => {
  const candidates = [
    path.resolve(__dirname, '../../html-ppt/scripts/build_pptx.mjs'),
    path.resolve(projectDir, '../../.claude/skills/html-ppt/scripts/build_pptx.mjs'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
};

const runNodeTool = (scriptPath, toolArgs, timeoutMs = 120000) => new Promise((resolve) => {
  execFile(process.execPath, [scriptPath, ...toolArgs], { cwd: projectDir, timeout: timeoutMs }, (err, stdout, stderr) => {
    resolve({
      ok: !err,
      code: err ? (err.code || 1) : 0,
      stdout: String(stdout || ''),
      stderr: String(stderr || ''),
    });
  });
});

// Surgically replace :root tokens and slide <section class="slide"> blocks in raw HTML source.
const applyPatchesToSource = (rawHtml, { tokenUpdates = {}, slideReplacements = {}, finalSlidesHtml = null }) => {
  let out = rawHtml;
  // 1. Update :root CSS variables
  const tokenKeys = Object.keys(tokenUpdates);
  if (tokenKeys.length > 0) {
    out = out.replace(/(:root\s*\{)([\s\S]*?)(\})/, (full, open, body, close) => {
      let nextBody = body;
      for (const [k, v] of Object.entries(tokenUpdates)) {
        const varName = k.startsWith('--') ? k : `--${k}`;
        const esc = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(${esc}\\s*:\\s*)([^;}\\n]+)`);
        if (re.test(nextBody)) {
          nextBody = nextBody.replace(re, `$1${v}`);
        } else {
          nextBody = `${nextBody.trimEnd()} ${varName}: ${v}; `;
        }
      }
      return `${open}${nextBody}${close}`;
    });
  }

  // 2A. Structural replacement (reorder / duplicate / add / delete / overlay edits)
  if (Array.isArray(finalSlidesHtml) && finalSlidesHtml.length > 0) {
    const slideRe = /<section\b[^>]*\bclass="[^"]*\bslide\b[^"]*"[^>]*>[\s\S]*?<\/section>/g;
    let firstStart = -1;
    let lastEnd = -1;
    let m;
    while ((m = slideRe.exec(out)) !== null) {
      if (firstStart === -1) firstStart = m.index;
      lastEnd = m.index + m[0].length;
    }
    if (firstStart !== -1 && lastEnd !== -1) {
      return out.slice(0, firstStart) + finalSlidesHtml.join('\n\n') + out.slice(lastEnd);
    }
  }

  // 2B. Backward-compatible per-index replacement
  const slideIndices = Object.keys(slideReplacements).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
  if (slideIndices.length > 0) {
    const wanted = new Set(slideIndices);
    let idx = 0;
    out = out.replace(/<section\b[^>]*\bclass="[^"]*\bslide\b[^"]*"[^>]*>[\s\S]*?<\/section>/g, (match) => {
      const cur = idx++;
      if (wanted.has(cur)) {
        return slideReplacements[String(cur)];
      }
      return match;
    });
  }
  return out;
};

const renderEditorHtml = () => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ppt-style-html · 라이브 슬라이드 에디터</title>
<style>
  :root {
    --bg: #0b1020; --panel: #12192d; --card: #19223b; --border: #283557;
    --text: #eef2ff; --muted: #94a3b8; --accent: #38bdf8; --accent2: #a78bfa;
    --ok: #22c55e; --warn: #f59e0b; --danger: #f87171;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; overflow: hidden; background: var(--bg); color: var(--text); font-family: "Pretendard", "Segoe UI", "Malgun Gothic", sans-serif; font-size: 13px; }
  .app { display: grid; grid-template-rows: 54px 1fr; height: 100vh; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--border); gap: 12px; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; }
  .pill { padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(56,189,248,0.16); color: var(--accent); }
  .toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .seg { display: inline-flex; background: #0d1324; border: 1px solid var(--border); border-radius: 9px; padding: 2px; }
  .seg button { border: 0; background: transparent; color: var(--muted); padding: 6px 11px; border-radius: 7px; font: inherit; font-weight: 600; cursor: pointer; }
  .seg button.active { background: var(--accent); color: #071225; }
  .btn { border: 1px solid var(--border); background: var(--card); color: var(--text); border-radius: 8px; padding: 7px 12px; font: inherit; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
  .btn:hover { border-color: #496094; }
  .btn-primary { background: linear-gradient(135deg, #38bdf8, #818cf8); color: #071225; border: 0; }
  .btn-ok { background: rgba(34,197,94,0.18); color: #4ade80; border-color: rgba(34,197,94,0.4); }
  .btn-danger { background: rgba(248,113,113,0.14); color: #fca5a5; border-color: rgba(248,113,113,0.35); }
  .btn-sm { padding: 4px 8px; font-size: 12px; }

  .workspace { display: grid; grid-template-columns: 204px 1fr 340px; min-height: 0; height: 100%; }
  .rail { background: var(--panel); border-right: 1px solid var(--border); overflow-y: auto; padding: 12px 10px; display: flex; flex-direction: column; gap: 10px; }
  .thumb { position: relative; border: 2px solid var(--border); border-radius: 10px; padding: 8px; background: #0d1426; cursor: pointer; transition: border-color .14s; }
  .thumb:hover { border-color: #4b6296; }
  .thumb.active { border-color: var(--accent); background: #14203c; }
  .thumb-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; font-size: 11px; color: var(--muted); }
  .thumb-num { font-weight: 800; color: var(--accent); }
  .thumb-badges { display: flex; gap: 4px; }
  .badge-dot { padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 700; }
  .badge-edit { background: rgba(56,189,248,0.2); color: #7dd3fc; }
  .badge-ann { background: rgba(245,158,11,0.22); color: #fcd34d; }
  .thumb-title { font-size: 12px; font-weight: 600; color: var(--text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.35; }
  .thumb-rhythm { margin-top: 4px; font-size: 10px; color: var(--muted); }

  .stage-wrap { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; background: radial-gradient(circle at 50% 35%, #18223d, #090e1c); overflow: hidden; padding: 18px; }
  .stage-box { position: relative; box-shadow: 0 24px 64px rgba(0,0,0,0.55); border-radius: 8px; overflow: hidden; background: #ffffff; }
  iframe#stage-frame { width: 1280px; height: 720px; border: 0; transform-origin: top left; display: block; }
  .stage-nav { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-radius: 999px; background: rgba(15,23,42,0.88); border: 1px solid var(--border); backdrop-filter: blur(8px); }
  .stage-hint { position: absolute; top: 12px; left: 16px; font-size: 11px; color: var(--muted); background: rgba(15,23,42,0.75); padding: 4px 10px; border-radius: 8px; border: 1px solid var(--border); }

  .inspector { background: var(--panel); border-left: 1px solid var(--border); display: flex; flex-direction: column; min-height: 0; }
  .tabs { display: grid; grid-template-columns: repeat(4, 1fr); border-bottom: 1px solid var(--border); }
  .tabs button { border: 0; background: transparent; color: var(--muted); padding: 11px 4px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; border-bottom: 2px solid transparent; }
  .tabs button.active { color: var(--accent); border-bottom-color: var(--accent); background: rgba(56,189,248,0.06); }
  .thumb-tools { display: flex; gap: 3px; margin-top: 6px; }
  .thumb-tools button { flex: 1; padding: 2px 4px; font-size: 10px; border-radius: 5px; border: 1px solid var(--border); background: #131c33; color: var(--muted); cursor: pointer; }
  .thumb-tools button:hover { border-color: var(--accent); color: var(--text); }
  .thumb-tools button.del:hover { border-color: var(--danger); color: var(--danger); }
  .rail-add { width: 100%; justify-content: center; margin-top: 4px; }
  .annot-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .annot-list-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border); background: #0d1426; cursor: pointer; }
  .annot-list-item.active { border-color: var(--accent); background: rgba(56,189,248,0.12); }
  .color-presets { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .color-dot { width: 22px; height: 22px; border-radius: 999px; border: 2px solid rgba(255,255,255,0.28); cursor: pointer; padding: 0; }
  .upload-lbl { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--accent); background: rgba(56,189,248,0.12); color: #7dd3fc; font-size: 12px; font-weight: 700; cursor: pointer; }
  .upload-lbl input { display: none; }
  .tab-body { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 14px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .card h3 { margin: 0; font-size: 12px; color: var(--accent); text-transform: uppercase; letter-spacing: 0.05em; display: flex; justify-content: space-between; align-items: center; }
  .field { display: flex; flex-direction: column; gap: 4px; }
  .field label { font-size: 11px; color: var(--muted); font-weight: 600; }
  .row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .row-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
  input[type=text], input[type=number], textarea, select { width: 100%; background: #0d1426; color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 7px 9px; font: inherit; font-size: 12px; }
  textarea { min-height: 76px; resize: vertical; }
  input[type=color] { width: 100%; height: 32px; border: 1px solid var(--border); background: #0d1426; border-radius: 8px; padding: 2px; cursor: pointer; }
  .ann-item { background: #0e162a; border: 1px solid var(--border); border-left: 3px solid var(--warn); border-radius: 8px; padding: 9px 10px; display: flex; flex-direction: column; gap: 5px; }
  .ann-meta { font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; }
  .ann-text { font-size: 12px; color: var(--text); white-space: pre-wrap; }

  .pending-bar { padding: 10px 14px; border-top: 1px solid var(--border); background: #0e1528; display: flex; flex-direction: column; gap: 8px; }
  .pending-info { font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; }
  .pending-info strong { color: var(--accent); }

  .modal-bg { position: fixed; inset: 0; background: rgba(5,9,20,0.75); display: none; align-items: center; justify-content: center; z-index: 60; }
  .modal-bg.open { display: flex; }
  .modal { width: min(760px, 92vw); max-height: 82vh; background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
  .modal pre { margin: 0; background: #0a1020; border: 1px solid var(--border); border-radius: 10px; padding: 12px; overflow: auto; max-height: 55vh; font-family: Consolas, monospace; font-size: 12px; color: #dbeafe; white-space: pre-wrap; }
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="brand">
      <span class="pill">LIVE SLIDE EDITOR</span>
      <span id="deck-name">deck.html</span>
    </div>
    <div class="toolbar">
      <div class="seg">
        <button id="mode-edit" class="active">편집 · 주석</button>
        <button id="mode-present">인터랙션 체험</button>
      </div>
      <button class="btn" id="btn-undo" title="Ctrl+Z">되돌리기</button>
      <button class="btn" id="btn-check">품질 검사</button>
      <button class="btn" id="btn-pptx">PPTX 내보내기</button>
      <button class="btn btn-primary" id="btn-save">변경사항 저장</button>
      <button class="btn btn-danger" id="btn-exit">종료</button>
    </div>
  </header>

  <div class="workspace">
    <aside class="rail" id="rail"></aside>

    <main class="stage-wrap" id="stage-wrap">
      <div class="stage-hint" id="stage-hint">요소를 클릭해 직접 수정하거나 AI 수정 주석을 남기세요 · 방향키 1px / Shift+방향키 10px 이동</div>
      <div class="stage-box" id="stage-box">
        <iframe id="stage-frame"></iframe>
      </div>
      <div class="stage-nav">
        <button class="btn btn-sm" id="nav-prev">◀ 이전</button>
        <span id="nav-label" style="font-weight:700;min-width:66px;text-align:center">01 / 01</span>
        <button class="btn btn-sm" id="nav-next">다음 ▶</button>
      </div>
    </main>

    <aside class="inspector">
      <div class="tabs">
        <button class="active" data-tab="element">요소 편집</button>
        <button data-tab="callout">도형·캡션</button>
        <button data-tab="tokens">테마 토큰</button>
        <button data-tab="annotations">AI 주석 (<span id="ann-count">0</span>)</button>
      </div>
      <div class="tab-body" id="tab-body"></div>
      <div class="pending-bar">
        <div class="pending-info">
          <span>대기 중 수정: <strong id="pending-edits">0</strong>건</span>
          <span id="save-msg">저장됨</span>
        </div>
        <button class="btn btn-primary" id="btn-save-bottom" style="width:100%;justify-content:center">deck.html & AI 주석 반영 저장</button>
      </div>
    </aside>
  </div>
</div>

<div class="modal-bg" id="modal-bg">
  <div class="modal">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <strong id="modal-title" style="font-size:15px">결과</strong>
      <button class="btn btn-sm" id="modal-close">닫기</button>
    </div>
    <pre id="modal-pre"></pre>
  </div>
</div>

<script>
let rawSource = '';
let slidesMeta = [];
let slideW = 1280;
let slideH = 720;
let currentSlide = 0;
let mode = 'edit'; // 'edit' | 'present'
let activeTab = 'element';
let selectedPath = null; // array of child indices from section.slide
let selectedInfo = null;
let directEdits = []; // stack of { slideIndex, path, prop, oldVal, newVal }
let slidePropEdits = {}; // { slideIndex: { notes?, transition? } }
let tokenUpdates = {}; // { '--primary': '#14335c' }
let initialTokens = {};
let annotations = [];
let projectImages = [];
let cleanSlidesHtml = [];
let structuralDirty = false;
let selectedAnnotId = null;
let stageScale = 1;
const ANNOT_COLORS = ['#e8710a', '#0f3d6e', '#dc2626', '#0f766e', '#7c3aed'];

const frame = document.getElementById('stage-frame');
const stageBox = document.getElementById('stage-box');
const stageWrap = document.getElementById('stage-wrap');

function detectCanvasSize(html) {
  const wM = html.match(/--slide-w\\s*:\\s*(\\d+)px/) || html.match(/section\\.slide\\s*\\{[^}]*width\\s*:\\s*(\\d+)px/);
  const hM = html.match(/--slide-h\\s*:\\s*(\\d+)px/) || html.match(/section\\.slide\\s*\\{[^}]*height\\s*:\\s*(\\d+)px/);
  slideW = wM ? Number(wM[1]) : 1280;
  slideH = hM ? Number(hM[1]) : 720;
  frame.style.width = slideW + 'px';
  frame.style.height = slideH + 'px';
}

function fitStage() {
  const pad = 74;
  const aw = Math.max(320, stageWrap.clientWidth - 40);
  const ah = Math.max(180, stageWrap.clientHeight - pad * 1.4);
  const scale = Math.min(aw / slideW, ah / slideH, 1);
  stageScale = scale;
  stageBox.style.width = Math.round(slideW * scale) + 'px';
  stageBox.style.height = Math.round(slideH * scale) + 'px';
  frame.style.transform = 'scale(' + scale + ')';
}
window.addEventListener('resize', fitStage);

function parseRawTokens(html) {
  const m = html.match(/:root\\s*\\{([\\s\\S]*?)\\}/);
  const res = {};
  if (!m) return res;
  const re = /(--[a-zA-Z0-9_-]+)\\s*:\\s*([^;}\\r\\n]+)/g;
  let mm;
  while ((mm = re.exec(m[1])) !== null) {
    res[mm[1].trim()] = mm[2].trim();
  }
  return res;
}

function parseCleanSlidesHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('section.slide')].map((s) => s.outerHTML);
}

function syncMetaFromCleanSlides() {
  slidesMeta = cleanSlidesHtml.map((sHtml, idx) => {
    const doc = new DOMParser().parseFromString(sHtml, 'text/html');
    const s = doc.querySelector('section.slide');
    const h = s && s.querySelector('h1, h2, h3');
    const n = s && s.querySelector('aside.notes');
    return {
      index: idx,
      rhythm: (s && s.getAttribute('data-rhythm')) || 'dense',
      transition: (s && s.getAttribute('data-transition')) || 'fade',
      notes: n ? n.textContent.trim() : '',
      title: h ? h.textContent.trim().replace(/\\s+/g, ' ') : ('Slide ' + (idx + 1))
    };
  });
}

function escHtml(v) {
  return String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildAnnotStageMarkup(stageEl, annots) {
  const w = Math.max(120, Math.round(stageEl.clientWidth || parseFloat(stageEl.dataset.stageW) || 760));
  const h = Math.max(80, Math.round(stageEl.clientHeight || parseFloat(stageEl.dataset.stageH) || 440));
  stageEl.dataset.stageW = String(w);
  stageEl.dataset.stageH = String(h);
  stageEl.setAttribute('data-annots-json', JSON.stringify(annots));
  stageEl.style.position = 'relative';

  const svgParts = [];
  for (const a of annots) {
    const col = /^#[0-9a-fA-F]{6}$/.test(a.color || '') ? a.color : '#e8710a';
    const sw = Number(a.strokeWidth || 3);
    const dash = a.dashed ? ' stroke-dasharray="8 6"' : '';
    const cx = Number(a.cx || 200);
    const cy = Number(a.cy || 60);
    const cw = Number(a.cw || 210);
    const badge = String(a.badge || '').trim();
    if (a.type === 'box') {
      const x = Number(a.x || 40), y = Number(a.y || 40), bw = Number(a.w || 180), bh = Number(a.h || 90);
      svgParts.push('<rect data-annot-handle="' + escHtml(a.id) + '" x="' + x + '" y="' + y + '" width="' + bw + '" height="' + bh + '" rx="8" fill="' + col + '" fill-opacity="0.10" stroke="' + col + '" stroke-width="' + sw + '"' + dash + '/>');
      if (a.term || a.desc) {
        svgParts.push('<line x1="' + Math.round(x + bw) + '" y1="' + Math.round(y + bh / 2) + '" x2="' + Math.round(cx) + '" y2="' + Math.round(cy + 26) + '" stroke="' + col + '" stroke-width="2" stroke-dasharray="5 4"/>');
      }
      if (badge) {
        svgParts.push('<circle cx="' + x + '" cy="' + y + '" r="15" fill="' + col + '" stroke="#ffffff" stroke-width="2"/><text x="' + x + '" y="' + (y + 5) + '" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff" font-family="Pretendard, Malgun Gothic, sans-serif">' + escHtml(badge) + '</text>');
      }
    } else if (a.type === 'circle') {
      const x = Number(a.x || 40), y = Number(a.y || 40), bw = Number(a.w || 140), bh = Number(a.h || 100);
      const ex = Math.round(x + bw / 2), ey = Math.round(y + bh / 2);
      svgParts.push('<ellipse data-annot-handle="' + escHtml(a.id) + '" cx="' + ex + '" cy="' + ey + '" rx="' + Math.round(bw / 2) + '" ry="' + Math.round(bh / 2) + '" fill="' + col + '" fill-opacity="0.10" stroke="' + col + '" stroke-width="' + sw + '"' + dash + '/>');
      if (a.term || a.desc) {
        svgParts.push('<line x1="' + Math.round(x + bw) + '" y1="' + ey + '" x2="' + Math.round(cx) + '" y2="' + Math.round(cy + 26) + '" stroke="' + col + '" stroke-width="2" stroke-dasharray="5 4"/>');
      }
      if (badge) {
        svgParts.push('<circle cx="' + Math.round(x + 12) + '" cy="' + Math.round(y + 12) + '" r="15" fill="' + col + '" stroke="#ffffff" stroke-width="2"/><text x="' + Math.round(x + 12) + '" y="' + Math.round(y + 17) + '" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff" font-family="Pretendard, Malgun Gothic, sans-serif">' + escHtml(badge) + '</text>');
      }
    } else if (a.type === 'arrow') {
      const x1 = Number(a.x1 || 60), y1 = Number(a.y1 || 80), x2 = Number(a.x2 || 220), y2 = Number(a.y2 || 140);
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = 14 + sw;
      const p1x = Math.round(x2 - head * Math.cos(ang - 0.45)), p1y = Math.round(y2 - head * Math.sin(ang - 0.45));
      const p2x = Math.round(x2 - head * Math.cos(ang + 0.45)), p2y = Math.round(y2 - head * Math.sin(ang + 0.45));
      svgParts.push('<line data-annot-handle="' + escHtml(a.id) + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + Math.round(x2 - Math.cos(ang) * 8) + '" y2="' + Math.round(y2 - Math.sin(ang) * 8) + '" stroke="' + col + '" stroke-width="' + sw + '"' + dash + '/>');
      svgParts.push('<polygon data-annot-handle="' + escHtml(a.id) + '" points="' + x2 + ',' + y2 + ' ' + p1x + ',' + p1y + ' ' + p2x + ',' + p2y + '" fill="' + col + '"/>');
      if (badge) {
        svgParts.push('<circle cx="' + x1 + '" cy="' + y1 + '" r="15" fill="' + col + '" stroke="#ffffff" stroke-width="2"/><text x="' + x1 + '" y="' + (y1 + 5) + '" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff" font-family="Pretendard, Malgun Gothic, sans-serif">' + escHtml(badge) + '</text>');
      }
    } else if (a.type === 'badge') {
      const x = Number(a.x || 90), y = Number(a.y || 90);
      svgParts.push('<circle data-annot-handle="' + escHtml(a.id) + '" cx="' + x + '" cy="' + y + '" r="18" fill="' + col + '" stroke="#ffffff" stroke-width="2.5"/>');
      svgParts.push('<text data-annot-handle="' + escHtml(a.id) + '" x="' + x + '" y="' + (y + 6) + '" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff" font-family="Pretendard, Malgun Gothic, sans-serif">' + escHtml(badge || '1') + '</text>');
      if (a.term || a.desc) {
        svgParts.push('<line x1="' + (x + 18) + '" y1="' + y + '" x2="' + Math.round(cx) + '" y2="' + Math.round(cy + 26) + '" stroke="' + col + '" stroke-width="2" stroke-dasharray="5 4"/>');
      }
    }
  }

  let oldSvg = stageEl.querySelector(':scope > svg.img-annot-svg');
  if (oldSvg) oldSvg.remove();
  stageEl.querySelectorAll(':scope > .img-annot-caption').forEach((el) => el.remove());

  const doc = stageEl.ownerDocument;
  const svgWrap = doc.createElement('div');
  svgWrap.innerHTML = '<svg class="img-annot-svg" data-allow-overlap="true" data-annot-layer="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible">' + svgParts.join('') + '</svg>';
  const svgNode = svgWrap.firstChild;
  stageEl.appendChild(svgNode);

  for (const a of annots) {
    if (!a.term && !a.desc && a.type !== 'caption') continue;
    const col = /^#[0-9a-fA-F]{6}$/.test(a.color || '') ? a.color : '#e8710a';
    const cap = doc.createElement('div');
    cap.className = 'img-annot-caption';
    cap.setAttribute('data-allow-overlap', 'true');
    cap.setAttribute('data-annot-id', a.id);
    cap.style.cssText = 'position:absolute;left:' + Math.round(Number(a.cx || 260)) + 'px;top:' + Math.round(Number(a.cy || 40)) + 'px;width:' + Math.round(Number(a.cw || 220)) + 'px;background:#ffffff;border:2px solid ' + col + ';border-left:5px solid ' + col + ';border-radius:8px;padding:8px 12px;color:#111827;box-sizing:border-box;font-family:Pretendard,Malgun Gothic,sans-serif;cursor:move;z-index:5;';
    cap.innerHTML = (a.term ? '<div style="font-size:17px;font-weight:700;line-height:1.3;color:#111827">' + (a.badge ? escHtml(a.badge) + '. ' : '') + escHtml(a.term) + '</div>' : '')
      + (a.desc ? '<div style="font-size:16px;line-height:1.4;color:#334155;margin-top:3px">' + escHtml(a.desc) + '</div>' : '');
    stageEl.appendChild(cap);
  }
}

function getOrCreateCleanSlideDoc(idx) {
  const html = cleanSlidesHtml[idx];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { doc, slide: doc.querySelector('section.slide') };
}

function commitCleanSlide(idx, slideEl) {
  cleanSlidesHtml[idx] = slideEl.outerHTML;
  structuralDirty = true;
  syncMetaFromCleanSlides();
  updatePendingUI();
}

function getSlideAnnots(idx) {
  const { slide } = getOrCreateCleanSlideDoc(idx);
  const st = slide && slide.querySelector('.img-annot-stage');
  if (!st) return [];
  try { return JSON.parse(st.getAttribute('data-annots-json') || '[]'); } catch { return []; }
}

function saveSlideAnnots(idx, annots) {
  const liveSlide = getFrameSlides()[idx];
  let liveStage = liveSlide && liveSlide.querySelector('.img-annot-stage');
  const { doc, slide } = getOrCreateCleanSlideDoc(idx);
  let cleanStage = slide.querySelector('.img-annot-stage');
  if (!cleanStage) {
    const img = slide.querySelector('img');
    cleanStage = doc.createElement('div');
    cleanStage.className = 'img-annot-stage';
    cleanStage.style.cssText = 'position:relative;width:100%;height:480px;margin-top:16px;';
    if (img) {
      img.parentNode.insertBefore(cleanStage, img);
      cleanStage.appendChild(img);
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = img.style.objectFit || 'contain';
      img.style.display = 'block';
    } else {
      slide.appendChild(cleanStage);
    }
  }
  if (liveStage) {
    cleanStage.dataset.stageW = String(Math.round(liveStage.clientWidth || 760));
    cleanStage.dataset.stageH = String(Math.round(liveStage.clientHeight || 480));
  }
  buildAnnotStageMarkup(cleanStage, annots);
  commitCleanSlide(idx, slide);

  // Reflect live in iframe without full reload
  if (liveSlide) {
    if (!liveStage) {
      const liveImg = liveSlide.querySelector('img');
      liveStage = liveSlide.ownerDocument.createElement('div');
      liveStage.className = 'img-annot-stage';
      liveStage.style.cssText = cleanStage.style.cssText;
      if (liveImg) {
        liveImg.parentNode.insertBefore(liveStage, liveImg);
        liveStage.appendChild(liveImg);
        liveImg.style.width = '100%';
        liveImg.style.height = '100%';
        liveImg.style.objectFit = liveImg.style.objectFit || 'contain';
        liveImg.style.display = 'block';
      } else {
        liveSlide.appendChild(liveStage);
      }
    }
    buildAnnotStageMarkup(liveStage, annots);
  }
}

async function uploadImageFile(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const resp = await fetch('/api/upload-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: file.name, dataUrl })
  });
  if (!resp.ok) throw new Error(await resp.text());
  const data = await resp.json();
  if (data.path && !projectImages.includes(data.path)) projectImages.push(data.path);
  return data.path;
}

function addImageStageToCurrentSlide(imgPath) {
  const { doc, slide } = getOrCreateCleanSlideDoc(currentSlide);
  const existing = slide.querySelector('.img-annot-stage');
  if (existing) {
    let img = existing.querySelector('img');
    if (!img) {
      img = doc.createElement('img');
      existing.insertBefore(img, existing.firstChild);
    }
    img.setAttribute('src', imgPath);
    img.setAttribute('alt', '첨부 이미지');
    img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;border-radius:10px;';
  } else {
    const st = doc.createElement('div');
    st.className = 'img-annot-stage';
    st.style.cssText = 'position:relative;width:100%;height:480px;margin-top:16px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;';
    const img = doc.createElement('img');
    img.setAttribute('src', imgPath);
    img.setAttribute('alt', '첨부 이미지');
    img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;border-radius:10px;';
    st.appendChild(img);
    st.setAttribute('data-annots-json', '[]');
    const notes = slide.querySelector('aside.notes');
    if (notes) slide.insertBefore(st, notes);
    else slide.appendChild(st);
  }
  commitCleanSlide(currentSlide, slide);
  loadStage();
}

function addBlankSlide() {
  const tpl = '<section class="slide" data-rhythm="dense" data-transition="fade">'
    + '<p style="margin:0;font-size:16px;font-weight:700;color:var(--accent);letter-spacing:0.08em">NEW SLIDE</p>'
    + '<h2 style="margin:8px 0 0;font-size:40px;font-weight:800;color:var(--primary)">새 슬라이드 핵심 메시지</h2>'
    + '<p style="margin:10px 0 0;font-size:20px;color:var(--muted)">우측 "도형·캡션" 탭에서 이미지를 첨부하고 SVG 도형·캡션을 추가하세요.</p>'
    + '<aside class="notes">발표자 노트를 입력하세요.</aside></section>';
  cleanSlidesHtml.splice(currentSlide + 1, 0, tpl);
  structuralDirty = true;
  syncMetaFromCleanSlides();
  currentSlide = Math.min(currentSlide + 1, cleanSlidesHtml.length - 1);
  updatePendingUI();
  loadStage();
}

function moveSlideAt(idx, delta) {
  const next = idx + delta;
  if (next < 0 || next >= cleanSlidesHtml.length) return;
  const [item] = cleanSlidesHtml.splice(idx, 1);
  cleanSlidesHtml.splice(next, 0, item);
  structuralDirty = true;
  syncMetaFromCleanSlides();
  currentSlide = next;
  updatePendingUI();
  loadStage();
}

function duplicateSlideAt(idx) {
  cleanSlidesHtml.splice(idx + 1, 0, cleanSlidesHtml[idx]);
  structuralDirty = true;
  syncMetaFromCleanSlides();
  currentSlide = idx + 1;
  updatePendingUI();
  loadStage();
}

function deleteSlideAt(idx) {
  if (cleanSlidesHtml.length <= 1) { alert('최소 1장의 슬라이드는 남아 있어야 합니다.'); return; }
  cleanSlidesHtml.splice(idx, 1);
  structuralDirty = true;
  syncMetaFromCleanSlides();
  currentSlide = Math.max(0, Math.min(currentSlide, cleanSlidesHtml.length - 1));
  updatePendingUI();
  loadStage();
}

function parseSlidesMeta(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('section.slide')].map((s, idx) => {
    const h = s.querySelector('h1, h2, h3');
    const n = s.querySelector('aside.notes');
    return {
      index: idx,
      rhythm: s.getAttribute('data-rhythm') || 'dense',
      transition: s.getAttribute('data-transition') || 'fade',
      notes: n ? n.textContent.trim() : '',
      title: h ? h.textContent.trim().replace(/\\s+/g, ' ') : ('Slide ' + (idx + 1))
    };
  });
}

function pathOfElement(el, root) {
  const p = [];
  let cur = el;
  while (cur && cur !== root) {
    const parent = cur.parentElement;
    if (!parent) return null;
    const idx = [...parent.children].indexOf(cur);
    p.unshift(idx);
    cur = parent;
  }
  return cur === root ? p : null;
}

function resolvePath(root, p) {
  let cur = root;
  for (const idx of p) {
    if (!cur || !cur.children || !cur.children[idx]) return null;
    cur = cur.children[idx];
  }
  return cur;
}

function rgbToHex(rgb) {
  const m = String(rgb || '').match(/\\d+/g);
  if (!m || m.length < 3) return '#000000';
  return '#' + m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
}

function getFrameSlides() {
  const doc = frame.contentDocument;
  return doc ? [...doc.querySelectorAll('section.slide')] : [];
}

function highlightSelection() {
  const doc = frame.contentDocument;
  if (!doc) return;
  doc.querySelectorAll('.__ed_sel').forEach((el) => el.classList.remove('__ed_sel'));
  if (!selectedPath) return;
  const slide = getFrameSlides()[currentSlide];
  const el = slide && resolvePath(slide, selectedPath);
  if (el) el.classList.add('__ed_sel');
}

function showSlideInFrame(idx) {
  currentSlide = Math.max(0, Math.min(slidesMeta.length - 1, idx));
  document.getElementById('nav-label').textContent = String(currentSlide + 1).padStart(2, '0') + ' / ' + String(slidesMeta.length).padStart(2, '0');
  renderRail();
  const doc = frame.contentDocument;
  if (!doc) return;
  if (mode === 'present') {
    frame.contentWindow.location.hash = '#' + (currentSlide + 1);
    return;
  }
  const slides = getFrameSlides();
  slides.forEach((s, i) => {
    s.style.display = i === currentSlide ? '' : 'none';
    s.style.margin = '0';
  });
  selectedPath = null;
  selectedInfo = null;
  highlightSelection();
  renderInspector();
}

function applyDirectEditToElement(el, prop, val) {
  if (!el) return;
  if (prop === 'text') el.textContent = val;
  else if (prop === 'fontSize') el.style.fontSize = val ? (val + 'px') : '';
  else if (prop === 'color') el.style.color = val;
  else if (prop === 'backgroundColor') el.style.backgroundColor = val;
  else if (prop === 'fontWeight') el.style.fontWeight = val;
  else if (prop === 'textAlign') el.style.textAlign = val;
  else if (prop === 'offset') {
    const [dx, dy] = val;
    el.dataset.edDx = String(dx);
    el.dataset.edDy = String(dy);
    el.style.transform = (dx || dy) ? \`translate(\${dx}px, \${dy}px)\` : '';
  }
}

function stageEdit(prop, newVal) {
  if (!selectedPath) return;
  const slide = getFrameSlides()[currentSlide];
  const el = slide && resolvePath(slide, selectedPath);
  if (!el) return;
  const cs = frame.contentWindow.getComputedStyle(el);
  let oldVal;
  if (prop === 'text') oldVal = el.textContent;
  else if (prop === 'fontSize') oldVal = String(Math.round(parseFloat(cs.fontSize)));
  else if (prop === 'color') oldVal = rgbToHex(cs.color);
  else if (prop === 'backgroundColor') oldVal = rgbToHex(cs.backgroundColor);
  else if (prop === 'fontWeight') oldVal = cs.fontWeight;
  else if (prop === 'textAlign') oldVal = cs.textAlign;
  else if (prop === 'offset') oldVal = [Number(el.dataset.edDx || 0), Number(el.dataset.edDy || 0)];

  const last = directEdits[directEdits.length - 1];
  if (last && last.slideIndex === currentSlide && JSON.stringify(last.path) === JSON.stringify(selectedPath) && last.prop === prop) {
    last.newVal = newVal;
  } else {
    directEdits.push({ slideIndex: currentSlide, path: [...selectedPath], prop, oldVal, newVal });
  }
  applyDirectEditToElement(el, prop, newVal);
  updatePendingUI();
}

function undoLastEdit() {
  const item = directEdits.pop();
  if (!item) return;
  if (item.slideIndex !== currentSlide) showSlideInFrame(item.slideIndex);
  const slide = getFrameSlides()[item.slideIndex];
  const el = slide && resolvePath(slide, item.path);
  applyDirectEditToElement(el, item.prop, item.oldVal);
  updatePendingUI();
  renderInspector();
}

function injectEditorRuntime() {
  const doc = frame.contentDocument;
  if (!doc) return;
  // Re-apply pending token updates visually
  for (const [k, v] of Object.entries(tokenUpdates)) {
    doc.documentElement.style.setProperty(k, v);
  }
  if (mode === 'present') {
    frame.contentWindow.location.hash = '#' + (currentSlide + 1);
    return;
  }
  const style = doc.createElement('style');
  style.textContent = \`
    body { margin: 0 !important; padding: 0 !important; background: #fff !important; overflow: hidden !important; }
    section.slide { margin: 0 !important; }
    .__ed_hover { outline: 2px dashed #38bdf8 !important; outline-offset: 2px; cursor: pointer !important; }
    .__ed_sel { outline: 2.5px solid #2563eb !important; outline-offset: 2px; box-shadow: 0 0 0 4px rgba(37,99,235,0.18) !important; }
  \`;
  doc.head.appendChild(style);

  // Re-apply any staged edits in memory
  for (const ed of directEdits) {
    const s = getFrameSlides()[ed.slideIndex];
    const el = s && resolvePath(s, ed.path);
    applyDirectEditToElement(el, ed.prop, ed.newVal);
  }

  let hovered = null;
  doc.addEventListener('mousemove', (e) => {
    const slide = getFrameSlides()[currentSlide];
    if (!slide || !slide.contains(e.target) || e.target === slide) return;
    if (hovered && hovered !== e.target) hovered.classList.remove('__ed_hover');
    hovered = e.target;
    hovered.classList.add('__ed_hover');
  });
  // Allow direct dragging of annotation caption boxes and SVG handles on the stage
  let dragState = null;
  doc.addEventListener('mousedown', (e) => {
    if (mode !== 'edit') return;
    const cap = e.target.closest && e.target.closest('.img-annot-caption');
    const handle = e.target.getAttribute && e.target.getAttribute('data-annot-handle');
    if (cap) {
      const id = cap.getAttribute('data-annot-id');
      const annots = getSlideAnnots(currentSlide);
      const item = annots.find((x) => x.id === id);
      if (!item) return;
      e.preventDefault();
      e.stopPropagation();
      selectedAnnotId = id;
      dragState = { kind: 'caption', id, startX: e.clientX, startY: e.clientY, origCx: Number(item.cx || 0), origCy: Number(item.cy || 0), annots };
      activeTab = 'callout';
      document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'callout'));
      renderInspector();
    } else if (handle) {
      const annots = getSlideAnnots(currentSlide);
      const item = annots.find((x) => x.id === handle);
      if (!item) return;
      e.preventDefault();
      e.stopPropagation();
      selectedAnnotId = handle;
      dragState = { kind: 'shape', id: handle, startX: e.clientX, startY: e.clientY, origX: Number(item.x || 0), origY: Number(item.y || 0), origX1: Number(item.x1 || 0), origY1: Number(item.y1 || 0), origX2: Number(item.x2 || 0), origY2: Number(item.y2 || 0), annots };
      activeTab = 'callout';
      document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'callout'));
      renderInspector();
    }
  }, true);
  doc.addEventListener('mousemove', (e) => {
    if (!dragState) return;
    const dx = Math.round((e.clientX - dragState.startX) / (stageScale || 1));
    const dy = Math.round((e.clientY - dragState.startY) / (stageScale || 1));
    const item = dragState.annots.find((x) => x.id === dragState.id);
    if (!item) return;
    if (dragState.kind === 'caption') {
      item.cx = dragState.origCx + dx;
      item.cy = dragState.origCy + dy;
    } else if (item.type === 'arrow') {
      item.x1 = dragState.origX1 + dx;
      item.y1 = dragState.origY1 + dy;
      item.x2 = dragState.origX2 + dx;
      item.y2 = dragState.origY2 + dy;
    } else {
      item.x = dragState.origX + dx;
      item.y = dragState.origY + dy;
    }
    const liveStage = getFrameSlides()[currentSlide] && getFrameSlides()[currentSlide].querySelector('.img-annot-stage');
    if (liveStage) buildAnnotStageMarkup(liveStage, dragState.annots);
  });
  doc.addEventListener('mouseup', () => {
    if (!dragState) return;
    const doneAnnots = dragState.annots;
    dragState = null;
    saveSlideAnnots(currentSlide, doneAnnots);
    renderInspector();
  });

  doc.addEventListener('click', (e) => {
    const slide = getFrameSlides()[currentSlide];
    if (!slide || !slide.contains(e.target)) return;
    if (e.target.closest && e.target.closest('.img-annot-caption')) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.target === slide ? slide : e.target;
    selectedPath = target === slide ? [] : pathOfElement(target, slide);
    const cs = frame.contentWindow.getComputedStyle(target);
    const hasChildEl = target.children.length > 0;
    selectedInfo = {
      tag: target.tagName.toLowerCase(),
      cls: typeof target.className === 'string' ? target.className.replace(/__ed_\\w+/g, '').trim() : '',
      isLeafText: !hasChildEl && target.textContent.trim().length > 0,
      text: target.textContent,
      fontSize: Math.round(parseFloat(cs.fontSize) || 24),
      color: rgbToHex(cs.color),
      bg: rgbToHex(cs.backgroundColor),
      fontWeight: cs.fontWeight,
      textAlign: cs.textAlign,
      dx: Number(target.dataset.edDx || 0),
      dy: Number(target.dataset.edDy || 0)
    };
    highlightSelection();
    renderInspector();
  }, true);

  showSlideInFrame(currentSlide);
}

function loadStage() {
  const qs = mode === 'present' ? '?present&t=' + Date.now() + '#' + (currentSlide + 1) : '?t=' + Date.now();
  frame.onload = () => {
    if (mode === 'edit' && structuralDirty && frame.contentDocument) {
      const existing = [...frame.contentDocument.querySelectorAll('section.slide')];
      if (existing.length > 0) {
        const anchor = existing[0].parentNode;
        const marker = frame.contentDocument.createComment('ed-slides');
        anchor.insertBefore(marker, existing[0]);
        existing.forEach((s) => s.remove());
        const holder = frame.contentDocument.createElement('div');
        holder.innerHTML = cleanSlidesHtml.join('\\n');
        [...holder.childNodes].forEach((n) => anchor.insertBefore(n, marker));
        marker.remove();
      }
    }
    injectEditorRuntime();
    fitStage();
  };
  frame.src = '/deck.html' + qs;
  document.getElementById('mode-edit').classList.toggle('active', mode === 'edit');
  document.getElementById('mode-present').classList.toggle('active', mode === 'present');
  document.getElementById('stage-hint').textContent = mode === 'edit'
    ? '요소를 클릭해 수정 · "도형·캡션" 탭에서 SVG 도형/캡션을 추가하고 드래그로 이동하세요 · 방향키 1px / Shift 10px'
    : '인터랙션 체험 모드: ←/→ 이동 · G 전체그리드 · N 발표노트 · L 레이저 · 슬라이드 위 위젯을 직접 클릭해 보세요';
}

function renderRail() {
  const rail = document.getElementById('rail');
  rail.innerHTML = '';
  slidesMeta.forEach((s) => {
    const editCnt = directEdits.filter((e) => e.slideIndex === s.index).length;
    const annCnt = annotations.filter((a) => a.slideIndex === s.index).length;
    const div = document.createElement('div');
    div.className = 'thumb' + (s.index === currentSlide ? ' active' : '');
    div.innerHTML = \`
      <div class="thumb-head">
        <span class="thumb-num">\${String(s.index + 1).padStart(2, '0')}</span>
        <div class="thumb-badges">
          \${editCnt ? '<span class="badge-dot badge-edit">수정 ' + editCnt + '</span>' : ''}
          \${annCnt ? '<span class="badge-dot badge-ann">주석 ' + annCnt + '</span>' : ''}
        </div>
      </div>
      <div class="thumb-title">\${s.title}</div>
      <div class="thumb-rhythm">\${s.rhythm}</div>
      <div class="thumb-tools">
        <button type="button" data-act="up" title="위로 이동">▲</button>
        <button type="button" data-act="down" title="아래로 이동">▼</button>
        <button type="button" data-act="dup" title="복제">⧉</button>
        <button type="button" class="del" data-act="del" title="삭제">✕</button>
      </div>\`;
    div.addEventListener('click', (e) => {
      if (e.target.closest('.thumb-tools')) return;
      showSlideInFrame(s.index);
    });
    div.querySelector('[data-act="up"]').addEventListener('click', () => moveSlideAt(s.index, -1));
    div.querySelector('[data-act="down"]').addEventListener('click', () => moveSlideAt(s.index, 1));
    div.querySelector('[data-act="dup"]').addEventListener('click', () => duplicateSlideAt(s.index));
    div.querySelector('[data-act="del"]').addEventListener('click', () => deleteSlideAt(s.index));
    rail.appendChild(div);
  });
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-ghost btn-sm rail-add';
  addBtn.textContent = '+ 슬라이드 추가';
  addBtn.addEventListener('click', addBlankSlide);
  rail.appendChild(addBtn);
}

function renderInspector() {
  const body = document.getElementById('tab-body');
  document.getElementById('ann-count').textContent = annotations.length;
  body.innerHTML = '';

  if (activeTab === 'callout') {
    const annots = getSlideAnnots(currentSlide);
    const imgCard = document.createElement('div');
    imgCard.className = 'card';
    imgCard.innerHTML = '<h3>이미지 첨부 · 교체</h3>'
      + '<div style="display:flex;gap:6px;align-items:center">'
      + '<select id="co-img-pick" style="flex:1"><option value="">(프로젝트 이미지 선택)</option>'
      + projectImages.map((p) => '<option value="' + escHtml(p) + '">' + escHtml(p.replace('images/', '')) + '</option>').join('')
      + '</select>'
      + '<label class="upload-lbl">업로드<input type="file" accept="image/*" id="co-img-upload"></label>'
      + '</div>';
    imgCard.querySelector('#co-img-pick').addEventListener('change', (e) => {
      if (e.target.value) addImageStageToCurrentSlide(e.target.value);
    });
    imgCard.querySelector('#co-img-upload').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const p = await uploadImageFile(f);
        addImageStageToCurrentSlide(p);
        renderInspector();
      } catch (err) { alert('업로드 실패: ' + err.message); }
    });
    body.appendChild(imgCard);

    const addCard = document.createElement('div');
    addCard.className = 'card';
    addCard.innerHTML = '<h3>SVG 도형 · 캡션 추가</h3>'
      + '<p style="margin:0;color:var(--muted);font-size:11px">PPTX 변환 시 네이티브 도형·텍스트 상자로 분해됩니다 (marker/filter 미사용).</p>'
      + '<div class="annot-grid">'
      + '<button type="button" class="btn btn-sm" data-add="box">▭ 강조 박스</button>'
      + '<button type="button" class="btn btn-sm" data-add="circle">◯ 원형 강조</button>'
      + '<button type="button" class="btn btn-sm" data-add="arrow">↗ 화살표</button>'
      + '<button type="button" class="btn btn-sm" data-add="badge">① 번호 배지</button>'
      + '<button type="button" class="btn btn-sm" data-add="caption" style="grid-column:span 2">▤ 단독 캡션 라벨</button>'
      + '</div>';
    addCard.querySelectorAll('[data-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.add;
        const n = annots.length + 1;
        const id = 'an_' + Date.now() + '_' + n;
        const base = {
          id,
          type,
          badge: type === 'caption' ? '' : String(n),
          term: '핵심 용어 ' + n,
          desc: '여기에 간단한 설명을 입력하세요.',
          color: ANNOT_COLORS[(n - 1) % ANNOT_COLORS.length],
          strokeWidth: 3,
          dashed: false,
          x: 60 + (n - 1) * 24,
          y: 60 + (n - 1) * 24,
          w: 180,
          h: 96,
          x1: 70,
          y1: 90 + (n - 1) * 30,
          x2: 240,
          y2: 140 + (n - 1) * 30,
          cx: 310,
          cy: 44 + (n - 1) * 90,
          cw: 220
        };
        annots.push(base);
        selectedAnnotId = id;
        saveSlideAnnots(currentSlide, annots);
        renderInspector();
      });
    });
    body.appendChild(addCard);

    const listCard = document.createElement('div');
    listCard.className = 'card';
    listCard.innerHTML = '<h3>주석 목록 (' + annots.length + ')</h3>';
    if (annots.length === 0) {
      listCard.innerHTML += '<p style="margin:0;color:var(--muted);font-size:12px">추가된 도형·캡션이 없습니다.</p>';
    } else {
      annots.forEach((a) => {
        const row = document.createElement('div');
        row.className = 'annot-list-item' + (a.id === selectedAnnotId ? ' active' : '');
        row.innerHTML = '<div style="display:flex;align-items:center;gap:7px;min-width:0">'
          + '<span style="width:10px;height:10px;border-radius:999px;background:' + escHtml(a.color || '#e8710a') + ';flex:none"></span>'
          + '<span style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(a.term || a.type) + '</span>'
          + '</div><button type="button" class="btn btn-sm btn-danger" style="padding:2px 6px">삭제</button>';
        row.addEventListener('click', (e) => {
          if (e.target.tagName === 'BUTTON') return;
          selectedAnnotId = a.id;
          renderInspector();
        });
        row.querySelector('button').addEventListener('click', () => {
          const next = annots.filter((x) => x.id !== a.id);
          if (selectedAnnotId === a.id) selectedAnnotId = next[0]?.id || null;
          saveSlideAnnots(currentSlide, next);
          renderInspector();
        });
        listCard.appendChild(row);
      });
    }
    body.appendChild(listCard);

    const sel = annots.find((x) => x.id === selectedAnnotId) || annots[0];
    if (sel) {
      selectedAnnotId = sel.id;
      const editCard = document.createElement('div');
      editCard.className = 'card';
      const geomHtml = sel.type === 'arrow'
        ? '<div class="row-2"><div class="field"><label>X1</label><input type="number" id="an-x1"></div><div class="field"><label>Y1</label><input type="number" id="an-y1"></div></div>'
          + '<div class="row-2"><div class="field"><label>X2</label><input type="number" id="an-x2"></div><div class="field"><label>Y2</label><input type="number" id="an-y2"></div></div>'
        : sel.type === 'caption' ? ''
        : '<div class="row-2"><div class="field"><label>도형 X</label><input type="number" id="an-x"></div><div class="field"><label>도형 Y</label><input type="number" id="an-y"></div></div>'
          + (sel.type === 'badge' ? '' : '<div class="row-2"><div class="field"><label>너비 W</label><input type="number" id="an-w"></div><div class="field"><label>높이 H</label><input type="number" id="an-h"></div></div>');
      editCard.innerHTML = '<h3>선택 주석 편집</h3>'
        + '<div class="field"><label>용어 (Term)</label><input type="text" id="an-term"></div>'
        + '<div class="field"><label>간단 설명 (Explanation)</label><textarea id="an-desc" style="min-height:54px"></textarea></div>'
        + '<div class="row-2"><div class="field"><label>번호 배지</label><input type="text" id="an-badge" placeholder="1"></div>'
        + '<div class="field"><label>선 굵기</label><input type="number" id="an-sw" min="1" max="8"></div></div>'
        + '<div class="field"><label>색상 프리셋</label><div class="color-presets">'
        + ANNOT_COLORS.map((c) => '<button type="button" class="color-dot" data-col="' + c + '" style="background:' + c + '"></button>').join('')
        + '<input type="color" id="an-color" style="width:42px;height:26px"></div></div>'
        + '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)"><input type="checkbox" id="an-dash"> 점선 스타일</label>'
        + geomHtml
        + '<div class="row-3"><div class="field"><label>캡션 X</label><input type="number" id="an-cx"></div><div class="field"><label>캡션 Y</label><input type="number" id="an-cy"></div><div class="field"><label>캡션 W</label><input type="number" id="an-cw"></div></div>';
      const bind = (id, key, isNum, isChk) => {
        const el = editCard.querySelector(id);
        if (!el) return;
        if (isChk) el.checked = !!sel[key]; else el.value = sel[key] ?? '';
        el.addEventListener(isChk ? 'change' : 'input', () => {
          sel[key] = isChk ? el.checked : (isNum ? Number(el.value || 0) : el.value);
          saveSlideAnnots(currentSlide, annots);
        });
      };
      bind('#an-term', 'term', false, false);
      bind('#an-desc', 'desc', false, false);
      bind('#an-badge', 'badge', false, false);
      bind('#an-sw', 'strokeWidth', true, false);
      bind('#an-color', 'color', false, false);
      bind('#an-dash', 'dashed', false, true);
      bind('#an-x', 'x', true, false);
      bind('#an-y', 'y', true, false);
      bind('#an-w', 'w', true, false);
      bind('#an-h', 'h', true, false);
      bind('#an-x1', 'x1', true, false);
      bind('#an-y1', 'y1', true, false);
      bind('#an-x2', 'x2', true, false);
      bind('#an-y2', 'y2', true, false);
      bind('#an-cx', 'cx', true, false);
      bind('#an-cy', 'cy', true, false);
      bind('#an-cw', 'cw', true, false);
      editCard.querySelectorAll('[data-col]').forEach((dot) => {
        dot.addEventListener('click', () => {
          sel.color = dot.dataset.col;
          editCard.querySelector('#an-color').value = sel.color;
          saveSlideAnnots(currentSlide, annots);
        });
      });
      body.appendChild(editCard);
    }
    return;
  }

  if (activeTab === 'tokens') {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = '<h3>:root 디자인 토큰 실시간 변경</h3><p style="margin:0;color:var(--muted);font-size:12px">색상을 바꾸면 모든 슬라이드에 즉시 반영되며, 저장 시 deck.html의 :root 블록에 깔끔하게 기록됩니다.</p>';
    const allTokens = { ...initialTokens, ...tokenUpdates };
    Object.entries(allTokens).forEach(([k, v]) => {
      if (!/^#[0-9a-fA-F]{6}$/.test(v)) return;
      const row = document.createElement('div');
      row.className = 'row-2';
      row.style.alignItems = 'center';
      row.innerHTML = \`<label style="color:var(--text);font-family:Consolas,monospace;font-size:12px">\${k}</label><div style="display:flex;gap:6px;align-items:center"><input type="color" value="\${v}" style="width:44px"><input type="text" value="\${v}"></div>\`;
      const col = row.querySelector('input[type=color]');
      const txt = row.querySelector('input[type=text]');
      const update = (nv) => {
        tokenUpdates[k] = nv;
        col.value = nv;
        txt.value = nv;
        if (frame.contentDocument) frame.contentDocument.documentElement.style.setProperty(k, nv);
        updatePendingUI();
      };
      col.addEventListener('input', (e) => update(e.target.value));
      txt.addEventListener('change', (e) => { if (/^#[0-9a-fA-F]{6}$/.test(e.target.value.trim())) update(e.target.value.trim()); });
      card.appendChild(row);
    });
    body.appendChild(card);
    return;
  }

  if (activeTab === 'annotations') {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = '<h3>전체 AI 수정 주석</h3><p style="margin:0;color:var(--muted);font-size:12px">저장 후 채팅에서 "주석 반영해줘"라고 요청하면 에이전트가 live_editor/annotations.json을 읽어 정확히 수정합니다.</p>';
    if (annotations.length === 0) {
      card.innerHTML += '<p style="color:var(--muted);margin:6px 0 0">아직 등록된 주석이 없습니다. 슬라이드 요소를 클릭해 주석을 추가해 보세요.</p>';
    } else {
      annotations.forEach((a, idx) => {
        const item = document.createElement('div');
        item.className = 'ann-item';
        item.innerHTML = \`
          <div class="ann-meta">
            <span>Slide \${String(a.slideIndex + 1).padStart(2, '0')} · &lt;\${a.tag}&gt;</span>
            <button class="btn btn-sm btn-danger" style="padding:2px 6px">삭제</button>
          </div>
          <div style="font-size:11px;color:var(--accent)">"\${(a.snippet || '').slice(0, 42)}"</div>
          <div class="ann-text">\${a.note}</div>\`;
        item.querySelector('button').addEventListener('click', () => {
          annotations.splice(idx, 1);
          renderRail();
          renderInspector();
          updatePendingUI();
        });
        card.appendChild(item);
      });
    }
    body.appendChild(card);
    return;
  }

  // Element tab: always show Slide-level settings (Transition + Speaker Notes) + Selected element inspector
  const curMeta = slidesMeta[currentSlide] || { transition: 'fade', notes: '' };
  const curSlideProp = slidePropEdits[currentSlide] || {};
  const slideCard = document.createElement('div');
  slideCard.className = 'card';
  slideCard.innerHTML = \`<h3>슬라이드 \${String(currentSlide + 1).padStart(2, '0')} 설정 (\${slideW}×\${slideH})</h3>
    <div class="field"><label>페이지 전환 효과 (data-transition)</label>
      <select id="sl-trans">
        <option value="fade">fade (기본 페이드)</option>
        <option value="slide">slide (좌우 슬라이드)</option>
        <option value="zoom">zoom (확대 전환)</option>
        <option value="wipe">wipe (와이프)</option>
        <option value="none">none (전환 없음)</option>
      </select>
    </div>
    <div class="field"><label>발표자 노트 (aside.notes · TTS 내레이션 원문)</label>
      <textarea id="sl-notes" placeholder="이 슬라이드의 발표자 노트 또는 내레이션 대본을 입력하세요."></textarea>
    </div>\`;
  slideCard.querySelector('#sl-trans').value = curSlideProp.transition ?? curMeta.transition ?? 'fade';
  slideCard.querySelector('#sl-notes').value = curSlideProp.notes ?? curMeta.notes ?? '';
  slideCard.querySelector('#sl-trans').addEventListener('change', (e) => {
    slidePropEdits[currentSlide] = { ...(slidePropEdits[currentSlide] || {}), transition: e.target.value };
    updatePendingUI();
  });
  slideCard.querySelector('#sl-notes').addEventListener('input', (e) => {
    slidePropEdits[currentSlide] = { ...(slidePropEdits[currentSlide] || {}), notes: e.target.value };
    updatePendingUI();
  });
  body.appendChild(slideCard);

  if (!selectedInfo) {
    const empty = document.createElement('div');
    empty.className = 'card';
    empty.innerHTML = '<h3>요소 미선택</h3><p style="margin:0;color:var(--muted)">왼쪽 슬라이드 캔버스에서 텍스트, 카드, 제목, 도해 등을 클릭하면 여기서 직접 수정하거나 AI 주석을 남길 수 있습니다.</p>';
    body.appendChild(empty);
    return;
  }

  if (selectedInfo.tag === 'img') {
    const imgBox = document.createElement('div');
    imgBox.className = 'card';
    imgBox.innerHTML = '<h3>이미지 편집 · 주석</h3>'
      + '<div style="display:flex;gap:6px;align-items:center">'
      + '<label class="upload-lbl" style="flex:1">이미지 교체 업로드<input type="file" accept="image/*" id="el-img-upload"></label>'
      + '<button type="button" class="btn btn-sm" id="el-img-callout">SVG 도형·캡션 추가</button>'
      + '</div>';
    imgBox.querySelector('#el-img-upload').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const p = await uploadImageFile(f);
        addImageStageToCurrentSlide(p);
      } catch (err) { alert('이미지 교체 실패: ' + err.message); }
    });
    imgBox.querySelector('#el-img-callout').addEventListener('click', () => {
      activeTab = 'callout';
      document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'callout'));
      renderInspector();
    });
    body.appendChild(imgBox);
  }

  const infoCard = document.createElement('div');
  infoCard.className = 'card';
  infoCard.innerHTML = \`<h3>선택된 요소 <span>&lt;\${selectedInfo.tag}&gt;</span></h3>
    <div style="font-size:11px;color:var(--muted);word-break:break-all">class: \${selectedInfo.cls || '(none)'}</div>\`;

  if (selectedInfo.isLeafText) {
    const f = document.createElement('div');
    f.className = 'field';
    f.innerHTML = '<label>텍스트 직접 수정</label><textarea id="ed-text"></textarea>';
    const ta = f.querySelector('textarea');
    ta.value = selectedInfo.text;
    ta.addEventListener('input', (e) => { selectedInfo.text = e.target.value; stageEdit('text', e.target.value); });
    infoCard.appendChild(f);
  }

  const styleGrid = document.createElement('div');
  styleGrid.className = 'row-2';
  styleGrid.innerHTML = \`
    <div class="field"><label>글자 크기 (px)</label><input type="number" id="ed-fs" value="\${selectedInfo.fontSize}" min="12" max="160"></div>
    <div class="field"><label>굵기</label><select id="ed-fw"><option value="400">Regular (400)</option><option value="600">SemiBold (600)</option><option value="700">Bold (700)</option><option value="800">ExtraBold (800)</option></select></div>
    <div class="field"><label>글자 색상</label><input type="color" id="ed-color" value="\${selectedInfo.color}"></div>
    <div class="field"><label>배경 색상</label><input type="color" id="ed-bg" value="\${selectedInfo.bg}"></div>
    <div class="field"><label>X 이동 (px)</label><input type="number" id="ed-dx" value="\${selectedInfo.dx}"></div>
    <div class="field"><label>Y 이동 (px)</label><input type="number" id="ed-dy" value="\${selectedInfo.dy}"></div>\`;
  styleGrid.querySelector('#ed-fw').value = String(selectedInfo.fontWeight);
  styleGrid.querySelector('#ed-fs').addEventListener('input', (e) => { selectedInfo.fontSize = Number(e.target.value); stageEdit('fontSize', e.target.value); });
  styleGrid.querySelector('#ed-fw').addEventListener('change', (e) => { selectedInfo.fontWeight = e.target.value; stageEdit('fontWeight', e.target.value); });
  styleGrid.querySelector('#ed-color').addEventListener('input', (e) => { selectedInfo.color = e.target.value; stageEdit('color', e.target.value); });
  styleGrid.querySelector('#ed-bg').addEventListener('input', (e) => { selectedInfo.bg = e.target.value; stageEdit('backgroundColor', e.target.value); });
  const onOff = () => {
    selectedInfo.dx = Number(styleGrid.querySelector('#ed-dx').value || 0);
    selectedInfo.dy = Number(styleGrid.querySelector('#ed-dy').value || 0);
    stageEdit('offset', [selectedInfo.dx, selectedInfo.dy]);
  };
  styleGrid.querySelector('#ed-dx').addEventListener('input', onOff);
  styleGrid.querySelector('#ed-dy').addEventListener('input', onOff);
  infoCard.appendChild(styleGrid);
  body.appendChild(infoCard);

  // Annotation composer for this element
  const annCard = document.createElement('div');
  annCard.className = 'card';
  annCard.innerHTML = \`<h3>AI 수정 주석 추가</h3>
    <div class="field"><label>이 요소에 대한 수정 요청</label><textarea id="ann-input" placeholder="예: 이 블록을 2열 비교 레이아웃으로 바꾸고 SVG 화살표를 넣어줘"></textarea></div>
    <button class="btn btn-ok" id="btn-add-ann" style="justify-content:center">+ 주석 추가</button>\`;
  annCard.querySelector('#btn-add-ann').addEventListener('click', () => {
    const note = annCard.querySelector('#ann-input').value.trim();
    if (!note) return;
    annotations.push({
      id: 'ann_' + Date.now(),
      slideIndex: currentSlide,
      slideNo: currentSlide + 1,
      path: selectedPath,
      tag: selectedInfo.tag,
      className: selectedInfo.cls,
      snippet: (selectedInfo.text || '').trim().replace(/\\s+/g, ' ').slice(0, 80),
      note,
      createdAt: new Date().toISOString()
    });
    annCard.querySelector('#ann-input').value = '';
    renderRail();
    renderInspector();
    updatePendingUI();
  });
  body.appendChild(annCard);
}

function updatePendingUI() {
  const cnt = directEdits.length + Object.keys(tokenUpdates).length + Object.keys(slidePropEdits).length + (structuralDirty ? 1 : 0);
  document.getElementById('pending-edits').textContent = cnt;
  document.getElementById('save-msg').textContent = cnt > 0 ? '미저장 변경 있음' : '저장됨';
  renderRail();
}

async function saveAll() {
  const msg = document.getElementById('save-msg');
  msg.textContent = '저장 중...';
  let finalSlidesHtml = null;
  const slideReplacements = {};

  if (structuralDirty) {
    finalSlidesHtml = cleanSlidesHtml.map((sHtml) => {
      const d = new DOMParser().parseFromString(sHtml, 'text/html');
      return d.querySelector('section.slide').outerHTML;
    });
    if (directEdits.length > 0 || Object.keys(slidePropEdits).length > 0) {
      const docs = finalSlidesHtml.map((h) => new DOMParser().parseFromString(h, 'text/html'));
      for (const ed of directEdits) {
        const s = docs[ed.slideIndex]?.querySelector('section.slide');
        if (!s) continue;
        const el = ed.path.length === 0 ? s : resolvePath(s, ed.path);
        if (!el) continue;
        applyDirectEditToElement(el, ed.prop, ed.newVal);
        delete el.dataset.edDx;
        delete el.dataset.edDy;
      }
      for (const [idxStr, props] of Object.entries(slidePropEdits)) {
        const idx = Number(idxStr);
        const d = docs[idx];
        const s = d?.querySelector('section.slide');
        if (!s) continue;
        if (props.transition !== undefined) s.setAttribute('data-transition', props.transition);
        if (props.notes !== undefined) {
          let aside = s.querySelector('aside.notes');
          if (!aside) { aside = d.createElement('aside'); aside.className = 'notes'; s.appendChild(aside); }
          aside.textContent = props.notes;
        }
      }
      finalSlidesHtml = docs.map((d) => d.querySelector('section.slide').outerHTML);
    }
  } else if (directEdits.length > 0 || Object.keys(slidePropEdits).length > 0) {
    const cleanDoc = new DOMParser().parseFromString(rawSource, 'text/html');
    const cleanSlides = [...cleanDoc.querySelectorAll('section.slide')];
    const touched = new Set();
    for (const ed of directEdits) {
      const s = cleanSlides[ed.slideIndex];
      if (!s) continue;
      const el = ed.path.length === 0 ? s : resolvePath(s, ed.path);
      if (!el) continue;
      applyDirectEditToElement(el, ed.prop, ed.newVal);
      delete el.dataset.edDx;
      delete el.dataset.edDy;
      touched.add(ed.slideIndex);
    }
    for (const [idxStr, props] of Object.entries(slidePropEdits)) {
      const idx = Number(idxStr);
      const s = cleanSlides[idx];
      if (!s) continue;
      if (props.transition !== undefined) s.setAttribute('data-transition', props.transition);
      if (props.notes !== undefined) {
        let aside = s.querySelector('aside.notes');
        if (!aside) { aside = cleanDoc.createElement('aside'); aside.className = 'notes'; s.appendChild(aside); }
        aside.textContent = props.notes;
      }
      touched.add(idx);
    }
    for (const idx of touched) {
      slideReplacements[String(idx)] = cleanSlides[idx].outerHTML;
    }
  }
  const res = await fetch('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tokenUpdates, slideReplacements, finalSlidesHtml, annotations, editCount: directEdits.length + Object.keys(slidePropEdits).length + (structuralDirty ? 1 : 0) })
  });
  if (res.ok) {
    const data = await res.json();
    rawSource = data.source;
    detectCanvasSize(rawSource);
    initialTokens = parseRawTokens(rawSource);
    cleanSlidesHtml = parseCleanSlidesHtml(rawSource);
    slidesMeta = parseSlidesMeta(rawSource);
    directEdits = [];
    slidePropEdits = {};
    tokenUpdates = {};
    structuralDirty = false;
    updatePendingUI();
    msg.textContent = '저장 완료 ✓';
    loadStage();
  } else {
    msg.textContent = '저장 실패';
  }
}

function showModal(title, text) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-pre').textContent = text;
  document.getElementById('modal-bg').classList.add('open');
}

document.getElementById('modal-close').addEventListener('click', () => document.getElementById('modal-bg').classList.remove('open'));
document.getElementById('btn-save').addEventListener('click', saveAll);
document.getElementById('btn-save-bottom').addEventListener('click', saveAll);
document.getElementById('btn-undo').addEventListener('click', undoLastEdit);
document.getElementById('mode-edit').addEventListener('click', () => { mode = 'edit'; loadStage(); });
document.getElementById('mode-present').addEventListener('click', () => { mode = 'present'; loadStage(); });
document.getElementById('nav-prev').addEventListener('click', () => showSlideInFrame(currentSlide - 1));
document.getElementById('nav-next').addEventListener('click', () => showSlideInFrame(currentSlide + 1));

document.getElementById('btn-check').addEventListener('click', async () => {
  showModal('품질 검사 실행 중...', 'check-starter.mjs로 모든 슬라이드(오버플로우·겹침·대비·안전영역·PPTX 호환 색상)를 검사하고 있습니다...');
  const r = await fetch('/api/check', { method: 'POST' }).then((x) => x.json());
  showModal(r.ok ? '품질 검사 통과 (PASSED)' : '품질 검사 이슈 발견 (FAILED)', (r.stdout + '\\n' + r.stderr).trim());
});

document.getElementById('btn-pptx').addEventListener('click', async () => {
  showModal('PPTX 내보내기 중...', 'html-ppt로 네이티브 PowerPoint(.pptx)를 빌드하고 있습니다...');
  const r = await fetch('/api/export-pptx', { method: 'POST' }).then((x) => x.json());
  showModal(r.ok ? 'PPTX 내보내기 완료' : 'PPTX 내보내기 실패', (r.stdout + '\\n' + r.stderr).trim());
});

document.getElementById('btn-exit').addEventListener('click', async () => {
  await fetch('/api/shutdown', { method: 'POST' });
  document.body.innerHTML = '<div style="display:flex;height:100vh;align-items:center;justify-content:center;color:#94a3b8;font-size:16px">라이브 슬라이드 에디터가 종료되었습니다. 이 탭을 닫으셔도 됩니다.</div>';
});

document.querySelectorAll('.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b === btn));
    renderInspector();
  });
});

window.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select'].includes(tag)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoLastEdit(); return; }
  if (selectedPath && mode === 'edit' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft') selectedInfo.dx -= step;
    if (e.key === 'ArrowRight') selectedInfo.dx += step;
    if (e.key === 'ArrowUp') selectedInfo.dy -= step;
    if (e.key === 'ArrowDown') selectedInfo.dy += step;
    stageEdit('offset', [selectedInfo.dx, selectedInfo.dy]);
    renderInspector();
    return;
  }
  if (e.key === 'ArrowLeft') showSlideInFrame(currentSlide - 1);
  if (e.key === 'ArrowRight') showSlideInFrame(currentSlide + 1);
});

async function init() {
  const [data, imgs] = await Promise.all([
    fetch('/api/init').then((r) => r.json()),
    fetch('/api/images').then((r) => r.json()).catch(() => ({ images: [] }))
  ]);
  rawSource = data.source;
  annotations = data.annotations || [];
  projectImages = Array.isArray(imgs?.images) ? imgs.images : [];
  document.getElementById('deck-name').textContent = data.deckName;
  detectCanvasSize(rawSource);
  initialTokens = parseRawTokens(rawSource);
  cleanSlidesHtml = parseCleanSlidesHtml(rawSource);
  slidesMeta = parseSlidesMeta(rawSource);
  renderRail();
  renderInspector();
  fitStage();
  loadStage();
}
init();
</script>
</body>
</html>`;

const explicitPort = getOpt('--port', null);
const port = explicitPort ? Number(explicitPort) : await findFreePort(6160);
const idleTimeoutSec = Number(getOpt('--timeout', '7200'));
let lastActivity = Date.now();

const server = http.createServer(async (req, res) => {
  lastActivity = Date.now();
  const u = new URL(req.url, `http://127.0.0.1:${port}`);

  if (req.method === 'GET' && u.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'ppt-style-html-slide-editor', deckPath, pid: process.pid, port }));
    return;
  }
  if (req.method === 'GET' && u.pathname === '/api/init') {
    const source = fs.readFileSync(deckPath, 'utf8');
    const annotations = readJsonSafe(annotationsPath) || [];
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ deckName: path.basename(deckPath), projectDir, source, annotations }));
    return;
  }
  if (req.method === 'GET' && u.pathname === '/api/images') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ images: listProjectImages(projectDir) }));
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/upload-image') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        const relPath = saveUploadedImage(projectDir, parsed.filename, parsed.dataUrl);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, path: relPath, images: listProjectImages(projectDir) }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String(e.message));
      }
    });
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/save') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        fs.mkdirSync(editorDir, { recursive: true });
        const raw = fs.readFileSync(deckPath, 'utf8');
        const bakPath = path.join(editorDir, 'deck.initial.bak.html');
        if (!fs.existsSync(bakPath)) fs.writeFileSync(bakPath, raw, 'utf8');
        const updated = applyPatchesToSource(raw, payload);
        if (updated !== raw) {
          fs.writeFileSync(deckPath, updated, 'utf8');
          fs.appendFileSync(editsLogPath, JSON.stringify({ at: new Date().toISOString(), editCount: payload.editCount || 0, tokenKeys: Object.keys(payload.tokenUpdates || {}), slides: Object.keys(payload.slideReplacements || {}) }) + '\n', 'utf8');
        }
        fs.writeFileSync(annotationsPath, JSON.stringify(payload.annotations || [], null, 2), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, source: updated }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end(String(e.message));
      }
    });
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/check') {
    const checker = path.join(__dirname, 'check-starter.mjs');
    const outDir = path.join(projectDir, 'check');
    const r = await runNodeTool(checker, [deckPath, outDir]);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(r));
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/export-pptx') {
    const builder = findHtmlPptScript();
    if (!builder) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, stdout: '', stderr: 'html-ppt/scripts/build_pptx.mjs not found' }));
      return;
    }
    const raw = fs.readFileSync(deckPath, 'utf8');
    const wM = raw.match(/--slide-w\s*:\s*(\d+)px/) || raw.match(/section\.slide\s*\{[^}]*width\s*:\s*(\d+)px/);
    const hM = raw.match(/--slide-h\s*:\s*(\d+)px/) || raw.match(/section\.slide\s*\{[^}]*height\s*:\s*(\d+)px/);
    const sizeArgs = (wM && hM && (Number(wM[1]) !== 1280 || Number(hM[1]) !== 720)) ? ['--size', `${wM[1]}x${hM[1]}`] : [];
    const outPptx = path.join(projectDir, path.basename(deckPath, '.html') + '.pptx');
    let r = await runNodeTool(builder, [deckPath, outPptx, ...sizeArgs, '--hard-wrap']);
    if (!r.ok && /lookupListTable|complete_font/i.test(r.stderr + r.stdout)) {
      r = await runNodeTool(builder, [deckPath, outPptx, ...sizeArgs, '--hard-wrap', '--no-complete-font']);
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ...r, outPptx }));
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/shutdown') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    setTimeout(() => { cleanup(); process.exit(0); }, 100);
    return;
  }
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/editor')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderEditorHtml());
    return;
  }
  if (req.method === 'GET' && u.pathname === '/deck.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(deckPath, 'utf8'));
    return;
  }

  // Static files inside projectDir (images/*, etc.)
  const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  const full = path.resolve(projectDir, rel);
  if (full.startsWith(projectDir) && fs.existsSync(full) && fs.statSync(full).isFile()) {
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

const cleanup = () => { try { fs.unlinkSync(lockPath); } catch { /* ignore */ } };
process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('SIGTERM', () => { cleanup(); process.exit(0); });

if (idleTimeoutSec > 0) {
  setInterval(() => {
    if (Date.now() - lastActivity > idleTimeoutSec * 1000) {
      cleanup();
      process.exit(0);
    }
  }, 10000).unref();
}

server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(editorDir, { recursive: true });
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, port, url: `http://127.0.0.1:${port}`, deckPath, started_at: new Date().toISOString() }, null, 2), 'utf8');
  const url = `http://127.0.0.1:${port}`;
  console.log(`slide-editor listening: ${url}`);
  openBrowser(url);
});
