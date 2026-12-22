// V19.6.1 — Musique d'ambiance (bêta de Jack du 20/12/2026 : « trois notes qui se courent après, c'est plus désagréable
// qu'autre chose ; une petite musique libre de droits, sans paroles, juste une mélodie agréable »).
// Cahier : docs/V19-musique.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BEATS_PER_BAR, MOODS, SECTION_BARS, VOICES, createComposer, musicMood, seededRandom, writeSection } from '../src/presentation/music-score.js';
import { MUSIC_GAIN, createSoundEngine } from '../src/presentation/sound-engine.js';
import { PRESENTATION_MODULES_V19_6_1, readSource, root } from './helpers/sources.js';

const read = p => readFileSync(join(root, p), 'utf8');

// --- Partition ------------------------------------------------------------------------------------------------------
test('partition : tempo lent, sections de 8 mesures, mélodie qui respire (pas de notes rapides répétées)', () => {
  assert.ok(MOODS.peace.bpm >= 66 && MOODS.peace.bpm <= 80, 'paix ~70-80 BPM');
  assert.ok(MOODS.war.bpm > MOODS.peace.bpm && MOODS.war.bpm <= 90, 'guerre un peu plus allante, toujours calme');
  const rng = seededRandom('test');
  for (const mood of ['peace', 'war']) for (const id of ['A', 'B', 'C']) for (let k = 0; k < 6; k++) {
    const s = writeSection(mood, id, rng);
    assert.equal(s.bars.length, SECTION_BARS);
    for (const bar of s.bars) {
      const melody = bar.notes.filter(n => ['lead', 'horn'].includes(n.voice) || (n.voice === 'harp' && id !== 'C'));
      assert.ok(melody.length <= 4, `${mood}/${id} : au plus 4 notes de mélodie par mesure`);
      for (const n of melody) assert.ok(n.dur >= 1, 'aucune note de mélodie plus courte qu’un temps');
      for (const n of bar.notes) {
        assert.ok(VOICES[n.voice], n.voice);
        assert.ok(n.at >= 0 && n.at < BEATS_PER_BAR, 'note dans la mesure');
        assert.ok(n.midi >= 34 && n.midi <= 91, `${n.voice} ${n.midi} : ni grondement ni aigu strident`);
        assert.ok(n.v > 0 && n.v <= 1);
      }
      assert.ok(bar.notes.some(n => n.voice === 'pad') && bar.notes.some(n => n.voice === 'bass'), 'nappe et basse à chaque mesure');
    }
  }
});
test('partition : timbres doux (filtre passe-bas, attaques non sèches pour les sons tenus, volumes bas)', () => {
  for (const [name, V] of Object.entries(VOICES)) {
    assert.ok(V.filter <= 3000, `${name} filtré`);
    assert.ok(V.gain <= .25, `${name} discret`);
    if (!V.decay) assert.ok(V.attack >= .1, `${name} : attaque douce`);
  }
  assert.ok(MUSIC_GAIN <= .4, 'volume de la musique bas par défaut');
});
test('compositeur : entrée douce (C), sections variées enchaînées au hasard d’une graine, reproductible', () => {
  const a = createComposer('graine'), b = createComposer('graine'), seen = new Set(), order = [];
  for (let i = 0; i < 200; i++) { const x = a.next('peace'), y = b.next('peace'); assert.deepEqual(x, y, 'même graine, même musique'); order.push(x.id); seen.add(`${x.id}${x.variant}`); }
  assert.equal(order[0], 'C');
  for (const id of ['A', 'B', 'C']) assert.ok(order.includes(id), id);
  assert.ok(seen.size >= 5, 'des variantes de mélodie différentes');
  let same = 0; for (let i = 1; i < order.length; i++) if (order[i] === order[i - 1]) same++;
  assert.ok(same < 30, 'rarement deux fois la même section de suite');
  // ~1 h 30 de jeu : la suite des sections ne boucle pas sur un motif court
  const long = createComposer(42), ids = Array.from({ length: 200 }, () => { const s = long.next('peace'); return `${s.id}${s.variant}`; }).join('');
  assert.notEqual(ids.slice(0, 40), ids.slice(40, 80));
  const war = createComposer(1); war.next('peace');
  assert.equal(war.next('war').id, 'A', 'en passant à la guerre, on entre par le thème A');
});
test('ambiance : « guerre » seulement pendant une bataille du joueur, sinon « paix » ; jamais d’erreur', () => {
  const s = { playerNationId: 'valmorne', battles: [] };
  assert.equal(musicMood(s), 'peace');
  s.battles = [{ provinceId: 'p03', defenderId: 'oroel', attackers: [{ nationId: 'aurel' }] }];
  assert.equal(musicMood(s), 'peace', 'bataille entre deux autres nations');
  s.battles.push({ provinceId: 'p01', defenderId: 'valmorne', attackers: [{ nationId: 'oroel' }] });
  assert.equal(musicMood(s), 'war', 'le joueur se défend');
  s.battles = [{ provinceId: 'p05', defenderId: 'aurel', attackers: [{ nationId: 'valmorne' }] }];
  assert.equal(musicMood(s), 'war', 'le joueur attaque');
  for (const bad of [null, undefined, {}, { playerNationId: 'x', battles: [null, { attackers: null }] }, { get playerNationId() { throw new Error('x'); } }]) assert.equal(musicMood(bad), 'peace');
});

