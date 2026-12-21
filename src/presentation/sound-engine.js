// V15.2 — Sons et mélodie synthétisés par Web Audio : aucun fichier audio, aucune dépendance. Module sans DOM : ce dont il
// a besoin (classe AudioContext, réglages, visibilité) lui est fourni, ce qui permet de le tester sous Node.
// V19.6.1 — La boucle de trois notes est remplacée par une vraie musique d'ambiance ORIGINALE (music-score.js) : nappe, basse,
// flûte, harpe, réverbération, sections enchaînées au hasard, ambiance « guerre » pendant une bataille du joueur, fondus.
//
// Règles : rien n'est créé avant un geste du joueur ; aucune méthode ne lève d'erreur, même si Web Audio est absent, cassé ou
// suspendu ; en arrière-plan tout se coupe (la musique ne s'accumule pas) ; un son demandé sans contexte actif est abandonné.

import { VOICES, REVERB, createComposer, midiToHz, reverbImpulse } from './music-score.js';

const n = (f, at, d, type = 'triangle', v = .1, to = null) => ({ f, at, d, type, v, to });
const noise = (at, d, v, freq) => ({ noise: true, at, d, v, freq });
export const SOUNDS = Object.freeze({
  button: [n(660, 0, .05, 'sine', .035)],
  order: [n(392, 0, .08, 'triangle', .07), n(587, .07, .12, 'triangle', .07)],
  turn: [n(196, 0, .28, 'sine', .08, 294), n(392, .1, .22, 'sine', .035)],
  battle: [noise(0, .22, .2, 900), n(92, 0, .28, 'sawtooth', .09, 48), noise(.16, .18, .13, 1600)],
  conquest: [n(294, 0, .14, 'triangle', .11), n(392, .12, .14, 'triangle', .11), n(587, .24, .38, 'triangle', .12), n(294, .24, .38, 'sine', .07)],
  betrayal: [n(466, 0, .3, 'sawtooth', .05, 440), n(311, .02, .55, 'sawtooth', .06, 277), n(78, .1, .6, 'sine', .12)],
  victory: [n(294, 0, .18), n(392, .16, .18), n(494, .32, .18), n(587, .48, .7, 'triangle', .13), n(392, .48, .7, 'sine', .08), n(196, .48, .9, 'sine', .08)],
  defeat: [n(294, 0, .34, 'sine', .1), n(277, .3, .34, 'sine', .1), n(233, .6, .4, 'sine', .1), n(147, .9, 1, 'triangle', .11, 110)]
});
/** V19.6.1 : ancienne boucle de 3 notes retirée ; gardé vide pour les anciens imports. La musique est dans music-score.js. */
export const MELODY = Object.freeze([]);
export const MUSIC_GAIN = .3;
const LOOKAHEAD_S = 1.5, TICK_MS = 500, MAX_VOICES = 16, MAX_MUSIC_VOICES = 64, FADE_IN_S = 4, FADE_OUT_S = 1.5;

/** Joue une note de la partition (timbre de VOICES) dans le graphe Web Audio. Renvoie les nœuds créés. */
export function scheduleNote(c, dest, t0, note, beatS) {
  const V = VOICES[note.voice]; if (!V) return [];
  const f = midiToHz(note.midi), d = Math.max(.05, note.dur * beatS), peak = V.gain * (note.v ?? 1);
  const g = c.createGain(), nodes = [g];
  g.gain.setValueAtTime(.0001, t0);
  let end;
  if (V.decay) { // pincé / frappé : attaque brève puis extinction naturelle
    g.gain.linearRampToValueAtTime(peak, t0 + V.attack); end = t0 + V.attack + V.decay; g.gain.exponentialRampToValueAtTime(.0001, end);
  } else { // tenu : attaque douce, maintien, relâchement doux
    const a = Math.min(V.attack, d * .6); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.setValueAtTime(peak, t0 + Math.max(a, d));
    end = t0 + Math.max(a, d) + V.release; g.gain.exponentialRampToValueAtTime(.0001, end);
  }
  let out = g;
  try { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = V.filter; g.connect(fl); out = fl; nodes.push(fl); } catch {}
  out.connect(dest);
  for (const [type, cents] of V.waves) {
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f * 2 ** (cents / 1200), t0);
    if (V.drop) o.frequency.exponentialRampToValueAtTime(f * V.drop, t0 + V.decay);
    if (V.vibrato) { try { const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = V.vibrato; lg.gain.value = f * .004; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t0); lfo.stop(end + .05); nodes.push(lfo, lg); } catch {} }
    o.connect(g); o.start(t0); o.stop(end + .05); nodes.unshift(o);
  }
  return nodes;
}

