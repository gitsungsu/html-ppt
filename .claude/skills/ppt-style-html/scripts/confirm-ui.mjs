#!/usr/bin/env node
// Pre-build Confirm UI for ppt-style-html:
// Presents the communication contract, 3 live-rendered HTML visual directions with editable CSS tokens,
// interactive/hybrid visual options, and an editable slide plan in the browser.
//
// Usage:
//   node confirm-ui.mjs <projectDir> [--port 5150] [--no-browser] [--timeout 900]
//   node confirm-ui.mjs <projectDir> --wait [--wait-timeout 600]
//   node confirm-ui.mjs <projectDir> --shutdown
//
// Reads:  <projectDir>/confirm_ui/proposal.json
// Writes: <projectDir>/confirm_ui/result.json
//         <projectDir>/confirm_ui/lock.json

import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(__dirname, '../templates/local');
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const IMAGE_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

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
  const buf = Buffer.from(m[2], 'base64');
  fs.writeFileSync(path.join(imgDir, finalName), buf);
  return `images/${finalName}`;
};

const listLocalTemplates = () => {
  const out = [];
  for (const kindDir of ['brands', 'styles', 'layouts', 'decks']) {
    const p = path.join(TEMPLATE_ROOT, kindDir, `${kindDir}_index.json`);
    if (!fs.existsSync(p)) continue;
    try {
      const items = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (Array.isArray(items)) out.push(...items);
    } catch { /* ignore */ }
  }
  return out;
};

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const getOpt = (f, def) => {
  const idx = args.indexOf(f);
  return idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : def;
};
const positionals = args.filter((a, i) => !a.startsWith('--') && !['--port', '--timeout', '--wait-timeout'].includes(args[i - 1]));
const projectDir = positionals[0] ? path.resolve(positionals[0]) : null;

if (!projectDir) {
  console.error('Usage: node confirm-ui.mjs <projectDir> [--port 5150] [--no-browser] [--timeout 900] | --wait | --shutdown');
  process.exit(2);
}

const uiDir = path.join(projectDir, 'confirm_ui');
const proposalPath = path.join(uiDir, 'proposal.json');
const resultPath = path.join(uiDir, 'result.json');
const lockPath = path.join(uiDir, 'lock.json');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

const readJsonSafe = (p) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
};

const proposalDigest = () => {
  if (!fs.existsSync(proposalPath)) return null;
  return sha256(fs.readFileSync(proposalPath, 'utf8'));
};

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
    srv.once('listening', () => {
      srv.close(() => resolve(p));
    });
    srv.listen(p, '127.0.0.1');
  };
  tryPort(startPort);
});

// --shutdown
if (hasFlag('--shutdown')) {
  const lock = readJsonSafe(lockPath);
  if (lock?.port) {
    await httpRequest(lock.port, 'POST', '/api/shutdown');
    if (lock.pid) {
      try { process.kill(lock.pid); } catch { /* already gone */ }
    }
  }
  try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
  console.log('confirm-ui: shut down');
  process.exit(0);
}