// --- Moteur (faux Web Audio) ----------------------------------------------------------------------------------------
function fakeAudio({ minimal = false } = {}) {
  const made = [];
  const param = () => ({ value: 0, events: [], setValueAtTime(v, t) { this.events.push(['set', v, t]); }, linearRampToValueAtTime(v, t) { this.events.push(['lin', v, t]); }, exponentialRampToValueAtTime(v, t) { this.events.push(['exp', v, t]); } });
  const node = ctx => { const n = { connect: x => x, disconnect() { ctx.disconnected++; }, start() { ctx.started++; }, stop(t) { n.stopAt = t; ctx.live.push(n); }, gain: param(), frequency: param() }; return n; };
  class Fake {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; this.started = 0; this.disconnected = 0; this.gains = []; this.live = []; made.push(this); }
    createOscillator() { return node(this); } createGain() { const g = node(this); this.gains.push(g); return g; }
    createBufferSource() { return node(this); }
    createBuffer(c, n) { this.buffers = (this.buffers || 0) + 1; return { getChannelData: () => new Float32Array(n) }; }
    resume() { this.state = 'running'; return Promise.resolve(); } suspend() { this.state = 'suspended'; return Promise.resolve(); }
  }
  if (!minimal) { Fake.prototype.createBiquadFilter = function () { return node(this); }; Fake.prototype.createConvolver = function () { return node(this); }; }
  return { Fake, made };
}
const engineWith = (Ctor, settings, extra = {}) => {
  const timers = new Set();
  return { timers, engine: createSoundEngine({ getContextClass: () => Ctor, settings: () => settings, setTimer: f => { timers.add(f); return f; }, clearTimer: f => timers.delete(f), seed: 'test', ...extra }) };
};
const advance = (ctx, timers, seconds) => {
  for (let t = 0; t < seconds; t += .5) {
    ctx.currentTime += .5; for (const f of timers) f();
    const done = ctx.live.filter(n => n.stopAt <= ctx.currentTime); ctx.live = ctx.live.filter(n => n.stopAt > ctx.currentTime);
    for (const n of done) n.onended?.(); // comme Web Audio : la voix se libère en fin de note
  }
};

