// V19.6.1 — Rendu HORS LIGNE des extraits d'écoute de la musique d'ARKEN (docs/assets/musique-*.mp3).
// Joue la MÊME partition que le jeu (src/presentation/music-score.js) avec les mêmes timbres, filtres et réverbération que
// le moteur Web Audio (sound-engine.js), en JavaScript pur, puis encode en MP3 avec ffmpeg (s'il est installé ; sinon WAV).
// Usage : node scripts/render-music.mjs [secondes=80] [graine=arken]
// Le jeu, lui, n'utilise AUCUN fichier audio : ces extraits ne servent qu'à écouter la musique hors du jeu.

import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICES, REVERB, createComposer, midiToHz, reverbImpulse } from '../src/presentation/music-score.js';
import { MUSIC_GAIN } from '../src/presentation/sound-engine.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SR = 44100, SECONDS = Number(process.argv[2]) || 80, SEED = process.argv[3] || 'arken';

// Biquad passe-bas (formules RBJ, comme BiquadFilterNode : Q = 1 dB par défaut).
function lowpass(x, freq) {
  const Q = 10 ** (1 / 20), w = 2 * Math.PI * freq / SR, a = Math.sin(w) / (2 * Q), c = Math.cos(w), a0 = 1 + a;
  const b0 = (1 - c) / 2 / a0, b1 = (1 - c) / a0, b2 = b0, a1 = -2 * c / a0, a2 = (1 - a) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
const wave = (type, ph) => { const p = ph - Math.floor(ph); return type === 'sine' ? Math.sin(2 * Math.PI * p) : type === 'triangle' ? 1 - 4 * Math.abs(p - .5) : type === 'sawtooth' ? 2 * p - 1 : (p < .5 ? 1 : -1); };

/** Même note que scheduleNote() du moteur : oscillateurs → gain (enveloppe) → passe-bas de la voix. */
function renderNote(out, t0, note, beatS) {
  const V = VOICES[note.voice]; if (!V) return;
  const f = midiToHz(note.midi), d = Math.max(.05, note.dur * beatS), peak = V.gain * (note.v ?? 1);
  let holdEnd, end;
  if (V.decay) { holdEnd = t0 + V.attack; end = holdEnd + V.decay; } else { const a = Math.min(V.attack, d * .6); holdEnd = t0 + Math.max(a, d); end = holdEnd + V.release; }
  const attackEnd = t0 + (V.decay ? V.attack : Math.min(V.attack, d * .6));
  const i0 = Math.floor(t0 * SR), n = Math.ceil((end - t0) * SR) + 1, buf = new Float64Array(n);
  for (const [type, cents] of V.waves) {
    let ph = 0; const base = f * 2 ** (cents / 1200);
    for (let k = 0; k < n; k++) {
      const t = k / SR; let fr = base;
      if (V.drop) fr = base * V.drop ** Math.min(1, t / V.decay);
      if (V.vibrato) fr += f * .004 * Math.sin(2 * Math.PI * V.vibrato * t);
      ph += fr / SR; buf[k] += wave(type, ph);
    }
  }
  for (let k = 0; k < n; k++) {
    const t = t0 + k / SR; let g;
    if (t < attackEnd) g = .0001 + (peak - .0001) * (t - t0) / Math.max(1e-6, attackEnd - t0);
    else if (t < holdEnd) g = peak;
    else g = peak * (.0001 / peak) ** Math.min(1, (t - holdEnd) / Math.max(1e-6, end - holdEnd));
    buf[k] *= g;
  }
  lowpass(buf, V.filter);
  for (let k = 0; k < n && i0 + k < out.length; k++) out[i0 + k] += buf[k];
}

// FFT radix-2 (convolution de la réverbération par recouvrement-addition).
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = 2 * Math.PI / len * (inv ? -1 : 1), wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) {
      const a = i + j, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function convolve(x, h) {
  const N = 1 << Math.ceil(Math.log2(h.length * 2)), L = N - h.length + 1, out = new Float64Array(x.length + h.length);
  const hr = new Float64Array(N), hi = new Float64Array(N); hr.set(h); fft(hr, hi, false);
  for (let s = 0; s < x.length; s += L) {
    const re = new Float64Array(N), im = new Float64Array(N); re.set(x.subarray(s, Math.min(x.length, s + L)));
    fft(re, im, false);
    for (let i = 0; i < N; i++) { const r = re[i] * hr[i] - im[i] * hi[i]; im[i] = re[i] * hi[i] + im[i] * hr[i]; re[i] = r; }
    fft(re, im, true);
    for (let i = 0; i < N && s + i < out.length; i++) out[s + i] += re[i];
  }
  return out;
}

function render(mood) {
  const total = Math.floor(SECONDS * SR), dry = new Float64Array(total + SR * 6), composer = createComposer(SEED), plan = [];
  let t = .1;
  while (t < SECONDS) {
    const sec = composer.next(mood); plan.push(sec.id + (sec.variant ? '2' : '1'));
    for (const bar of sec.bars) { for (const note of bar.notes) renderNote(dry, t + note.at * sec.beatS, note, sec.beatS); t += 4 * sec.beatS; if (t >= SECONDS) break; }
  }
  lowpass(dry, REVERB.master);
  // Réverbération : ConvolverNode normalisé comme Chromium (1/RMS × 0,00125), réponse stéréo.
  const irs = [0, 1].map(ch => reverbImpulse(SR, ch)); let power = 0;
  for (const ir of irs) for (const v of ir) power += v * v;
  const scale = .00125 / Math.max(.000125, Math.sqrt(power / (2 * irs[0].length)));
  const ch = irs.map(ir => { const h = Float64Array.from(ir, v => v * scale); const wet = convolve(dry, h); return Float64Array.from({ length: total }, (_, i) => (dry[i] + REVERB.wet * wet[i]) * MUSIC_GAIN); });
  // Fondu d'entrée (comme dans le jeu) et de sortie (fin de l'extrait).
  for (let i = 0; i < total; i++) { const g = Math.min(1, i / (4 * SR), (total - i) / (4 * SR)); ch[0][i] *= g; ch[1][i] *= g; }
  let peak = 0, sq = 0; for (let i = 0; i < total; i++) { peak = Math.max(peak, Math.abs(ch[0][i]), Math.abs(ch[1][i])); sq += ch[0][i] ** 2; }
  return { ch, total, plan, peak, rms: Math.sqrt(sq / total) };
}

function wav(path, ch, total, gain) {
  const b = Buffer.alloc(44 + total * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + total * 4, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(total * 4, 40);
  for (let i = 0; i < total; i++) for (let c = 0; c < 2; c++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(ch[c][i] * gain * 32767))), 44 + i * 4 + c * 2);
  writeFileSync(path, b);
}

mkdirSync(join(root, 'docs/assets'), { recursive: true });
for (const [mood, name] of [['peace', 'paix'], ['war', 'guerre']]) {
  const r = render(mood), db = x => (20 * Math.log10(x)).toFixed(1);
  // Dans le jeu : niveau réel (bas). Pour l'écoute sur téléphone, l'extrait est remonté à -3 dB de crête.
  console.log(`${name} : sections ${r.plan.join(' → ')} ; niveau dans le jeu : crête ${db(r.peak)} dBFS, RMS ${db(r.rms)} dBFS`);
  const tmp = join(root, `docs/assets/musique-${name}.wav`), mp3 = join(root, `docs/assets/musique-${name}.mp3`);
  wav(tmp, r.ch, r.total, .7 / r.peak); // marge : le MP3 dépasse un peu la crête du WAV
  try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-codec:a', 'libmp3lame', '-b:a', '128k', mp3]); rmSync(tmp); console.log(` → ${mp3}`); }
  catch { console.log(` → ${tmp} (ffmpeg absent : WAV gardé)`); }
}