export function createSoundEngine({ getContextClass, settings, isHidden = () => false, mood = () => 'peace', seed = Date.now(), later = (f, ms) => { const id = setTimeout(f, ms); id?.unref?.(); return id; }, setTimer = (f, ms) => setInterval(f, ms), clearTimer = id => clearInterval(id) }) {
  let ctx = null, broken = false, unlocked = false, held = false, voices = 0, musicVoices = 0, musicBus = null, musicIn = null, timer = null, nextAt = 0, noiseBuffer = null;
  let composer = null, section = null, barIndex = 0, currentMood = 'peace', reverb = null; // reverb : { c, ir } en cache par contexte
  const safe = (f, fallback) => { try { return f(); } catch { return fallback; } };
  const quiet = promise => { try { promise?.catch?.(() => {}); } catch {} };
  const setting = key => safe(() => Boolean(settings()?.[key]), false);
  const running = () => Boolean(ctx && ctx.state === 'running');

  function context() {
    if (ctx || broken || !unlocked) return ctx;
    try {
      const Ctor = getContextClass();
      if (Ctor) ctx = new Ctor(); else broken = true;
    } catch { broken = true; }
    return ctx;
  }

  function tone(c, dest, t0, { f, d, type, v, to, attack = .015 }) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + d);
    g.gain.setValueAtTime(.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + Math.min(attack, d / 3)); g.gain.exponentialRampToValueAtTime(.0001, t0 + d);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + d + .02);
    return [o, g];
  }
  function burst(c, dest, t0, { d, v, freq }) {
    if (!noiseBuffer) {
      // Bruit figé par une petite suite arithmétique : pas de hasard, et le même souffle à chaque fois.
      noiseBuffer = c.createBuffer(1, Math.floor(c.sampleRate * .5), c.sampleRate);
      const data = noiseBuffer.getChannelData(0); let x = 12345;
      for (let i = 0; i < data.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; data[i] = x / 0x3fffffff - 1; }
    }
    const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = noiseBuffer; fl.type = 'bandpass'; fl.frequency.value = freq; g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(.0001, t0 + d);
    s.connect(fl); fl.connect(g); g.connect(dest); s.start(t0); s.stop(t0 + d + .02);
    return [s, fl, g];
  }
  const release = (first, nodes) => { first.onended = () => { voices--; safe(() => nodes.forEach(x => x.disconnect())); }; };

  function stopMusic(fade = false) {
    if (timer !== null) { safe(() => clearTimer(timer)); timer = null; }
    const bus = musicBus; musicBus = null; musicIn = null; section = null;
    if (!bus) return;
    // Réglage coupé : fondu de sortie ; arrière-plan : coupure immédiate (le contexte est suspendu de toute façon).
    if (fade && running()) safe(() => {
      const t = ctx.currentTime; bus.gain.setValueAtTime(bus.gain.value || MUSIC_GAIN, t); bus.gain.linearRampToValueAtTime(.0001, t + FADE_OUT_S);
      later(() => safe(() => bus.disconnect()), FADE_OUT_S * 1000 + 100); // minuterie fournie au moteur (testable)
    }); else safe(() => bus.disconnect());
  }
  function buildMusicBus(c) {
    const bus = c.createGain(); bus.gain.value = MUSIC_GAIN; bus.connect(c.destination);
    safe(() => { const t = c.currentTime; bus.gain.setValueAtTime(.0001, t); bus.gain.linearRampToValueAtTime(MUSIC_GAIN, t + FADE_IN_S); });
    let input = bus;
    // Filtre doux (rien de strident) puis petite réverbération ; si le navigateur refuse l'un des deux, la musique joue sans.
    safe(() => { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = REVERB.master; lp.connect(bus); input = lp; });
    safe(() => {
      if (reverb?.c !== c) { // calculée une fois par AudioContext, réutilisée après une pub ou un retour au premier plan
        const ir = c.createBuffer(2, Math.floor(c.sampleRate * REVERB.seconds), c.sampleRate);
        for (let ch = 0; ch < 2; ch++) ir.getChannelData(ch).set(reverbImpulse(c.sampleRate, ch));
        reverb = { c, ir };
      }
      const conv = c.createConvolver(), wet = c.createGain();
      conv.buffer = reverb.ir; wet.gain.value = REVERB.wet; input.connect(conv); conv.connect(wet); wet.connect(bus);
    });
    return { bus, input };
  }
  function tick() {
    if (!running() || !musicBus) return;
    safe(() => {
      nextAt = Math.max(nextAt, ctx.currentTime + .1);
      while (nextAt < ctx.currentTime + LOOKAHEAD_S) {
        if (!section || barIndex >= section.bars.length) {
          // L'ambiance n'est relue qu'entre deux sections : pas de saut à chaque combat.
          currentMood = safe(() => mood() === 'war' ? 'war' : 'peace', 'peace');
          section = composer.next(currentMood); barIndex = 0;
        }
        const bar = section.bars[barIndex++];
        for (const note of bar.notes) {
          if (musicVoices >= MAX_MUSIC_VOICES) break;
          const nodes = safe(() => scheduleNote(ctx, musicIn, nextAt + note.at * section.beatS, note, section.beatS), []);
          if (nodes.length) { musicVoices++; nodes[0].onended = () => { musicVoices--; safe(() => nodes.forEach(x => x.disconnect())); }; }
        }
        nextAt += 4 * section.beatS;
      }
    });
  }
  const wantMusic = () => unlocked && !held && !isHidden() && setting('music');

  const engine = {
    /** À appeler à chaque geste du joueur : seul moment où le contexte peut naître ou reprendre. */
    unlock() { unlocked = true; if (!isHidden() && !held) engine.resume(); engine.syncMusic(); },
    resume() { const c = safe(context, null); if (c && c.state !== 'running' && !isHidden()) safe(() => quiet(c.resume())); },
    /** Met la mélodie en accord avec le réglage, le geste et la visibilité. */
    syncMusic() {
      if (!wantMusic()) return stopMusic(!isHidden() && !held);
      const c = safe(context, null); if (!c || musicBus) return;
      safe(() => {
        const built = buildMusicBus(c); musicBus = built.bus; musicIn = built.input;
        composer = composer || createComposer(seed); section = null; nextAt = 0; timer = setTimer(tick, TICK_MS); tick();
      });
    },
    play(name = 'turn') {
      const sound = SOUNDS[name];
      if (!sound || !setting('sfx') || !unlocked || held || isHidden()) return false;
      const c = safe(context, null); if (!c) return false;
      if (c.state !== 'running') { safe(() => quiet(c.resume())); return false; } // pas d'empilement à la reprise
      return safe(() => {
        if (voices + sound.length > MAX_VOICES) return false;
        const t0 = c.currentTime + .005;
        for (const part of sound) { const nodes = (part.noise ? burst : tone)(c, c.destination, t0 + part.at, part); voices++; release(nodes[0], nodes); }
        return true;
      }, false);
    },
    /** Arrière-plan, écran coupé : plus rien ne sonne. */
    background() { stopMusic(); if (ctx && ctx.state === 'running') safe(() => quiet(ctx.suspend())); },
    foreground() { if (isHidden() || held || !unlocked) return; engine.resume(); engine.syncMusic(); },
    /** Publicité : silence le temps qu'elle dure. */
    hold(on) { held = Boolean(on); if (held) engine.background(); else engine.foreground(); },
    get status() { return { created: Boolean(ctx), state: ctx?.state ?? null, music: Boolean(musicBus), mood: currentMood, section: section?.id ?? null, broken, voices, musicVoices, reverbCached: Boolean(reverb) }; }
  };
  return engine;
}
