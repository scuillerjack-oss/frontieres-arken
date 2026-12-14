// V18.2 — Retours de bêta de Jack du 11/12/2026 sur le super-continent : (1) combat automatique quand des troupes ennemies
// se croisent en marche (règle du 30/11 : ennemis → combat ; alliés → rien ; neutres sur terre : entrer chez quelqu'un =
// guerre) ; (2) difficulté du super-continent ; (3) messages en temps réel compacts. Cahier : docs/V18.2-cahier-des-charges.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapById, CONTINENT_MAP_ID, ISLANDS_MAP_ID } from '../src/map/maps.js';
import * as E from '../src/domain/game-engine.js';
import { RULES } from '../src/domain/constants.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { marchContact, marchPoint } from '../src/domain/realtime/marches.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { BANNER_MS, NOTE_MAX, eventBanners, noteActionLabel, visibleBanners } from '../src/presentation/realtime-view.js';
import { readSource } from './helpers/sources.js';

const continent = mapById(CONTINENT_MAP_ID), islands = mapById(ISLANDS_MAP_ID);
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const NOIR = 'noireflamme', OROEL = 'oroel';
/** Partie de 5 nations « humaines » (aucune IA ne décide) : seules nos marches bougent. */
function game(map = continent, me = OROEL) {
  const s = E.createRealtimeGame({ map, playerNationId: me, seed: 'v182-croisements' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'human';
  return s;
}
const war = (s, a, b) => s.diplomacy.wars.push({ participants: [a, b], active: true, started: s.turn });
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const evs = (s, from, type) => s.events.slice(from).filter(e => e.type === type);
const units = n => ({ infantry: n, cavalry: 0, armor: 0, artillery: 0 });
/** Marche posée à la main (comme createMarch) : `start` = jour de départ, durée = trajet réel de la carte. */
function march(s, map, { id, nationId, fromId, toId, n = 60, start = s.day, cavalry = 0, returning = false, hostile = null }) {
  const u = cavalry ? { infantry: 0, cavalry, armor: 0, artillery: 0 } : units(n);
  const days = E.landTravelDays(u, map, fromId, toId), owner = s.provinces[toId].ownerId;
  const m = { id, kind: 'land', nationId, fromId, toId, units: u, warships: 0, wounds: { infantry: 0, cavalry: 0, armor: 0, artillery: 0, warship: 0 },
    startDay: start, arriveDay: start + days, targetOwner: owner, hostile: hostile ?? (!returning && owner !== nationId), ...(returning ? { returning: true } : {}) };
  (s.marches ||= []).push(m);
  return m;
}
const runUntil = (s, map, day) => { while (s.day < day && !s.gameOver) E.advanceDay(s, map); };

// La seule paire de routes du super-continent qui se coupent (c13–c15 et c14–c16, chez Oroël) : vérifiée par la carte.
const segCross = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
const anchor = id => continent.provinces.find(p => p.id === id).markerAnchor;

test('V18.2 : croisement — sens opposés sur la même route (continent) : combat automatique, une seule fois, message clair', () => {
  const s = game(); war(s, OROEL, NOIR);
  s.provinces.c13.ownerId = OROEL; s.provinces.c14.ownerId = NOIR;
  assert.ok(continent.provinces.find(p => p.id === 'c13').landConnections.includes('c14'));
  march(s, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c14' });
  march(s, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c13' });
  const ev = s.events.length, days = s.marches[0].arriveDay - s.day;
  runUntil(s, continent, s.day + days);
  const f = evs(s, ev, 'field-battle');
  assert.equal(f.length, 1, 'un seul combat');
  assert.equal(f[0].crossing, 'opposite');
  assert.ok(f[0].at && Number.isFinite(f[0].at.x), 'point du combat sur la carte (pour l’afficher)');
  const j = journalEntry(f[0], continent, OROEL);
  assert.match(j.text, /⚔ Combat en chemin entre Oroël et Noireflamme.*se sont croisées, combat automatique en rase campagne/);
  assert.equal(j.category, 'combat');
});

test('V18.2 : croisement — routes qui se coupent (c13–c15 × c14–c16) : combat (avant : rien, seule la même route comptait)', () => {
  assert.ok(segCross(anchor('c13'), anchor('c15'), anchor('c14'), anchor('c16')), 'les deux routes se coupent sur la carte');
  const s = game(); war(s, OROEL, NOIR);
  for (const id of ['c13', 'c16']) s.provinces[id].ownerId = OROEL;
  for (const id of ['c14', 'c15']) s.provinces[id].ownerId = NOIR;
  // c14 → c16 dure 30 jours, c13 → c15 15 jours : l'armée de Noireflamme part 15 jours plus tôt, les deux icônes passent au
  // croisement en même temps (vérifié par le calcul de la carte).
  const ev = s.events.length;
  const b = march(s, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c16' });
  runUntil(s, continent, s.day + 15);
  const a = march(s, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c15' });
  assert.ok(Array.from({ length: 30 }, (_, k) => marchContact(continent, a, b, s.day + k)).some(Boolean));
  runUntil(s, continent, Math.max(a.arriveDay, b.arriveDay) + 1);
  const f = evs(s, ev, 'field-battle');
  assert.equal(f.length, 1, 'combat aux routes croisées');
  assert.equal(f[0].crossing, 'cross');
  assert.match(journalEntry(f[0], continent, OROEL).text, /l’autre allait de/);
  // Même chose sans carte (ancienne règle seule) : aucun combat — c'est le défaut corrigé.
  const t = game(); war(t, OROEL, NOIR);
  for (const id of ['c13', 'c16']) t.provinces[id].ownerId = OROEL;
  for (const id of ['c14', 'c15']) t.provinces[id].ownerId = NOIR;
  march(t, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c16', start: t.day - 15 });
  march(t, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c15' });
  assert.ok(Array.from({ length: 25 }, (_, d) => marchContact(continent, t.marches[0], t.marches[1], d)).some(Boolean), 'contact vu par le calcul de la carte');
});

test('V18.2 : croisement — rattrapage sur la même route (armée rappelée rattrapée par une cavalerie ennemie)', () => {
  const s = game(); war(s, OROEL, NOIR);
  s.provinces.c13.ownerId = OROEL; s.provinces.c14.ownerId = NOIR;
  s.provinces.c13.units.infantry = 300;
  // Oroël attaque c14, puis rappelle son armée : elle rentre (c14 → c13) ; Noireflamme lance une cavalerie c14 → c13 derrière elle.
  assert.ok(E.queueMoveOrder(s, continent, { nationId: OROEL, fromId: 'c13', toId: 'c14', units: { infantry: 100 } }).ok);
  E.executePendingOrders(s, continent);
  runUntil(s, continent, s.day + 8);
  const r = E.recallMarch(s, { nationId: OROEL, marchId: s.marches[0].id });
  assert.ok(r.ok);
  march(s, continent, { id: 'mz', nationId: NOIR, fromId: 'c14', toId: 'c13', cavalry: 40 });
  const ev = s.events.length;
  runUntil(s, continent, r.arriveDay + 1);
  const f = evs(s, ev, 'field-battle');
  assert.equal(f.length, 1, 'la cavalerie rattrape l’armée qui rentre : combat');
  assert.equal(f[0].crossing, 'chase');
  assert.match(journalEntry(f[0], continent, OROEL).text, /a rattrapé l’autre sur la même route/);
});

test('V18.2 : croisement — alliés jamais ; neutres qui ne font que passer chez eux : rien ; entrer chez l’autre = combat', () => {
  const setup = () => {
    const s = game();
    for (const id of ['c13', 'c16']) s.provinces[id].ownerId = OROEL;
    for (const id of ['c14', 'c15']) s.provinces[id].ownerId = NOIR;
    return s;
  };
  // Alliés : rien.
  const a = setup(); ally(a, OROEL, NOIR);
  march(a, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c16', hostile: false });
  march(a, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c15', hostile: false });
  march(a, continent, { id: 'mc', nationId: OROEL, fromId: 'c13', toId: 'c15', hostile: false });
  march(a, continent, { id: 'md', nationId: NOIR, fromId: 'c14', toId: 'c16', hostile: false });
  const ev = a.events.length; runUntil(a, continent, a.day + 30);
  assert.equal(evs(a, ev, 'field-battle').length, 0, 'alliés : rien');
  // Neutres (ni guerre ni alliance), chacun chez soi : rien (sur terre, seul entrer chez l'autre est la guerre).
  const n = setup();
  for (const id of ['c13', 'c15']) n.provinces[id].ownerId = OROEL;
  for (const id of ['c14', 'c16']) n.provinces[id].ownerId = NOIR;
  march(n, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c16', start: n.day - 15 });
  march(n, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c15' });
  const ev2 = n.events.length; runUntil(n, continent, n.day + 30);
  assert.equal(evs(n, ev2, 'field-battle').length, 0, 'neutres chez eux : rien');
  // Oroël part envahir Noireflamme (c15) et croise une armée de Noireflamme qui ne fait que passer chez elle (c14 → c16) :
  // entrer chez quelqu'un = guerre → combat (avant : il fallait que les deux attaquent).
  const w = setup();
  march(w, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c16', hostile: false, start: w.day - 15 });
  march(w, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c15' });
  assert.equal(w.marches[1].hostile, true); assert.equal(w.marches[0].hostile, false);
  const ev3 = w.events.length; runUntil(w, continent, w.day + 30);
  assert.equal(evs(w, ev3, 'field-battle').length, 1, 'l’envahisseur et l’armée croisée se battent');
  assert.ok(w.diplomacy.wars.some(x => x.active !== false && x.participants.includes(OROEL) && x.participants.includes(NOIR)), 'la guerre est déclarée');
});

test('V18.2 : croisement — même calcul que l’affichage (icône raccourcie aux extrémités) et carte des îles', () => {
  // Le point d'une marche suit le tracé de l'interface : extrémités raccourcies de 70 unités (au plus 30 % du trajet).
  const m = { fromId: 'c13', toId: 'c14', startDay: 1, arriveDay: 21 };
  const a = anchor('c13'), b = anchor('c14'), len = Math.hypot(b.x - a.x, b.y - a.y), p0 = marchPoint(continent, m, 0);
  assert.ok(Math.abs(Math.hypot(p0.x - a.x, p0.y - a.y) - Math.min(RULES.realtime.battle.meet.trim, len * .3)) < 1e-6);
  assert.equal(RULES.realtime.battle.meet.radius, 66); // V19.0.1 : 40 → 66 (largeur d'une icône)
  // Îles : deux armées ennemies sur la même île, en sens opposés (règle commune) : combat, comme avant.
  const s = game(islands, 'valmorne'); war(s, 'valmorne', 'aurel');
  const link = islands.provinces.find(p => (p.landConnections || []).length);
  const other = link.landConnections[0];
  s.provinces[link.id].ownerId = 'valmorne'; s.provinces[other].ownerId = 'aurel';
  march(s, islands, { id: 'ma', nationId: 'valmorne', fromId: link.id, toId: other });
  march(s, islands, { id: 'mb', nationId: 'aurel', fromId: other, toId: link.id });
  const ev = s.events.length; runUntil(s, islands, s.day + 32);
  assert.equal(evs(s, ev, 'field-battle').length, 1, 'îles : combat sur la même route');
});

test('V18.2 : croisement — sauvegarde et reprise identiques (le combat a lieu le même jour après relecture)', () => {
  const s = game(); war(s, OROEL, NOIR);
  for (const id of ['c13', 'c16']) s.provinces[id].ownerId = OROEL;
  for (const id of ['c14', 'c15']) s.provinces[id].ownerId = NOIR;
  march(s, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c16', start: s.day - 15 });
  march(s, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c15' });
  const copy = decodeRealtimeSave(encodeSave(s)).state;
  E.advanceDays(s, continent, 25); E.advanceDays(copy, continent, 25);
  assert.equal(encodeSave(copy), encodeSave(s));
  assert.equal(s.events.filter(e => e.type === 'field-battle').length, 1);
});

test('V18.2 : notification du combat en chemin (bandeau compact) et point affiché sur la carte', () => {
  const names = { nation: id => ({ oroel: 'Oroël', noireflamme: 'Noireflamme' })[id] || id, province: id => id.toUpperCase() };
  const b = eventBanners([{ type: 'field-battle', attacker: NOIR, defender: OROEL, provinceId: 'c13', fromId: 'c14', day: 40, lossesByNation: { [OROEL]: { infantry: 12 } } }], OROEL, names);
  assert.equal(b.length, 1);
  assert.match(b[0].text, /Combat en chemin : vos troupes ont croisé l’armée de Noireflamme entre C14 et C13 · 12 pertes/);
  assert.equal(noteActionLabel(b[0].action), 'Voir sur la carte');
  assert.equal(eventBanners([{ type: 'field-battle', attacker: NOIR, defender: 'aurel', provinceId: 'c13', fromId: 'c14', day: 40 }], OROEL, names).length, 0, 'rien pour les combats des autres');
  const layer = readSource('src/presentation/ui/map-units-layer.js');
  assert.match(layer, /field-battle/, 'la couche des troupes dessine le combat en chemin');
});

test('V18.2 : messages en temps réel — notifications compactes (une ligne, 3 au plus, coin, disparition seule, message complet)', () => {
  assert.equal(NOTE_MAX, 2, 'V18.4 : 2 au plus (V18.2 : 3)'); assert.equal(BANNER_MS, 7000);
  const list = [{ key: 'a', at: 0 }, { key: 'b', at: 1000 }, { key: 'c', at: 2000 }, { key: 'd', at: 3000 }, { key: 'e', at: 3100, dismissed: true }];
  assert.deepEqual(visibleBanners(list, 3500).map(x => x.key), ['c', 'd'], 'au plus 2, les plus récentes');
  assert.deepEqual(visibleBanners(list, BANNER_MS + 2500).map(x => x.key), ['d'], 'disparaissent seules');
  const html = read('index.html');
  assert.match(html, /<dialog id="noteDialog"[^>]*>.*id="noteText".*id="noteClose".*id="noteGo"/, 'fenêtre du message complet');
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /function openNote\(a\)/); assert.match(ui, /data-alert[\s\S]*openNote\(a\)/, 'un appui ouvre le message complet');
  assert.match(ui, /class="rt-alert rt-note/);
  const pay = read('paysage.css'), v5 = read('v5.css');
  assert.match(v5, /\.rt-note \.rt-alert-main span\{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/, 'une ligne, début du message coupé');
  assert.match(pay, /body\.rt-on \.live-line\{-webkit-line-clamp:1;white-space:nowrap/, 'bandeau du haut sur une ligne en paysage');
  // V18.4 : plus étroites (240 px), tout en haut contre la colonne ? / ⚙ (tests/v18-4.test.js).
  assert.match(pay, /\.rt-alerts\{top:max\(8px,var\(--st\)\);left:auto;right:calc\(var\(--side\) \+ 6px\);width:240px/, 'coin en haut à droite');
  assert.match(v5, /#seaContactDialog\{width:min\(480px,94vw\)\}/, 'fenêtre de choix compacte');
  // Le message entier reste dans le Journal (« Alerte »).
  assert.match(ui, /Alerte · \$\{formatDate\(a\.day\)\}<\/small>\s*\\?\s*<div>\$\{a\.icon\} \$\{a\.text\}<\/div>/);
});

// --- Difficulté du super-continent (IA) ------------------------------------------------------------------------------
import { acceptsAlliance, humanAllianceRefusal } from '../src/domain/leaders.js';
const VAL = 'valmorne', ROC = 'roc-epine', SOL = 'aurel';
/** Partie avec le joueur humain `me`, IA ailleurs, caractères imposés. */
function aiGame(map, { me = VAL, difficulty = 'normal', leaders = { [ROC]: 'batisseur', [NOIR]: 'heros', [OROEL]: 'conquerant', [SOL]: 'traitre' } } = {}) {
  const s = E.createRealtimeGame({ map, playerNationId: me, seed: 'v182-ia', difficulty });
  for (const id of Object.keys(s.nations)) s.controllers[id] = id === me ? 'human' : 'ai';
  s.leaders = Object.fromEntries(Object.entries(leaders).map(([id, a]) => [id, { archetype: a, revealed: false }]));
  return s;
}
const eliminate = (s, id, to) => { for (const p of Object.values(s.provinces)) if (p.ownerId === id) p.ownerId = to; s.nations[id].eliminated = true; };

test('V18.2 : super-continent — une IA refuse d’être le 3e allié du joueur (Normal), le 2e (Difficile) ; Facile et îles inchangés', () => {
  const s = aiGame(continent);
  ally(s, VAL, NOIR);
  assert.equal(humanAllianceRefusal(s, ROC, VAL), null, '2e allié : accepté');
  assert.equal(acceptsAlliance(s, ROC, VAL), true);
  ally(s, VAL, ROC);
  assert.equal(humanAllianceRefusal(s, SOL, VAL), 'max-allies');
  assert.equal(acceptsAlliance(s, SOL, VAL), false, 'même le Traître refuse un 3e allié');
  const d = aiGame(continent, { difficulty: 'difficile' }); ally(d, VAL, NOIR);
  assert.equal(humanAllianceRefusal(d, ROC, VAL), 'max-allies', 'Difficile : un seul allié IA');
  const f = aiGame(continent, { difficulty: 'facile' }); ally(f, VAL, NOIR); ally(f, VAL, ROC);
  assert.equal(humanAllianceRefusal(f, SOL, VAL), null, 'Facile : pas de limite');
  const i = aiGame(islands); ally(i, VAL, NOIR); ally(i, VAL, ROC);
  assert.equal(humanAllianceRefusal(i, SOL, VAL), null, 'îles : rien ne change');
  assert.equal(humanAllianceRefusal(s, SOL, ROC), null, 'entre IA : rien ne change');
});

test('V18.2 : super-continent — aucune IA n’offre au joueur la victoire en alliance (alliance qui le rendrait allié de tous)', () => {
  const s = aiGame(continent);
  eliminate(s, OROEL, NOIR); eliminate(s, SOL, ROC);
  ally(s, VAL, NOIR);
  assert.equal(humanAllianceRefusal(s, ROC, VAL), 'crowning', 'le dernier survivant non allié refuse');
  // Sa proposition au joueur n'est pas envoyée, et une ancienne offre devient caduque.
  s.diplomacy.proposals = [{ from: ROC, to: VAL, action: 'alliance', turn: s.turn }];
  assert.equal(E.proposalsToAnswer(s, VAL).length, 0, 'offre caduque');
  const f = aiGame(continent, { difficulty: 'facile' }); eliminate(f, OROEL, NOIR); eliminate(f, SOL, ROC); ally(f, VAL, NOIR);
  assert.equal(humanAllianceRefusal(f, ROC, VAL), null, 'Facile : permis');
});

test('V18.2 : super-continent — pendant les 15 jours de la victoire en alliance, Conquérant et Bâtisseur rompent, le Héros reste fidèle', () => {
  const run = leaders => {
    const s = aiGame(continent, { leaders });
    eliminate(s, OROEL, VAL); eliminate(s, SOL, VAL);
    ally(s, VAL, NOIR); ally(s, VAL, ROC);
    const ev = s.events.length;
    for (let i = 0; i < 40 && !s.gameOver && !E.allianceVictoryPending(s); i++) E.advanceDay(s, continent);
    return { s, broken: s.events.slice(ev).filter(e => e.type === 'alliance-broken' || e.type === 'betrayal').map(e => e.nationId), offer: E.allianceVictoryPending(s) };
  };
  const a = run({ [ROC]: 'batisseur', [NOIR]: 'heros', [OROEL]: 'conquerant', [SOL]: 'traitre' });
  assert.deepEqual(a.broken, [ROC], 'le Bâtisseur rompt, le Héros non');
  assert.equal(a.offer, false, 'pas de victoire offerte');
  const b = run({ [ROC]: 'heros', [NOIR]: 'heros', [OROEL]: 'conquerant', [SOL]: 'traitre' });
  assert.deepEqual(b.broken, [], 'deux Héros : fidèles');
  assert.equal(b.offer, true, 'victoire en alliance avec deux Héros');
  // Îles : la règle de la V17.20 ne change pas (le Bâtisseur reste allié).
  const s = aiGame(islands, { leaders: { [ROC]: 'batisseur', [NOIR]: 'heros', [OROEL]: 'conquerant', [SOL]: 'traitre' } });
  eliminate(s, OROEL, VAL); eliminate(s, SOL, VAL); ally(s, VAL, NOIR); ally(s, VAL, ROC);
  for (let i = 0; i < 40 && !s.gameOver && !E.allianceVictoryPending(s); i++) E.advanceDay(s, islands);
  assert.equal(E.allianceVictoryPending(s), true, 'îles : victoire en alliance comme avant');
});

test('V18.2 : fermer (×) ou ouvrir la DERNIÈRE notification la fait disparaître tout de suite (redessin forcé)', () => {
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  // Avant : lastAlerts = '' — la clé d'une liste vide est aussi '' : rien n'était redessiné, la notification restait affichée.
  assert.equal((ui.match(/lastAlerts = '';/g) || []).length, 1, 'seule l’initialisation d’une partie remet la clé à vide');
  assert.match(ui, /data-dismiss[\s\S]*?a\.dismissed = true; lastAlerts = null; drawAlerts\(\)/);
  assert.match(ui, /function openNote\(a\) \{[\s\S]*?a\.dismissed = true; lastAlerts = null; drawAlerts\(\);/);
});

test('V18.2 : super-continent — le joueur qui répond à une ancienne offre d’alliance ne contourne pas la limite', () => {
  const s = aiGame(continent);
  ally(s, VAL, NOIR); ally(s, VAL, ROC);
  s.diplomacy.proposals = [{ from: SOL, to: VAL, action: 'alliance', turn: s.turn }]; // offre faite avant la 2e alliance
  assert.ok(E.queueDiplomaticOrder(s, { nationId: VAL, target: SOL, action: 'alliance' }).ok);
  for (let i = 0; i < 12; i++) E.advanceDay(s, continent);
  assert.equal(s.diplomacy.treaties.some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(VAL) && t.parties.includes(SOL)), false, 'pas de 3e alliance');
});