// --wait
if (hasFlag('--wait')) {
  const waitTimeoutMs = Number(getOpt('--wait-timeout', '600')) * 1000;
  const expectedDigest = proposalDigest();
  const started = Date.now();
  const isReady = () => {
    const res = readJsonSafe(resultPath);
    if (!res) return false;
    if (expectedDigest && res.proposal_digest && res.proposal_digest !== expectedDigest) return false;
    return res.confirmed === true;
  };
  while (!isReady()) {
    if (Date.now() - started > waitTimeoutMs) {
      console.error('confirm-ui: wait timeout reached before user confirmation');
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(fs.readFileSync(resultPath, 'utf8'));
  process.exit(0);
}

if (!fs.existsSync(proposalPath)) {
  console.error(`confirm-ui: missing ${proposalPath}`);
  process.exit(1);
}

const explicitPort = getOpt('--port', null);
const port = explicitPort ? Number(explicitPort) : await findFreePort(5150);
const idleTimeoutSec = Number(getOpt('--timeout', '900'));

const renderUiHtml = () => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ppt-style-html · 기획 & 디자인 시안 확정</title>
<style>
  :root {
    --ui-bg: #0b1020; --ui-panel: #131a2e; --ui-card: #1a233d; --ui-border: #2a3659;
    --ui-text: #eef2ff; --ui-muted: #94a3b8; --ui-accent: #38bdf8; --ui-accent-2: #818cf8;
    --ui-ok: #22c55e; --ui-warn: #f59e0b;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Pretendard", "Segoe UI", "Malgun Gothic", sans-serif; background: var(--ui-bg); color: var(--ui-text); line-height: 1.5; }
  header { position: sticky; top: 0; z-index: 40; display: flex; align-items: center; justify-content: space-between; padding: 14px 28px; background: rgba(11,16,32,0.92); backdrop-filter: blur(12px); border-bottom: 1px solid var(--ui-border); }
  header .brand { display: flex; align-items: center; gap: 12px; }
  header .badge { padding: 4px 10px; border-radius: 999px; background: rgba(56,189,248,0.16); color: var(--ui-accent); font-size: 12px; font-weight: 700; letter-spacing: 0.04em; }
  header h1 { margin: 0; font-size: 18px; font-weight: 700; }
  header .actions { display: flex; gap: 10px; align-items: center; }
  main { max-width: 1440px; margin: 0 auto; padding: 24px 28px 110px; display: flex; flex-direction: column; gap: 28px; }
  section.panel { background: var(--ui-panel); border: 1px solid var(--ui-border); border-radius: 16px; padding: 22px 24px; }
  section.panel h2 { margin: 0 0 6px; font-size: 18px; display: flex; align-items: center; gap: 10px; }
  section.panel .sub { margin: 0 0 18px; color: var(--ui-muted); font-size: 13px; }
  .step-num { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 8px; background: var(--ui-accent); color: #081224; font-weight: 800; font-size: 13px; }

  .directions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
  @media (max-width: 1100px) { .directions { grid-template-columns: 1fr; } }
  .dir-card { background: var(--ui-card); border: 2px solid var(--ui-border); border-radius: 14px; overflow: hidden; cursor: pointer; transition: transform .16s ease, border-color .16s ease, box-shadow .16s ease; display: flex; flex-direction: column; }
  .dir-card:hover { transform: translateY(-2px); border-color: #4b6196; }
  .dir-card.selected { border-color: var(--ui-accent); box-shadow: 0 0 0 3px rgba(56,189,248,0.22); }
  .dir-preview-wrap { position: relative; width: 100%; aspect-ratio: 16 / 9; background: #0f172a; overflow: hidden; border-bottom: 1px solid var(--ui-border); }
  .dir-preview-frame { width: 1280px; height: 720px; border: 0; transform-origin: top left; pointer-events: none; display: block; }
  .dir-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
  .dir-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .dir-name { font-weight: 700; font-size: 15px; }
  .dir-rec { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(34,197,94,0.18); color: #4ade80; font-weight: 700; }
  .dir-meta { font-size: 12px; color: var(--ui-accent); font-weight: 600; }
  .dir-desc { font-size: 13px; color: var(--ui-muted); margin: 0; }
  .swatches { display: flex; gap: 6px; margin-top: auto; padding-top: 8px; align-items: center; }
  .swatch { width: 20px; height: 20px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.25); }

  .token-bar { margin-top: 18px; padding: 14px 16px; background: var(--ui-card); border-radius: 12px; border: 1px solid var(--ui-border); display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
  .token-bar .tok-title { font-size: 13px; font-weight: 700; color: var(--ui-accent); margin-right: 6px; }
  .tok-item { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ui-muted); background: rgba(255,255,255,0.03); padding: 5px 9px; border-radius: 8px; border: 1px solid var(--ui-border); }
  .tok-item input[type=color] { width: 24px; height: 24px; border: 0; background: none; cursor: pointer; padding: 0; }

  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  @media (max-width: 900px) { .grid-2 { grid-template-columns: 1fr; } }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field label { font-size: 12px; font-weight: 700; color: var(--ui-muted); text-transform: uppercase; letter-spacing: 0.04em; }
  input[type=text], textarea, select { width: 100%; background: #0f1629; color: var(--ui-text); border: 1px solid var(--ui-border); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 14px; }
  textarea { min-height: 68px; resize: vertical; }
  input:focus, textarea:focus, select:focus { outline: none; border-color: var(--ui-accent); }

  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 10px; border: 1px solid var(--ui-border); background: #0f1629; font-size: 13px; cursor: pointer; user-select: none; }
  .chip input { accent-color: var(--ui-accent); }
  .chip.on { border-color: var(--ui-accent); background: rgba(56,189,248,0.12); color: #e0f2fe; }

  table.plan { width: 100%; border-collapse: collapse; font-size: 13px; }
  table.plan th { text-align: left; padding: 10px; border-bottom: 1px solid var(--ui-border); color: var(--ui-muted); font-size: 12px; }
  table.plan td { padding: 7px 8px; border-bottom: 1px solid rgba(42,54,89,0.5); vertical-align: middle; }
  table.plan input, table.plan select { padding: 6px 8px; font-size: 13px; border-radius: 7px; }
  .seg { display: inline-flex; background: #0f1629; border: 1px solid var(--ui-border); border-radius: 10px; padding: 2px; gap: 2px; }
  .seg button { border: 0; background: transparent; color: var(--ui-muted); padding: 6px 12px; border-radius: 8px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; }
  .seg button.active { background: var(--ui-accent); color: #071022; }
  .board-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 14px; }
  .slide-card { background: var(--ui-card); border: 1px solid var(--ui-border); border-radius: 14px; padding: 13px; display: flex; flex-direction: column; gap: 9px; }
  .slide-card-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .slide-no { font-weight: 800; color: var(--ui-accent); font-size: 13px; }
  .slide-actions { display: flex; gap: 4px; }
  .slide-actions button { padding: 3px 7px; font-size: 11px; border-radius: 6px; }
  .wire-box { position: relative; width: 100%; aspect-ratio: 16 / 9; background: #0f1629; border: 1px solid var(--ui-border); border-radius: 9px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .wire-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .wire-box svg { width: 100%; height: 100%; display: block; }
  .wire-badge { position: absolute; right: 7px; top: 7px; padding: 2px 7px; border-radius: 999px; background: rgba(11,16,32,0.82); color: #e0f2fe; border: 1px solid rgba(56,189,248,0.45); font-size: 10px; font-weight: 700; }
  .img-row { display: flex; gap: 6px; align-items: center; }
  .img-row select { flex: 1; min-width: 0; padding: 6px 8px; font-size: 12px; }
  .upload-lbl { display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--ui-accent); background: rgba(56,189,248,0.12); color: #7dd3fc; font-size: 11px; font-weight: 700; cursor: pointer; }
  .upload-lbl input { display: none; }
  .plan-mini-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .slide-card textarea { min-height: 50px; padding: 7px 9px; font-size: 12px; }
  .slide-card input[type=text], .slide-card select { padding: 6px 8px; font-size: 12px; border-radius: 7px; }
  .row-actions { display: flex; gap: 3px; flex-wrap: nowrap; }
  .btn { border: 0; border-radius: 10px; padding: 10px 18px; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; transition: opacity .15s; }
  .btn:hover { opacity: 0.92; }
  .btn-primary { background: linear-gradient(135deg, #38bdf8, #818cf8); color: #071022; }
  .btn-ghost { background: transparent; color: var(--ui-muted); border: 1px solid var(--ui-border); }
  .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 7px; }
  .btn-danger { background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.35); }

  footer.bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; display: flex; align-items: center; justify-content: space-between; padding: 14px 28px; background: rgba(11,16,32,0.95); backdrop-filter: blur(12px); border-top: 1px solid var(--ui-border); }
  .status { font-size: 13px; color: var(--ui-muted); }
  .status.ok { color: #4ade80; font-weight: 700; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <span class="badge">ppt-style-html · CONFIRM UI</span>
    <h1 id="deck-title">기획 및 디자인 시안 확정</h1>
  </div>
  <div class="actions">
    <span id="stack-badge" class="badge" style="background:rgba(129,140,248,0.18);color:#c7d2fe"></span>
    <button class="btn btn-primary" id="btn-confirm-top">확정하고 생성 시작</button>
  </div>
</header>

<main>
  <section class="panel">
    <h2><span class="step-num">1</span>디자인 시안 선택 (실시간 HTML 미니 프리뷰)</h2>
    <p class="sub">3가지 시각 방향을 실제 HTML/CSS 렌더링으로 비교하세요. 카드를 고른 뒤 아래 컬러 토큰을 바로 조정하면 프리뷰에 실시간 반영됩니다.</p>
    <div id="directions" class="directions"></div>
    <div id="token-bar" class="token-bar"></div>
  </section>

  <section class="panel">
    <h2><span class="step-num">2</span>커뮤니케이션 계약 & 듀얼 모드 옵션</h2>
    <p class="sub">청중·목적·핵심 메시지와 HTML 인터랙션/시각 자료 전략을 필요에 맞게 다듬어 주세요.</p>
    <div class="grid-2">
      <div class="field"><label>청중 (Audience)</label><textarea id="c-audience"></textarea></div>
      <div class="field"><label>핵심 메시지 (Core Message)</label><textarea id="c-core"></textarea></div>
      <div class="field"><label>목적 (Intent)</label><input type="text" id="c-intent"></div>
      <div class="field"><label>기대 변화 (Outcome)</label><input type="text" id="c-outcome"></div>
      <div class="field"><label>발표 환경 (Delivery)</label><input type="text" id="c-delivery"></div>
      <div class="field"><label>배포 후 용도 (Afterlife)</label><input type="text" id="c-afterlife"></div>
    </div>
    <div class="grid-2" style="margin-top:16px">
      <div class="field">
        <label>캔버스 규격 · 읽기 모드 · 비주얼 전략</label>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
          <select id="c-canvas">
            <option value="ppt169">PPT 16:9 (1280×720)</option>
            <option value="ppt43">PPT 4:3 (1024×768)</option>
            <option value="banner">Full-HD 16:9 (1920×1080)</option>
            <option value="moments">정사각형 1:1 (1080×1080)</option>
            <option value="xiaohongshu">세로 3:4 (1242×1660)</option>
            <option value="story">스토리/쇼츠 9:16 (1080×1920)</option>
            <option value="a4">A4 인쇄용 (1240×1754)</option>
            <option value="wechat">아티클 헤더 (900×383)</option>
          </select>
          <select id="c-reading">
            <option value="balanced">balanced (발표 + 복습)</option>
            <option value="presentation">presentation (발표 중심)</option>
            <option value="text">text (읽기 중심)</option>
          </select>
          <select id="c-image-mode">
            <option value="hybrid">하이브리드 (SVG + AI 이미지)</option>
            <option value="svg_only">순수 코드 비주얼 (SVG+차트)</option>
            <option value="full_ai">풀 AI 이미지 파이프라인</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>템플릿 적용 (자유 디자인 vs 등록 템플릿 / PPTX 마스터)</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <select id="c-template"><option value="">자유 디자인 (선택 시안 적용)</option></select>
          <input type="text" id="c-pptx-master" placeholder="선택: PowerPoint 마스터(.pptx) 경로">
        </div>
        <div id="tpl-applied-badge" style="display:none;margin-top:6px;padding:5px 10px;border-radius:8px;background:rgba(34,197,94,0.14);border:1px solid rgba(34,197,94,0.4);color:#86efac;font-size:12px;font-weight:700"></div>
      </div>
    </div>
    <div class="grid-2" style="margin-top:14px">
      <div class="field">
        <label>HTML 인터랙션 (PPTX 변환 시 비겹침 정적 폴백)</label>
        <div id="interaction-chips" class="chips"></div>
      </div>
      <div class="field">
        <label>제작 옵션 (ppt-master 전체 파이프라인 호환)</label>
        <div id="mechanics-chips" class="chips"></div>
      </div>
    </div>
    <div class="field" style="margin-top:14px">
      <label>추가 요청사항 (선택)</label>
      <input type="text" id="c-notes" placeholder="예: 5번 슬라이드에 비교 토글을 넣어줘 / 전체적으로 여백을 더 넉넉하게">
    </div>
  </section>

  <section class="panel">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:6px">
      <h2 style="margin:0"><span class="step-num">3</span>슬라이드 구성표 · 큰틀 편집 (<span id="slide-count">0</span>장)</h2>
      <div style="display:flex;align-items:center;gap:8px">
        <div class="seg">
          <button type="button" id="view-board" class="active">큰틀 보드 (카드)</button>
          <button type="button" id="view-table">표 보기 (테이블)</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-add-slide">+ 슬라이드 추가</button>
      </div>
    </div>
    <p class="sub">순서 이동(▲/▼)·복제·삭제로 큰틀을 먼저 편집하고, 각 슬라이드의 레이아웃·첨부 이미지·이미지 위 SVG 도형/캡션 계획을 지정하세요.</p>
    <div id="plan-board" class="board-grid"></div>
    <div id="plan-table-wrap" style="overflow-x:auto;display:none">
      <table class="plan">
        <thead>
          <tr>
            <th style="width:46px">#</th>
            <th style="width:104px">리듬</th>
            <th style="width:138px">레이아웃</th>
            <th>슬라이드 주장 제목</th>
            <th style="width:18%">이미지 첨부</th>
            <th style="width:20%">SVG 도형·캡션 계획</th>
            <th style="width:13%">HTML 인터랙션</th>
            <th style="width:132px">순서 / 관리</th>
          </tr>
        </thead>
        <tbody id="plan-body"></tbody>
      </table>
    </div>
  </section>
</main>

<footer class="bar">
  <div id="status" class="status">시안과 슬라이드 계획을 검토한 뒤 확정 버튼을 눌러 주세요.</div>
  <div style="display:flex;gap:10px">
    <button class="btn btn-ghost" id="btn-reset">초기 제안 복원</button>
    <button class="btn btn-primary" id="btn-confirm">확정하고 생성 시작</button>
  </div>
</footer>

<script>
const INTERACTION_DEFS = [
  { id: 'presenter_pro', label: '프로 프레젠터 (그리드 G·타이머·순차등장·레이저)' },
  { id: 'stepper', label: '클릭형 공정/단계 스텝퍼' },
  { id: 'toggle', label: '비교 토글·하이라이트' },
  { id: 'quiz', label: '클릭형 퀴즈/정답 공개' },
  { id: 'svg_motion', label: 'SVG 흐름 애니메이션' },
  { id: 'image_callout', label: '이미지 위 SVG 도형·캡션 주석 (PPTX 네이티브 변환)' },
  { id: 'popover', label: '용어 해설 팝오버' },
  { id: 'drawer', label: '상세 설명 서랍 (클릭 시 옆에서 열림)' },
  { id: 'chart_views', label: '차트 보기 전환 (막대·도넛·누적)' },
  { id: 'count_up', label: '큰 숫자 카운트업' },
  { id: 'simulator', label: '레버 시뮬레이터 (견적·계산)' },
  { id: 'before_after', label: '비포·애프터 손잡이' },
  { id: 'map_bubbles', label: '지도 거품 (세계·한국)' },
  { id: 'entry_motion', label: '등장 모션 (닦임·선 그리기·사진 줌)' },
  { id: 'pptx_safe', label: 'PPTX 안전 폴백 (비겹침 검증)' }
];

const MECHANICS_DEFS = [
  { id: 'speaker_notes', label: '발표자 노트 (aside.notes + PPTX 노트)' },
  { id: 'custom_animations', label: '슬라이드 전환 · 오브젝트 애니메이션' },
  { id: 'narration_audio', label: 'TTS 내레이션 음성 + SRT 자막' },
  { id: 'video_mp4', label: 'MP4 자동재생 영상 내보내기' },
  { id: 'pptx_export', label: '네이티브 PowerPoint (.pptx) 변환' }
];

let initialProposal = null;
let state = null;
let localTemplates = [];
let projectImages = [];
let planViewMode = 'board';

const LAYOUT_DEFS = [
  { id: 'cover', label: '표지 (cover)' },
  { id: 'annotated-image', label: '이미지+SVG 주석 (annotated)' },
  { id: 'split-hero', label: '좌우 분할 (split-hero)' },
  { id: '2-col-compare', label: '2열 비교 (compare)' },
  { id: 'process-flow', label: '단계 흐름 (process)' },
  { id: 'kpi-anchor', label: '핵심 지표 (kpi)' },
  { id: 'table-summary', label: '표 요약 (table)' },
  { id: 'closing', label: '결론·요청 (closing)' },
];

function layoutWireframeSvg(layout) {
  const c = '#38bdf8', m = '#334155', bg = '#162038', a = '#f59e0b';
  if (layout === 'cover') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="14" y="28" width="76" height="12" rx="3" fill="' + c + '"/><rect x="14" y="46" width="54" height="6" rx="2" fill="' + m + '"/><rect x="102" y="14" width="44" height="62" rx="6" fill="' + bg + '" stroke="' + m + '"/></svg>';
  if (layout === 'annotated-image') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="10" y="12" width="102" height="66" rx="5" fill="' + bg + '" stroke="' + m + '"/><rect x="26" y="26" width="32" height="24" rx="3" fill="none" stroke="' + a + '" stroke-width="2"/><line x1="58" y1="38" x2="116" y2="30" stroke="' + a + '" stroke-width="1.5" stroke-dasharray="3 2"/><rect x="116" y="18" width="36" height="20" rx="3" fill="' + c + '" opacity="0.85"/><rect x="116" y="46" width="36" height="20" rx="3" fill="' + m + '"/></svg>';
  if (layout === '2-col-compare') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="12" y="12" width="80" height="8" rx="2" fill="' + c + '"/><rect x="12" y="26" width="64" height="52" rx="5" fill="' + bg + '" stroke="' + c + '"/><rect x="84" y="26" width="64" height="52" rx="5" fill="' + bg + '" stroke="' + m + '"/></svg>';
  if (layout === 'process-flow') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="12" y="12" width="80" height="8" rx="2" fill="' + c + '"/><rect x="12" y="34" width="36" height="34" rx="5" fill="' + bg + '" stroke="' + c + '"/><rect x="62" y="34" width="36" height="34" rx="5" fill="' + bg + '" stroke="' + c + '"/><rect x="112" y="34" width="36" height="34" rx="5" fill="' + bg + '" stroke="' + a + '"/><line x1="48" y1="51" x2="62" y2="51" stroke="' + c + '" stroke-width="2"/><line x1="98" y1="51" x2="112" y2="51" stroke="' + a + '" stroke-width="2"/></svg>';
  if (layout === 'kpi-anchor') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="14" y="22" width="52" height="28" rx="4" fill="' + a + '" opacity="0.9"/><rect x="14" y="56" width="46" height="6" rx="2" fill="' + m + '"/><rect x="80" y="22" width="66" height="50" rx="5" fill="' + bg + '" stroke="' + m + '"/><rect x="90" y="48" width="10" height="16" fill="' + m + '"/><rect x="108" y="38" width="10" height="26" fill="' + c + '"/><rect x="126" y="30" width="10" height="34" fill="' + a + '"/></svg>';
  if (layout === 'table-summary') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="12" y="12" width="80" height="8" rx="2" fill="' + c + '"/><rect x="12" y="26" width="136" height="12" rx="2" fill="' + c + '" opacity="0.55"/><rect x="12" y="42" width="136" height="10" rx="2" fill="' + bg + '"/><rect x="12" y="56" width="136" height="10" rx="2" fill="' + bg + '"/><rect x="12" y="70" width="136" height="10" rx="2" fill="' + bg + '"/></svg>';
  if (layout === 'closing') return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="34" y="28" width="92" height="12" rx="3" fill="' + c + '"/><rect x="46" y="48" width="68" height="8" rx="2" fill="' + m + '"/><rect x="58" y="64" width="44" height="10" rx="5" fill="' + a + '"/></svg>';
  return '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#0f1629"/><rect x="12" y="16" width="58" height="10" rx="2" fill="' + c + '"/><rect x="12" y="32" width="52" height="6" rx="2" fill="' + m + '"/><rect x="12" y="44" width="48" height="6" rx="2" fill="' + m + '"/><rect x="82" y="16" width="66" height="58" rx="5" fill="' + bg + '" stroke="' + c + '"/></svg>';
}

function escapeAttr(v) {
  return String(v || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function moveSlide(idx, delta) {
  const next = idx + delta;
  if (next < 0 || next >= state.slides.length) return;
  const [item] = state.slides.splice(idx, 1);
  state.slides.splice(next, 0, item);
  renderPlan();
}

function duplicateSlide(idx) {
  const copy = structuredClone(state.slides[idx]);
  copy.title = (copy.title || '슬라이드') + ' (복제)';
  state.slides.splice(idx + 1, 0, copy);
  renderPlan();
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

function imageOptionsHtml(selectedImg) {
  return '<option value="">(이미지 없음)</option>' + projectImages.map((p) => {
    const sel = p === selectedImg ? ' selected' : '';
    return '<option value="' + escapeAttr(p) + '"' + sel + '>' + escapeAttr(p.replace('images/', '')) + '</option>';
  }).join('');
}

function layoutOptionsHtml(selectedLayout) {
  return LAYOUT_DEFS.map((d) => {
    const sel = d.id === selectedLayout ? ' selected' : '';
    return '<option value="' + d.id + '"' + sel + '>' + d.label + '</option>';
  }).join('');
}

function buildDefaultPreviewDoc(dir, title) {
  const t = dir.tokens || {};
  const bg = t.bg || '#ffffff';
  const surface = t.surface || '#f1f5f9';
  const primary = t.primary || '#14335c';
  const accent = t.accent || t.primary || '#e8710a';
  const accent2 = t.accent_2 || '#12807c';
  const text = t.text || '#111827';
  const muted = t.muted || '#556070';
  const divider = t.divider || '#cbd5e1';
  const bodyHtml = dir.preview_html || \`
    <div style="display:flex;flex-direction:column;height:100%;justify-content:space-between">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span style="font-size:20px;font-weight:700;letter-spacing:0.12em;color:\${accent2};text-transform:uppercase">\${dir.mode || 'deck'} · \${dir.style || 'custom'}</span>
        <span style="padding:6px 16px;border-radius:999px;background:\${surface};border:2px solid \${divider};color:\${primary};font-size:18px;font-weight:700">01 / LIVE PREVIEW</span>
      </div>
      <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:44px;align-items:center;margin:20px 0">
        <div>
          <h1 style="margin:0;font-size:58px;line-height:1.18;font-weight:800;color:\${primary};word-break:keep-all">\${title}</h1>
          <p style="margin:22px 0 0;font-size:24px;line-height:1.5;color:\${muted};word-break:keep-all">\${dir.summary || ''}</p>
          <div style="display:flex;gap:14px;margin-top:32px">
            <span style="padding:12px 24px;border-radius:12px;background:\${primary};color:\${bg === '#ffffff' || bg.startsWith('#f') ? '#ffffff' : bg};font-size:20px;font-weight:700">핵심 메시지</span>
            <span style="padding:12px 24px;border-radius:12px;background:\${surface};border:2px solid \${accent};color:\${text};font-size:20px;font-weight:700">인터랙티브 시안</span>
          </div>
        </div>
        <div style="background:\${surface};border:2px solid \${divider};border-radius:20px;padding:28px;display:flex;flex-direction:column;gap:18px">
          <div style="display:flex;justify-content:space-between;align-items:baseline">
            <span style="font-size:18px;font-weight:700;color:\${muted}">KEY METRIC</span>
            <span style="font-size:48px;font-weight:800;color:\${accent}">99.9%</span>
          </div>
          <div style="height:10px;border-radius:999px;background:\${divider};overflow:hidden">
            <div style="width:76%;height:100%;background:\${primary}"></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div style="padding:16px;border-radius:12px;background:\${bg};border:2px solid \${primary}">
              <div style="font-size:16px;color:\${muted}">모드</div>
              <div style="font-size:22px;font-weight:700;color:\${primary};margin-top:4px">\${dir.mode || 'balanced'}</div>
            </div>
            <div style="padding:16px;border-radius:12px;background:\${bg};border:2px solid \${accent2}">
              <div style="font-size:16px;color:\${muted}">스타일</div>
              <div style="font-size:22px;font-weight:700;color:\${accent2};margin-top:4px">\${dir.style || 'modern'}</div>
            </div>
          </div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:16px;color:\${muted};border-top:2px solid \${divider};padding-top:14px">
        <span>HTML-First + PPTX Safe Dual Mode</span>
        <span>1280 × 720</span>
      </div>
    </div>\`;
  return \`<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
    :root { --bg:\${bg}; --surface:\${surface}; --primary:\${primary}; --primary-soft:\${t.primary_soft || surface}; --accent:\${accent}; --accent-2:\${accent2}; --text:\${text}; --muted:\${muted}; --divider:\${divider}; }
    * { box-sizing:border-box; }
    html,body { margin:0; padding:0; width:1280px; height:720px; overflow:hidden; background:var(--bg); color:var(--text); font-family:"Pretendard","Malgun Gothic","Segoe UI",sans-serif; }
    .canvas { width:1280px; height:720px; padding:52px 72px; position:relative; background:var(--bg); color:var(--text); }
    \${dir.preview_css || ''}
  </style></head><body><div class="canvas">\${bodyHtml}</div></body></html>\`;
}

function scaleIframes() {
  document.querySelectorAll('.dir-preview-wrap').forEach((wrap) => {
    const iframe = wrap.querySelector('iframe');
    if (!iframe) return;
    const scale = wrap.clientWidth / 1280;
    iframe.style.transform = 'scale(' + scale + ')';
  });
}

function renderDirections() {
  const host = document.getElementById('directions');
  host.innerHTML = '';
  state.directions.forEach((dir) => {
    const card = document.createElement('div');
    card.className = 'dir-card' + (state.selected_direction_id === dir.id ? ' selected' : '');
    const swatches = ['bg','surface','primary','accent','accent_2','text']
      .filter((k) => dir.tokens && dir.tokens[k])
      .map((k) => '<span class="swatch" title="' + k + ': ' + dir.tokens[k] + '" style="background:' + dir.tokens[k] + '"></span>')
      .join('');
    card.innerHTML = \`
      <div class="dir-preview-wrap"><iframe class="dir-preview-frame" sandbox="allow-same-origin"></iframe></div>
      <div class="dir-body">
        <div class="dir-top">
          <span class="dir-name">\${dir.name}</span>
          \${dir.recommended ? '<span class="dir-rec">추천</span>' : ''}
        </div>
        <div class="dir-meta">\${dir.mode || ''} · \${dir.style || ''}</div>
        <p class="dir-desc">\${dir.summary || ''}</p>
        <div class="swatches">\${swatches}</div>
      </div>\`;
    const iframe = card.querySelector('iframe');
    iframe.srcdoc = buildDefaultPreviewDoc(dir, state.title || 'Presentation Preview');
    card.addEventListener('click', () => {
      state.selected_direction_id = dir.id;
      renderDirections();
      renderTokens();
    });
    host.appendChild(card);
  });
  requestAnimationFrame(scaleIframes);
}

function renderTokens() {
  const bar = document.getElementById('token-bar');
  const dir = state.directions.find((d) => d.id === state.selected_direction_id) || state.directions[0];
  if (!dir) return;
  bar.innerHTML = '<span class="tok-title">선택 시안 토큰 실시간 조정 (' + dir.name + '):</span>';
  const keys = Object.keys(dir.tokens || {});
  keys.forEach((k) => {
    const val = dir.tokens[k];
    if (!/^#[0-9a-fA-F]{6}$/.test(val)) return;
    const item = document.createElement('label');
    item.className = 'tok-item';
    item.innerHTML = '<input type="color" value="' + val + '"><span>--' + k.replace(/_/g, '-') + '</span><code>' + val + '</code>';
    const inp = item.querySelector('input');
    inp.addEventListener('input', (e) => {
      dir.tokens[k] = e.target.value;
      item.querySelector('code').textContent = e.target.value;
      renderDirections();
    });
    bar.appendChild(item);
  });
}

function renderInteractions() {
  const host = document.getElementById('interaction-chips');
  host.innerHTML = '';
  const selected = new Set(state.visual_strategy.interactions || []);
  INTERACTION_DEFS.forEach((def) => {
    const lbl = document.createElement('label');
    lbl.className = 'chip' + (selected.has(def.id) ? ' on' : '');
    lbl.innerHTML = '<input type="checkbox"' + (selected.has(def.id) ? ' checked' : '') + '><span>' + def.label + '</span>';
    lbl.querySelector('input').addEventListener('change', (e) => {
      if (e.target.checked) selected.add(def.id); else selected.delete(def.id);
      state.visual_strategy.interactions = [...selected];
      lbl.classList.toggle('on', e.target.checked);
    });
    host.appendChild(lbl);
  });
}

function renderPlan() {
  document.getElementById('slide-count').textContent = state.slides.length;
  const board = document.getElementById('plan-board');
  const tableWrap = document.getElementById('plan-table-wrap');
  const body = document.getElementById('plan-body');
  document.getElementById('view-board').classList.toggle('active', planViewMode === 'board');
  document.getElementById('view-table').classList.toggle('active', planViewMode === 'table');
  board.style.display = planViewMode === 'board' ? 'grid' : 'none';
  tableWrap.style.display = planViewMode === 'table' ? 'block' : 'none';

  board.innerHTML = '';
  body.innerHTML = '';

  state.slides.forEach((s, idx) => {
    if (!s.layout) s.layout = idx === 0 ? 'cover' : (s.image ? 'annotated-image' : 'split-hero');
    const previewHtml = s.image
      ? '<img src="/' + escapeAttr(s.image) + '" alt="slide image"><span class="wire-badge">' + escapeAttr(s.layout) + '</span>'
      : layoutWireframeSvg(s.layout) + '<span class="wire-badge">' + escapeAttr(s.layout) + '</span>';

    if (planViewMode === 'board') {
      const card = document.createElement('div');
      card.className = 'slide-card';
      card.innerHTML = \`
        <div class="slide-card-head">
          <span class="slide-no">SLIDE \${String(idx + 1).padStart(2, '0')}</span>
          <div class="slide-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-act="up" title="위로 이동">▲</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="down" title="아래로 이동">▼</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="dup" title="슬라이드 복제">복제</button>
            <button type="button" class="btn btn-danger btn-sm" data-act="del" title="삭제">삭제</button>
          </div>
        </div>
        <div class="wire-box">\${previewHtml}</div>
        <input type="text" data-f="title" placeholder="슬라이드 주장 제목">
        <div class="plan-mini-grid">
          <select data-f="rhythm">
            <option value="anchor"\${s.rhythm === 'anchor' ? ' selected' : ''}>anchor</option>
            <option value="dense"\${s.rhythm === 'dense' ? ' selected' : ''}>dense</option>
            <option value="breathing"\${s.rhythm === 'breathing' ? ' selected' : ''}>breathing</option>
          </select>
          <select data-f="layout">\${layoutOptionsHtml(s.layout)}</select>
        </div>
        <div class="img-row">
          <select data-f="image">\${imageOptionsHtml(s.image || '')}</select>
          <label class="upload-lbl">이미지 첨부<input type="file" accept="image/*" data-act="upload"></label>
        </div>
        <textarea data-f="annotations_plan" placeholder="이미지 위 SVG 도형·캡션 계획 (예: 1. 상단 메뉴 박스 - '대시보드 진입점' / 2. 우측 화살표 - '승인 버튼')"></textarea>
        <input type="text" data-f="interactive" placeholder="인터랙션 (예: image_callout, stepper)">\`;
      card.querySelector('[data-f="title"]').value = s.title || '';
      card.querySelector('[data-f="annotations_plan"]').value = s.annotations_plan || '';
      card.querySelector('[data-f="interactive"]').value = s.interactive || '';
      card.querySelectorAll('[data-f]').forEach((el) => {
        el.addEventListener('input', () => {
          s[el.dataset.f] = el.value;
          if (el.dataset.f === 'layout' || el.dataset.f === 'image') {
            if (el.dataset.f === 'image' && el.value && s.layout !== 'annotated-image') {
              s.layout = 'annotated-image';
            }
            renderPlan();
          }
        });
      });
      card.querySelector('[data-act="up"]').addEventListener('click', () => moveSlide(idx, -1));
      card.querySelector('[data-act="down"]').addEventListener('click', () => moveSlide(idx, 1));
      card.querySelector('[data-act="dup"]').addEventListener('click', () => duplicateSlide(idx));
      card.querySelector('[data-act="del"]').addEventListener('click', () => { state.slides.splice(idx, 1); renderPlan(); });
      card.querySelector('[data-act="upload"]').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const savedPath = await uploadImageFile(f);
          s.image = savedPath;
          s.layout = 'annotated-image';
          renderPlan();
        } catch (err) {
          alert('이미지 업로드 실패: ' + err.message);
        }
      });
      board.appendChild(card);
    } else {
      const tr = document.createElement('tr');
      tr.innerHTML = \`
        <td style="font-weight:700;color:var(--ui-accent)">\${String(idx + 1).padStart(2, '0')}</td>
        <td>
          <select data-f="rhythm">
            <option value="anchor"\${s.rhythm === 'anchor' ? ' selected' : ''}>anchor</option>
            <option value="dense"\${s.rhythm === 'dense' ? ' selected' : ''}>dense</option>
            <option value="breathing"\${s.rhythm === 'breathing' ? ' selected' : ''}>breathing</option>
          </select>
        </td>
        <td><select data-f="layout">\${layoutOptionsHtml(s.layout)}</select></td>
        <td><input type="text" data-f="title" value=""></td>
        <td>
          <div class="img-row">
            <select data-f="image">\${imageOptionsHtml(s.image || '')}</select>
            <label class="upload-lbl">첨부<input type="file" accept="image/*" data-act="upload"></label>
          </div>
        </td>
        <td><input type="text" data-f="annotations_plan" placeholder="도형·캡션 계획"></td>
        <td><input type="text" data-f="interactive" value=""></td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-act="up">▲</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="down">▼</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="dup">복제</button>
            <button type="button" class="btn btn-danger btn-sm" data-act="del">✕</button>
          </div>
        </td>\`;
      tr.querySelector('[data-f="title"]').value = s.title || '';
      tr.querySelector('[data-f="annotations_plan"]').value = s.annotations_plan || '';
      tr.querySelector('[data-f="interactive"]').value = s.interactive || '';
      tr.querySelectorAll('[data-f]').forEach((el) => {
        el.addEventListener('input', () => { s[el.dataset.f] = el.value; });
      });
      tr.querySelector('[data-act="up"]').addEventListener('click', () => moveSlide(idx, -1));
      tr.querySelector('[data-act="down"]').addEventListener('click', () => moveSlide(idx, 1));
      tr.querySelector('[data-act="dup"]').addEventListener('click', () => duplicateSlide(idx));
      tr.querySelector('[data-act="del"]').addEventListener('click', () => { state.slides.splice(idx, 1); renderPlan(); });
      tr.querySelector('[data-act="upload"]').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const savedPath = await uploadImageFile(f);
          s.image = savedPath;
          s.layout = 'annotated-image';
          renderPlan();
        } catch (err) {
          alert('이미지 업로드 실패: ' + err.message);
        }
      });
      body.appendChild(tr);
    }
  });
}

function renderMechanics() {
  const host = document.getElementById('mechanics-chips');
  host.innerHTML = '';
  const selected = new Set(state.production_mechanics || ['speaker_notes', 'pptx_export']);
  MECHANICS_DEFS.forEach((def) => {
    const lbl = document.createElement('label');
    lbl.className = 'chip' + (selected.has(def.id) ? ' on' : '');
    lbl.innerHTML = '<input type="checkbox"' + (selected.has(def.id) ? ' checked' : '') + '><span>' + def.label + '</span>';
    lbl.querySelector('input').addEventListener('change', (e) => {
      if (e.target.checked) selected.add(def.id); else selected.delete(def.id);
      state.production_mechanics = [...selected];
      lbl.classList.toggle('on', e.target.checked);
    });
    host.appendChild(lbl);
  });
}

function updateTemplateBadge() {
  const badge = document.getElementById('tpl-applied-badge');
  if (!badge) return;
  const val = document.getElementById('c-template').value;
  if (!val) { badge.style.display = 'none'; badge.textContent = ''; return; }
  const tpl = localTemplates.find((t) => (t.kind + ':' + t.id) === val);
  if (tpl) {
    badge.style.display = 'block';
    badge.textContent = '회사 양식 적용됨: ' + (tpl.title || tpl.id) + ' (' + (tpl.source_type || 'html').toUpperCase() + ' · 로고·헤더·토큰 고정)';
  } else {
    badge.style.display = 'none';
  }
}

function renderTemplatesDropdown() {
  const sel = document.getElementById('c-template');
  sel.innerHTML = '<option value="">자유 디자인 (선택 시안 적용)</option>';
  localTemplates.forEach((t) => {
    const opt = document.createElement('option');
    opt.value = t.kind + ':' + t.id;
    const tag = t.source_type ? ' · ' + String(t.source_type).toUpperCase() : '';
    opt.textContent = '[' + t.kind + tag + '] ' + (t.title || t.id) + ' (' + (t.canvas?.w || 1280) + 'x' + (t.canvas?.h || 720) + ')';
    sel.appendChild(opt);
  });
  sel.value = state.template_id || '';
  updateTemplateBadge();
  sel.onchange = () => {
    state.template_id = sel.value;
    updateTemplateBadge();
    if (!sel.value) return;
    const tpl = localTemplates.find((t) => (t.kind + ':' + t.id) === sel.value);
    const chosen = state.directions.find((d) => d.id === state.selected_direction_id) || state.directions[0];
    if (tpl?.tokens && chosen) {
      chosen.tokens = chosen.tokens || {};
      const map = { '--bg': 'bg', '--surface': 'surface', '--primary': 'primary', '--primary-soft': 'primary_soft', '--accent': 'accent', '--accent-2': 'accent_2', '--text': 'text', '--muted': 'muted', '--divider': 'divider' };
      Object.entries(tpl.tokens).forEach(([k, v]) => {
        const nk = map[k] || k.replace(/^--/, '').replace(/-/g, '_');
        if (typeof v === 'string' && v.startsWith('#')) chosen.tokens[nk] = v;
      });
      renderDirections();
      renderTokens();
    }
  };
}

function syncContractInputs() {
  const c = state.contract;
  document.getElementById('c-audience').value = c.audience || '';
  document.getElementById('c-core').value = c.core_message || '';
  document.getElementById('c-intent').value = c.intent || '';
  document.getElementById('c-outcome').value = c.outcome || '';
  document.getElementById('c-delivery').value = c.delivery || '';
  document.getElementById('c-afterlife').value = c.afterlife || '';
  document.getElementById('c-canvas').value = state.canvas_format || 'ppt169';
  document.getElementById('c-reading').value = c.reading_mode || 'balanced';
  document.getElementById('c-image-mode').value = state.visual_strategy.image_mode || 'hybrid';
  document.getElementById('c-pptx-master').value = state.pptx_master || '';
  document.getElementById('c-notes').value = state.user_notes || '';
}

function collectState() {
  state.contract.audience = document.getElementById('c-audience').value.trim();
  state.contract.core_message = document.getElementById('c-core').value.trim();
  state.contract.intent = document.getElementById('c-intent').value.trim();
  state.contract.outcome = document.getElementById('c-outcome').value.trim();
  state.contract.delivery = document.getElementById('c-delivery').value.trim();
  state.contract.afterlife = document.getElementById('c-afterlife').value.trim();
  state.contract.reading_mode = document.getElementById('c-reading').value;
  state.canvas_format = document.getElementById('c-canvas').value;
  state.template_id = document.getElementById('c-template').value;
  state.pptx_master = document.getElementById('c-pptx-master').value.trim();
  state.visual_strategy.image_mode = document.getElementById('c-image-mode').value;
  state.user_notes = document.getElementById('c-notes').value.trim();
  const chosen = state.directions.find((d) => d.id === state.selected_direction_id) || state.directions[0];
  const tplMatch = state.template_id ? localTemplates.find((t) => (t.kind + ':' + t.id) === state.template_id) : null;
  return {
    confirmed: true,
    confirmed_at: new Date().toISOString(),
    title: state.title,
    canvas_format: state.canvas_format,
    template_id: state.template_id || null,
    template_tokens: tplMatch?.tokens || null,
    pptx_master: state.pptx_master || null,
    stack: state.stack,
    contract: state.contract,
    visual_strategy: state.visual_strategy,
    production_mechanics: state.production_mechanics || ['speaker_notes', 'pptx_export'],
    selected_direction: chosen,
    slides: state.slides.map((s, idx) => ({
      ...s,
      no: idx + 1,
      layout: s.layout || 'split-hero',
      image: s.image || '',
      annotations_plan: s.annotations_plan || ''
    })),
    user_notes: state.user_notes
  };
}

async function submitConfirm() {
  const payload = collectState();
  const status = document.getElementById('status');
  status.className = 'status';
  status.textContent = '확정 내용을 저장하는 중...';
  const res = await fetch('/api/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    status.className = 'status ok';
    status.textContent = '확정 결과가 confirm_ui/result.json에 저장되었습니다! 에이전트 세션(--wait) 중이면 자동 생성이 시작되며, 터미널에서 단독 실행한 경우 채팅에서 "확정 결과대로 HTML 생성해줘"라고 알려주세요.';
  } else {
    status.textContent = '저장 실패: ' + (await res.text());
  }
}

document.getElementById('btn-confirm').addEventListener('click', submitConfirm);
document.getElementById('btn-confirm-top').addEventListener('click', submitConfirm);
document.getElementById('btn-reset').addEventListener('click', () => {
  state = structuredClone(initialProposal);
  renderAll();
});
document.getElementById('view-board').addEventListener('click', () => { planViewMode = 'board'; renderPlan(); });
document.getElementById('view-table').addEventListener('click', () => { planViewMode = 'table'; renderPlan(); });
document.getElementById('btn-add-slide').addEventListener('click', () => {
  state.slides.push({ no: state.slides.length + 1, rhythm: 'dense', layout: 'annotated-image', title: '새 슬라이드 주장 제목', move: '', form: '', image: '', annotations_plan: '', interactive: 'image_callout' });
  renderPlan();
});
window.addEventListener('resize', scaleIframes);

function renderAll() {
  document.getElementById('deck-title').textContent = state.title || '기획 및 디자인 시안 확정';
  document.getElementById('stack-badge').textContent = state.stack?.primary || '1 Standard';
  if (!state.selected_direction_id) {
    const rec = state.directions.find((d) => d.recommended) || state.directions[0];
    state.selected_direction_id = rec ? rec.id : null;
  }
  renderDirections();
  renderTokens();
  renderTemplatesDropdown();
  syncContractInputs();
  renderInteractions();
  renderMechanics();
  renderPlan();
}

Promise.all([
  fetch('/api/proposal').then((r) => r.json()),
  fetch('/api/templates').then((r) => r.json()).catch(() => []),
  fetch('/api/images').then((r) => r.json()).catch(() => ({ images: [] }))
]).then(([data, tpls, imgs]) => {
  localTemplates = Array.isArray(tpls) ? tpls : [];
  projectImages = Array.isArray(imgs?.images) ? imgs.images : [];
  initialProposal = data;
  state = structuredClone(data);
  state.contract = state.contract || {};
  state.visual_strategy = state.visual_strategy || { image_mode: 'hybrid', interactions: ['presenter_pro', 'stepper', 'toggle', 'svg_motion', 'pptx_safe'] };
  state.production_mechanics = state.production_mechanics || ['speaker_notes', 'pptx_export'];
  state.directions = state.directions || [];
  state.slides = state.slides || [];
  renderAll();
});
</script>
</body>
</html>`;

let lastActivity = Date.now();
const touch = () => { lastActivity = Date.now(); };

const server = http.createServer((req, res) => {
  touch();
  const u = new URL(req.url, `http://127.0.0.1:${port}`);
  if (req.method === 'GET' && u.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'ppt-style-html-confirm-ui', project: projectDir, pid: process.pid, port }));
    return;
  }
  if (req.method === 'GET' && u.pathname === '/api/templates') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(listLocalTemplates()));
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
  if (req.method === 'GET' && u.pathname.startsWith('/images/')) {
    const imgRoot = path.resolve(projectDir, 'images');
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const full = path.resolve(projectDir, rel);
    if (full.startsWith(imgRoot) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': IMAGE_MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end('Image not found');
    return;
  }
  if (req.method === 'GET' && u.pathname === '/api/proposal') {
    const data = readJsonSafe(proposalPath);
    if (!data) { res.writeHead(404); res.end('proposal.json not found'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/confirm') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        parsed.proposal_digest = proposalDigest();
        fs.mkdirSync(uiDir, { recursive: true });
        fs.writeFileSync(resultPath, JSON.stringify(parsed, null, 2), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, resultPath }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end(String(e.message));
      }
    });
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/shutdown') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    setTimeout(() => { cleanup(); process.exit(0); }, 100);
    return;
  }
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderUiHtml());
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const cleanup = () => {
  try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
};

process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('SIGTERM', () => { cleanup(); process.exit(0); });

if (idleTimeoutSec > 0) {
  setInterval(() => {
    if (Date.now() - lastActivity > idleTimeoutSec * 1000) {
      cleanup();
      process.exit(0);
    }
  }, 5000).unref();
}

server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(uiDir, { recursive: true });
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, port, url: `http://127.0.0.1:${port}`, started_at: new Date().toISOString() }, null, 2), 'utf8');
  const url = `http://127.0.0.1:${port}`;
  console.log(`confirm-ui listening: ${url}`);
  openBrowser(url);
});