test('moteur : la musique démarre au premier geste, en fondu, et joue nappe + basse + mélodie', () => {
  const { Fake, made } = fakeAudio(), { engine, timers } = engineWith(Fake, { music: true, sfx: true });
  engine.unlock();
  assert.ok(engine.status.music); assert.equal(engine.status.section, 'C');
  const bus = made[0].gains[0];
  assert.deepEqual(bus.gain.events.slice(0, 2).map(e => e[0]), ['set', 'lin'], 'fondu d’entrée');
  assert.ok(bus.gain.events[1][2] >= 3, 'fondu de plusieurs secondes');
  advance(made[0], timers, 120);
  assert.ok(made[0].started > 300, 'des notes partent en continu');
  assert.ok(engine.status.musicVoices < 64, 'les voix se libèrent : jamais saturé');
  assert.ok(['A', 'B', 'C'].includes(engine.status.section));
});
test('moteur : la musique ne bloque jamais les effets sonores (voix comptées à part)', () => {
  const { Fake, made } = fakeAudio(), { engine, timers } = engineWith(Fake, { music: true, sfx: true });
  engine.unlock(); advance(made[0], timers, 10);
  assert.ok(engine.status.musicVoices > 16);
  assert.equal(engine.play('battle'), true);
});
test('moteur : sans filtre ni réverbération (navigateur limité), la musique joue quand même, sans erreur', () => {
  const { Fake, made } = fakeAudio({ minimal: true }), { engine, timers } = engineWith(Fake, { music: true, sfx: true });
  engine.unlock(); advance(made[0], timers, 20);
  assert.ok(engine.status.music); assert.ok(made[0].started > 10);
});
test('moteur : l’ambiance n’est relue qu’entre deux sections, et passe à la guerre puis revient à la paix', () => {
  const { Fake, made } = fakeAudio(); let mood = 'peace', reads = 0;
  const { engine, timers } = engineWith(Fake, { music: true, sfx: true }, { mood: () => { reads++; return mood; } });
  engine.unlock(); assert.equal(engine.status.mood, 'peace'); const first = reads;
  mood = 'war'; advance(made[0], timers, 5);
  assert.equal(engine.status.mood, 'peace', 'pas de saut au milieu d’une section');
  assert.equal(reads, first);
  advance(made[0], timers, 40); assert.equal(engine.status.mood, 'war');
  mood = 'peace'; advance(made[0], timers, 40); assert.equal(engine.status.mood, 'peace');
  const broken = engineWith(fakeAudio().Fake, { music: true, sfx: true }, { mood: () => { throw new Error('x'); } });
  broken.engine.unlock(); assert.equal(broken.engine.status.mood, 'peace');
});
test('moteur : réglage coupé = fondu de sortie ; arrière-plan = coupure ; retour = reprise', () => {
  const { Fake, made } = fakeAudio(), settings = { music: true, sfx: true }; let hidden = false;
  const delayed = [];
  const { engine, timers } = engineWith(Fake, settings, { isHidden: () => hidden, later: (f, ms) => delayed.push({ f, ms }) });
  engine.unlock(); const bus = made[0].gains[0];
  settings.music = false; engine.syncMusic();
  assert.equal(engine.status.music, false); assert.equal(timers.size, 0);
  assert.equal(bus.gain.events.at(-1)[1], .0001, 'le volume descend en douceur');
  assert.equal(delayed.length, 1, 'débranchement après le fondu, par la minuterie fournie au moteur');
  const before = made[0].disconnected; delayed[0].f(); assert.equal(made[0].disconnected, before + 1);
  settings.music = true; engine.syncMusic(); assert.ok(engine.status.music);
  hidden = true; engine.background(); assert.equal(engine.status.music, false); assert.equal(made[0].state, 'suspended'); assert.equal(timers.size, 0);
  hidden = false; engine.foreground(); assert.ok(engine.status.music); assert.equal(made[0].state, 'running');
});
test('moteur : réverbération calculée une seule fois par contexte (pub, retour au premier plan)', () => {
  const { Fake, made } = fakeAudio(), { engine } = engineWith(Fake, { music: true, sfx: true }, { later: () => {} });
  engine.unlock(); assert.equal(made[0].buffers, 1); assert.ok(engine.status.reverbCached);
  for (let i = 0; i < 3; i++) { engine.hold(true); engine.hold(false); engine.background(); engine.foreground(); }
  assert.ok(engine.status.music); assert.equal(made[0].buffers, 1, 'pas de nouveau calcul');
});
test('moteur : audio bloqué ou absent → aucune erreur', () => {
  for (const Ctor of [undefined, null, class { constructor() { throw new Error('bloqué'); } }]) {
    const { engine } = engineWith(Ctor, { music: true, sfx: true });
    engine.unlock(); engine.syncMusic(); engine.background(); engine.foreground(); assert.equal(engine.status.music, false);
  }
  const suspended = fakeAudio(); suspended.Fake.prototype.resume = () => Promise.reject(new Error('non'));
  const { engine, timers } = engineWith(class extends suspended.Fake { constructor() { super(); this.state = 'suspended'; } }, { music: true, sfx: true });
  engine.unlock(); for (const f of timers) f();
});

// --- Fichiers ---------------------------------------------------------------------------------------------------------
test('fichiers : partition en cache hors ligne, branchée sur l’interface ; le jeu n’embarque aucun fichier audio', () => {
  const sw = read('sw.js');
  for (const f of PRESENTATION_MODULES_V19_6_1) { assert.ok(sw.includes(`'./${f}'`), f); assert.doesNotMatch(read(f), /document\.|window\.|AudioContext/); }
  assert.doesNotMatch(sw, /\.(mp3|ogg|wav|m4a)/);
  assert.match(readSource('src/presentation/ui/audio.js'), /mood: \(\) => musicMood\(state\)/);
  assert.equal(JSON.parse(read('package.json')).version, '23.0.1');
});
test('extraits d’écoute pour Jack : paix et guerre, légers', () => {
  for (const name of ['paix', 'guerre']) {
    const p = join(root, `docs/assets/musique-${name}.mp3`);
    assert.ok(existsSync(p), p); const size = statSync(p).size;
    assert.ok(size > 200_000 && size < 1_600_000, `${name} : ${size} octets`);
  }
  assert.match(read('docs/V19-musique.md'), /œuvre originale/i);
});
