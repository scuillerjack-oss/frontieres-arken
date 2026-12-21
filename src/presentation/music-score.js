// V19.6.1 — Musique d'ambiance d'ARKEN : partition ORIGINALE du studio JS GAMES (aucun emprunt, droits garantis).
// Module pur, sans DOM ni Web Audio : il écrit la partition (accords, basse, mélodie), le moteur de sons (sound-engine.js) la
// joue en direct par Web Audio, et scripts/render-music.mjs la joue hors ligne pour produire les extraits d'écoute
// (docs/assets/musique-*.mp3). Les deux lisent EXACTEMENT les mêmes notes. Documentation : docs/V19-musique.md.
//
// Deux ambiances :
//  - « paix » : ré dorien, 72 battements par minute, nappe douce + basse lente + mélodie de flûte qui respire ;
//  - « guerre » : ré mineur, 84 battements par minute, plus grave et plus tendue (timbales feutrées), toujours douce.
// Chaque ambiance a 3 sections de 8 mesures (A, B, C = respiration sans mélodie) enchaînées au hasard d'une graine, avec des
// variantes (mélodie 1 ou 2, octave, basse, mélodie à la harpe, entrée retardée) : pas deux passages identiques à la suite.

/** Graine → suite pseudo-aléatoire reproductible (mulberry32). */
export function seededRandom(seed = 1) {
  let a = typeof seed === 'number' ? seed >>> 0 : [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 2166136261);
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const midiToHz = m => 440 * 2 ** ((m - 69) / 12);

// Accords : nappe (voix médium, notes MIDI) + basse (fondamentale grave).
const CH = {
  Dm9: { pad: [53, 57, 60, 64], bass: 38 }, C: { pad: [52, 55, 60, 64], bass: 36 }, G6: { pad: [52, 55, 59, 62], bass: 43 },
  Fmaj9: { pad: [57, 60, 64, 67], bass: 41 }, Am7: { pad: [55, 57, 60, 64], bass: 45 }, Em7: { pad: [55, 59, 62, 64], bass: 40 },
  // Guerre (ré mineur, la majeur pour la tension avant de revenir à ré)
  Dm: { pad: [53, 57, 62], bass: 38 }, Bb: { pad: [53, 58, 62], bass: 46 }, Gm: { pad: [55, 58, 62], bass: 43 },
  A: { pad: [52, 57, 61, 64], bass: 45 }, F: { pad: [53, 57, 60], bass: 41 }, Cw: { pad: [52, 55, 60], bass: 48 }
};

// Mélodies : une ligne par mesure, [note MIDI ou 0 = silence, durée en temps]. Notes longues, silences : la mélodie respire.
const PEACE = {
  bpm: 72,
  A: { chords: ['Dm9', 'C', 'G6', 'Dm9', 'Dm9', 'Am7', 'C', 'G6'], melodies: [
    [[[69, 2], [72, 1], [74, 1]], [[76, 3], [74, 1]], [[71, 2], [0, 2]], [[69, 3], [0, 1]], [[65, 2], [67, 1], [69, 1]], [[72, 3], [71, 1]], [[67, 2], [64, 2]], [[62, 4]]],
    [[[74, 3], [72, 1]], [[72, 2], [67, 2]], [[71, 3], [67, 1]], [[69, 4]], [[0, 1], [69, 1], [72, 1], [74, 1]], [[76, 2], [72, 2]], [[74, 2], [72, 2]], [[71, 2], [67, 2]]]
  ] },
  B: { chords: ['Fmaj9', 'C', 'G6', 'Dm9', 'Fmaj9', 'C', 'Em7', 'Am7'], melodies: [
    [[[77, 2], [76, 1], [72, 1]], [[76, 2], [74, 2]], [[74, 3], [71, 1]], [[69, 4]], [[72, 2], [76, 2]], [[79, 3], [76, 1]], [[74, 2], [71, 2]], [[72, 2], [69, 2]]],
    [[[0, 2], [69, 1], [72, 1]], [[72, 2], [67, 2]], [[71, 2], [74, 2]], [[72, 1], [69, 3]], [[69, 2], [72, 2]], [[76, 2], [74, 1], [72, 1]], [[71, 4]], [[69, 2], [0, 2]]]
  ] },
  // Respiration : harpe arpégée lente et quelques notes de cloche, pas de mélodie continue.
  C: { chords: ['Dm9', 'Dm9', 'G6', 'G6', 'Fmaj9', 'Fmaj9', 'Am7', 'Am7'], bells: [[0, 0], [74, 2], [0, 0], [71, 2], [0, 0], [72, 2], [0, 0], [69, 3]] },
  next: { A: { B: .5, C: .3, A: .2 }, B: { A: .55, C: .45 }, C: { A: .6, B: .4 } }
};
const WAR = {
  bpm: 84,
  A: { chords: ['Dm', 'Bb', 'Gm', 'A', 'Dm', 'Bb', 'Cw', 'A'], melodies: [
    [[[62, 3], [65, 1]], [[65, 2], [62, 2]], [[67, 3], [65, 1]], [[64, 4]], [[69, 2], [67, 1], [65, 1]], [[65, 2], [70, 2]], [[67, 3], [64, 1]], [[61, 2], [64, 2]]],
    [[[0, 2], [62, 1], [65, 1]], [[70, 3], [69, 1]], [[67, 2], [62, 2]], [[61, 4]], [[62, 2], [65, 2]], [[65, 3], [62, 1]], [[64, 2], [67, 2]], [[69, 4]]]
  ] },
  B: { chords: ['Gm', 'Dm', 'Bb', 'F', 'Gm', 'Dm', 'Bb', 'A'], melodies: [
    [[[67, 2], [70, 2]], [[69, 3], [65, 1]], [[65, 2], [62, 2]], [[60, 2], [65, 2]], [[67, 2], [62, 2]], [[65, 2], [69, 2]], [[70, 3], [69, 1]], [[69, 4]]],
    [[[62, 3], [0, 1]], [[65, 2], [69, 2]], [[70, 2], [65, 2]], [[65, 4]], [[0, 2], [67, 1], [70, 1]], [[69, 3], [65, 1]], [[62, 2], [65, 2]], [[64, 4]]]
  ] },
  C: { chords: ['Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'A', 'A'], bells: [[0, 0], [0, 0], [0, 0], [62, 3], [0, 0], [0, 0], [0, 0], [61, 3]] },
  next: { A: { B: .55, C: .25, A: .2 }, B: { A: .6, C: .4 }, C: { A: .6, B: .4 } }
};
export const MOODS = Object.freeze({ peace: PEACE, war: WAR });
export const SECTION_BARS = 8, BEATS_PER_BAR = 4;

const pick = (rng, weights) => { let r = rng() * Object.values(weights).reduce((a, b) => a + b, 0); for (const [k, w] of Object.entries(weights)) { r -= w; if (r <= 0) return k; } return Object.keys(weights)[0]; };

/**
 * Écrit une section : { mood, id, bpm, bars: [{ chord, notes: [{ voice, at, dur, midi, v }] }] } (at/dur en temps dans la mesure).
 * Voix : 'pad' (nappe), 'bass', 'lead' (flûte), 'harp' (harpe pincée), 'bell' (cloche douce), 'drum' (timbale feutrée, guerre).
 */
export function writeSection(mood, id, rng) {
  const M = MOODS[mood] || PEACE, S = M[id] || M.A, war = mood === 'war';
  const variant = S.melodies ? Math.floor(rng() * S.melodies.length) : 0;
  const lateEntry = S.melodies && rng() < .25;              // la mélodie n'entre qu'à la 5e mesure : la nappe seule d'abord
  const harpLead = !war && S.melodies && rng() < .3;          // mélodie jouée à la harpe plutôt qu'à la flûte
  const octave = !war && S.melodies && rng() < .2 ? -12 : 0;  // mélodie une octave plus bas, plus intime
  const walkingBass = rng() < .5;                             // basse en rondes ou en blanches (fondamentale puis quinte)
  const bars = S.chords.map((name, b) => {
    const c = CH[name], notes = [];
    for (const m of c.pad) notes.push({ voice: 'pad', at: 0, dur: 4, midi: m, v: war ? .8 : .75 });
    if (walkingBass) { notes.push({ voice: 'bass', at: 0, dur: 2, midi: c.bass, v: 1 }); notes.push({ voice: 'bass', at: 2, dur: 2, midi: c.bass + 7 - (c.bass + 7 > 50 ? 12 : 0), v: .8 }); }
    else notes.push({ voice: 'bass', at: 0, dur: 4, midi: c.bass, v: 1 });
    if (S.melodies && !(lateEntry && b < 4)) {
      let at = 0;
      for (const [midi, dur] of S.melodies[variant][b]) { if (midi) notes.push({ voice: war ? 'horn' : harpLead ? 'harp' : 'lead', at, dur, midi: midi + octave, v: .9 }); at += dur; }
    }
    if (S.bells) {
      const sorted = [...c.pad].sort((x, y) => x - y), arp = war ? [] : [[0, sorted[0]], [1.5, sorted[1] + 12], [3, sorted[2] + 12]];
      for (const [at, midi] of arp) notes.push({ voice: 'harp', at, dur: 2.5, midi, v: .55 });
      const [bell, d] = S.bells[b]; if (bell) notes.push({ voice: 'bell', at: 1, dur: d, midi: bell + 12, v: .45 });
    }
    if (war) {
      notes.push({ voice: 'drum', at: 0, dur: 1.5, midi: 38, v: .9 });
      if (id !== 'C') notes.push({ voice: 'drum', at: 2, dur: 1.5, midi: 38, v: .5 });
      if (b % 4 === 3) notes.push({ voice: 'drum', at: 3.5, dur: 1, midi: 38, v: .4 });
    }
    return { chord: name, notes };
  });
  return { mood: war ? 'war' : 'peace', id, bpm: M.bpm, bars, variant, beatS: 60 / M.bpm };
}

/** Compositeur sans fin : next(mood) renvoie la section suivante. Commence par la respiration (C) : entrée en douceur. */
export function createComposer(seed = 'arken') {
  const rng = seededRandom(seed); let last = null, lastMood = null;
  return {
    next(mood = 'peace') {
      const M = MOODS[mood] ? mood : 'peace';
      const id = last === null ? 'C' : M !== lastMood ? 'A' : pick(rng, MOODS[M].next[last] || MOODS[M].next.A);
      last = id; lastMood = M;
      return writeSection(M, id, rng);
    }
  };
}

/**
 * Ambiance voulue : « guerre » pendant qu'une bataille concerne le joueur (en défense ou à l'assaut), sinon « paix ».
 * Lu seulement entre deux sections (~27 s) : la musique ne saute pas d'une ambiance à l'autre à chaque combat.
 */
export function musicMood(state) {
  try {
    const me = state?.playerNationId; if (!me) return 'peace';
    const fighting = (state.battles || []).some(b => b && (b.defenderId === me || (b.attackers || []).some(a => a?.nationId === me)));
    return fighting ? 'war' : 'peace';
  } catch { return 'peace'; }
}

// Timbres partagés par le moteur Web Audio et le rendu hors ligne (même enveloppes, mêmes filtres, mêmes volumes).
export const VOICES = Object.freeze({
  pad: { waves: [['sawtooth', -6], ['sawtooth', 6]], gain: .06, attack: 1.4, release: 2.2, filter: 700 },
  bass: { waves: [['sine', 0], ['triangle', 0]], gain: .05, attack: .25, release: 1.2, filter: 400 },
  lead: { waves: [['sine', 0], ['triangle', 0]], gain: .1, attack: .12, release: .9, filter: 2200, vibrato: 4.8 },
  horn: { waves: [['sawtooth', 0], ['triangle', 0]], gain: .08, attack: .18, release: .9, filter: 1100, vibrato: 4.2 },
  harp: { waves: [['triangle', 0]], gain: .24, attack: .008, release: 0, decay: 2.2, filter: 2600 },
  bell: { waves: [['sine', 0], ['sine', 1200]], gain: .07, attack: .01, release: 0, decay: 3, filter: 3000 },
  drum: { waves: [['sine', 0]], gain: .2, attack: .006, release: 0, decay: .9, filter: 300, drop: .55 }
});
/** Réverbération : réponse impulsionnelle stéréo (bruit qui s'éteint), la même partout. */
export const REVERB = Object.freeze({ seconds: 2.6, decay: 3.2, wet: .32, master: 2800 });
export function reverbImpulse(sampleRate, channel) {
  const n = Math.floor(sampleRate * REVERB.seconds), out = new Float32Array(n); let x = 12345 + channel * 777;
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out[i] = (x / 0x3fffffff - 1) * (1 - i / n) ** REVERB.decay; }
  return out;
}
