#!/usr/bin/env node
// Narration Audio, Synchronized Subtitles (SRT), Auto-Play Manifest, and Video Export (MP4)
// for ppt-style-html — bringing full ppt-master narration & video parity to HTML decks!
//
// Bridges ppt-style-html decks to ppt-master's notes_to_audio.py (Edge TTS default, plus
// ElevenLabs, MiniMax, Qwen, CosyVoice, OpenAI) and supports MP4 video rendering via ffmpeg
// (directly from HTML renders + audio) or Windows PowerPoint (powerpoint_video.py).
//
// Usage:
//   node narrate-deck.mjs <deck.html> --list-voices [--locale ko-KR] [--provider edge]
//   node narrate-deck.mjs <deck.html> [--provider edge] [--voice ko-KR-SunHiNeural] [--rate +0%] [--video out.mp4]
//   node narrate-deck.mjs <deck.html> --check

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const getOpt = (f, def = null) => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};

const findPython = () => {
  for (const bin of ['python', 'python3']) {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  return null;
};

const findPptMasterScripts = () => {
  const candidates = [
    path.resolve(__dirname, '../../../skills/ppt-master/scripts'),
    path.resolve(__dirname, '../../../../skills/ppt-master/scripts'),
    'C:/claude-api/ppt-master/skills/ppt-master/scripts',
  ];
  return candidates.find((p) => fs.existsSync(path.join(p, 'notes_to_audio.py'))) || null;
};

const hasFfmpeg = () => spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;

if (hasFlag('--check')) {
  const py = findPython();
  const pmScripts = findPptMasterScripts();
  const ffmpegOk = hasFfmpeg();
  let edgeTtsOk = false;
  if (py) {
    edgeTtsOk = spawnSync(py, ['-c', 'import edge_tts'], { encoding: 'utf8' }).status === 0;
  }
  console.log(JSON.stringify({
    python: py,
    ppt_master_scripts: pmScripts,
    edge_tts: edgeTtsOk,
    ffmpeg: ffmpegOk,
    powerpoint_video_py: pmScripts ? fs.existsSync(path.join(pmScripts, 'powerpoint_video.py')) : false,
  }, null, 2));
  process.exit(0);
}

const py = findPython();
const pmScripts = findPptMasterScripts();
if (!py || !pmScripts) {
  console.error('narrate-deck: requires python and skills/ppt-master/scripts/notes_to_audio.py');
  process.exit(1);
}

const notesToAudioPy = path.join(pmScripts, 'notes_to_audio.py');

if (hasFlag('--list-voices')) {
  const provider = getOpt('--provider', 'edge');
  const locale = getOpt('--locale', 'ko-KR');
  const cmdArgs = [notesToAudioPy, '--list-voices'];
  if (provider !== 'edge') cmdArgs.push('--provider', provider);
  else cmdArgs.push('--locale', locale);
  const r = spawnSync(py, cmdArgs, { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const deckArg = args.find((a, i) => !a.startsWith('--') && !['--provider', '--voice', '--voice-id', '--rate', '--locale', '--video'].includes(args[i - 1]));
if (!deckArg || !fs.existsSync(deckArg)) {
  console.error('Usage: node narrate-deck.mjs <deck.html> [--provider edge] [--voice ko-KR-SunHiNeural] [--rate +0%] [--video out.mp4]');
  process.exit(2);
}

const deckPath = path.resolve(deckArg);
const projectDir = path.dirname(deckPath);
const notesDir = path.join(projectDir, 'notes');
const audioDir = path.join(projectDir, 'audio');
fs.mkdirSync(audioDir, { recursive: true });

// Step 1: Extract <aside class="notes"> into projectDir/notes/slide_NN.md via deck-ops.mjs
const extractOut = execFileSync(process.execPath, [path.join(__dirname, 'deck-ops.mjs'), 'extract-notes', deckPath, notesDir], { encoding: 'utf8' });
const extracted = JSON.parse(extractOut);
const emptySlides = extracted.files.filter((f) => f.empty).map((f) => f.slide);
if (emptySlides.length > 0) {
  console.error(`narrate-deck: slides missing <aside class="notes">: ${emptySlides.join(', ')}`);
  process.exit(2);
}

// Step 2: Run notes_to_audio.py
const provider = getOpt('--provider', 'edge');
const voice = getOpt('--voice', 'ko-KR-SunHiNeural');
const voiceId = getOpt('--voice-id', null);
const rate = getOpt('--rate', '+0%');

const ttsArgs = [notesToAudioPy, projectDir];
if (provider !== 'edge') {
  ttsArgs.push('--provider', provider);
  if (voiceId) ttsArgs.push('--voice-id', voiceId);
} else {
  ttsArgs.push('--voice', voice, `--rate=${rate}`);
}
const ttsRun = spawnSync(py, ttsArgs, { stdio: 'inherit' });
if (ttsRun.status !== 0) process.exit(ttsRun.status ?? 1);

// Step 3: Build web-playable audio/manifest.json for Pro Presenter (?present&autoplay=1)
const manifest = {
  generated_at: new Date().toISOString(),
  provider,
  voice: voiceId || voice,
  rate,
  slides: extracted.files.map((f) => {
    const stem = path.basename(f.file, '.md');
    const mp3 = path.join(audioDir, `${stem}.mp3`);
    const wav = path.join(audioDir, `${stem}.wav`);
    const srt = path.join(audioDir, `${stem}.srt`);
    const audioFile = fs.existsSync(mp3) ? `audio/${stem}.mp3` : (fs.existsSync(wav) ? `audio/${stem}.wav` : null);
    return {
      slide: f.slide,
      audio: audioFile,
      srt: fs.existsSync(srt) ? `audio/${stem}.srt` : null,
    };
  }),
};
fs.writeFileSync(path.join(audioDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
console.log(`narrate-deck: wrote ${path.join(audioDir, 'manifest.json')} (${manifest.slides.length} slides)`);

// Step 4: Optional MP4 video export via ffmpeg (slide PNGs + per-slide narration audio)
const videoOut = getOpt('--video', null);
if (videoOut) {
  if (!hasFfmpeg()) {
    console.error('narrate-deck: --video requires ffmpeg on PATH');
    process.exit(1);
  }
  const pngDir = path.join(projectDir, 'check');
  if (!fs.existsSync(path.join(pngDir, 'slide-01.png'))) {
    execFileSync(process.execPath, [path.join(__dirname, 'check-starter.mjs'), deckPath, pngDir], { stdio: 'inherit' });
  }
  const segDir = path.join(audioDir, '_video_segs');
  fs.mkdirSync(segDir, { recursive: true });
  const concatLines = [];
  for (const s of manifest.slides) {
    const img = path.join(pngDir, `slide-${String(s.slide).padStart(2, '0')}.png`);
    const aud = s.audio ? path.join(projectDir, s.audio) : null;
    const seg = path.join(segDir, `seg-${String(s.slide).padStart(2, '0')}.mp4`);
    if (!fs.existsSync(img) || !aud || !fs.existsSync(aud)) continue;
    const r = spawnSync('ffmpeg', [
      '-y', '-loop', '1', '-i', img, '-i', aud,
      '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-shortest', seg,
    ], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status ?? 1);
    concatLines.push(`file '${seg.replace(/\\/g, '/')}'`);
  }
  const listFile = path.join(segDir, 'concat.txt');
  fs.writeFileSync(listFile, concatLines.join('\n'), 'utf8');
  const outMp4 = path.resolve(projectDir, videoOut);
  const merge = spawnSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outMp4], { stdio: 'inherit' });
  if (merge.status !== 0) process.exit(merge.status ?? 1);
  console.log(`narrate-deck: exported video ${outMp4}`);
}
