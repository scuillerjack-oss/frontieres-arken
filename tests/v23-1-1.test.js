// V23.1.1 — Quatre corrections trouvées autrefois par la campagne de tests (PR #29, jamais fusionnée).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { supercarteMap } from '../src/map/maps.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay, advanceDays } from '../src/domain/realtime/day.js';
import { journalEntry, proposalsToAnswer, queueDiplomaticOrder } from '../src/domain/game-engine.js';
import { queueTalk } from '../src/domain/talk.js';
import { helpRequestStatus } from '../src/domain/alliances.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { convoySeaPath } from '../src/presentation/map-orders-view.js';
import { realtimeText } from '../src/presentation/realtime-view.js';

const ME = 'valmorne', ALLY = 'roc-epine';
const game = (m = map, seed = 'v23-1-1') => createRealtimeGame({ map: m, playerNationId: ME, seed });
const units = (infantry = 0) => ({ infantry, cavalry: 0, armor: 0, artillery: 0 });

// --- 1. Accord au singulier -------------------------------------------------------------------------------------
const BASE = { turn: 1, provinceId: 'p07', fromId: 'p03', toId: 'p09', dangerId: 'p03', nationId: ME, target: ALLY, defender: ALLY, attacker: ME, over: ALLY, days: 9, turns: 2, seconds: 10, provinceIds: ['p07'], assault: 2, assaults: 3 };
const VARIANTS = [
  ['convoy-arrived', {}], ['convoy-arrived', { returning: true }], ['convoy-arrived', { passage: true }], ['battle-reinforced', {}],
  ['retreat-lost', {}], ['retreat-lost', { naval: true }], ['movement', { passage: true }],
  ['convoy-rerouted', {}], ['convoy-rerouted', { landed: true }], ['convoy-rerouted', { toDeparture: true }],
  ['stationed-recalled', {}], ['stationed-recalled', { afterGrace: true }], ['station-grace', {}],
  ['stationed-lost', {}], ['stationed-lost', { eliminated: true }], ['stationed-lost', { noHome: true }],
  ['army-redirected', { armyKind: 'convoy' }], ['joint-launch', {}], ['aid-lock', {}], ['aid-leave', {}], ['aid-leave', { reason: 'danger' }],
  ['stationed-betrayal', { betrayer: ME }], ['sea-contact', {}], ['balloon-report', { moves: [{ amount: 1, fromId: 'p03', toId: 'p07' }] }]
];
test('V23.1.1 (1) : jamais « 1 unités » au journal, quel que soit l’événement et le lecteur', () => {
  let seen = 0;
  for (const [type, extra] of VARIANTS) for (const reader of [ME, ALLY, 'oroel']) {
    const text = journalEntry({ ...BASE, type, amount: 1, ...extra }, map, reader)?.text || '';
    assert.doesNotMatch(text, /unités/, `${type} : ${text}`);
    assert.doesNotMatch(text, /unité [^.;:]*(stationnent|quittent|rentrent|rentreront|quitteront|resteront|attaquent|dispersent|perdues|stationnées|rejoignent)/, text);
    if (/unité/.test(text)) seen++;
  }
  assert.ok(seen >= 45, `phrases vérifiées : ${seen}`);
  const island = { type: 'battle', provinceId: 'p21', attacker: ME, defender: null, lossesByNation: { [ME]: { infantry: 3 } }, mystery: { left: 1 } };
  assert.match(journalEntry(island, map, ME).text, /il reste 1 unité sur l’île/);
});
test('V23.1.1 (1) : phrases exactes au singulier et au pluriel', () => {
  const text = (type, amount, extra = {}, reader = ME) => journalEntry({ ...BASE, type, amount, ...extra }, map, reader).text;
  assert.match(text('convoy-arrived', 1, { returning: true }), /: 1 unité débarquée en renfort\.$/);
  assert.match(text('convoy-arrived', 3), /: 3 unités débarquées en renfort\.$/);
  assert.match(text('movement', 1, { passage: true }), /: 1 unité stationne à .+ et la défendra\.$/);
  assert.match(text('movement', 3, { passage: true }), /: 3 unités stationnent à .+ et la défendront\.$/);
  assert.match(text('station-grace', 1), /: votre unité à .+ rentrera dans .+ : elle attaquerait sur place\.$/);
  assert.match(text('station-grace', 3), /: vos 3 unités à .+ rentreront dans .+ : elles attaqueraient sur place\.$/);
  assert.match(text('stationed-lost', 1, { noHome: true }), /se replier, l’unité de Valmorne stationnée à .+ se disperse\.$/);
  assert.match(text('aid-lock', 1), /🔒 Votre unité est arrivée à .+ : elle y reste bloquée 9 jours/);
  // Relu en temps réel : « N unités, M tours » devient toujours des jours.
  assert.match(realtimeText(text('convoy-rerouted', 1)), /\(1 unité, 2 jours\)/);
  assert.match(realtimeText(text('convoy-rerouted', 3)), /\(3 unités, 2 jours\)/);
});
test('V23.1.1 (1) : même accord dans les fenêtres (bataille, rencontre en mer, issue probable, convoi sur la carte)', () => {
  for (const f of ['map-view', 'province-sheet', 'realtime-battles-ui', 'sea-contact-ui'])
    assert.doesNotMatch(readFileSync(new URL(`../src/presentation/ui/${f}.js`, import.meta.url), 'utf8'), /\} unités/, f);
});

// --- 2. Or d'une trêve ------------------------------------------------------------------------------------------
function truceOffered(amount, order) {
  const s = game();
  s.diplomacy.wars.push({ active: true, participants: [ME, ALLY], started: 1 });
  s.nations[ALLY].treasury = 200;
  s.diplomacy.proposals.push({ from: ALLY, to: ME, action: 'ceasefire', turn: 1, day: 1, amount });
  assert.equal(queueDiplomaticOrder(s, { nationId: ME, target: ALLY, action: 'ceasefire', ...order }).ok, true);
  for (let i = 0; i < 12 && !s.events.some(e => e.type === 'ceasefire-offer'); i++) advanceDay(s, map, { random: () => 0 });
  return s.events.find(e => e.type === 'ceasefire-offer');
}
test('V23.1.1 (2) : l’or offert par l’IA avec sa trêve est annoncé au journal, plus « sans paiement »', () => {
  const e = truceOffered(70, { pay: 0 });
  assert.equal(e.accepted, true);
  assert.equal(e.received, 70, 'or réellement versé');
  assert.equal(journalEntry(e, map, ME).text, 'Cessez-le-feu accepté par Roc-Épine, qui verse 70 or à Valmorne comme promis.');
  assert.match(journalEntry(truceOffered(0, { pay: 0 }), map, ME).text, /sans paiement accepté par Roc-Épine/, 'sans or : phrase inchangée');
  const both = truceOffered(70, { demand: 20 });
  assert.match(journalEntry(both, map, ME).text, /verse 90 or à Valmorne/, 'or promis et or exigé, versés ensemble');
});

// --- 3. Convoi dérouté ------------------------------------------------------------------------------------------
const linked = (m, a, b) => m.maritimeRoutes.some(r => r.includes(a) && r.includes(b));
const anchor = (m, id) => { const p = m.provinces.find(x => x.id === id); return p.port?.anchor || p.markerAnchor; };
/** Ports touchés par un tracé, dans l'ordre. */
const portsOn = (m, path) => path.map(pt => m.provinces.find(p => p.port && anchor(m, p.id).x === pt.x && anchor(m, p.id).y === pt.y)?.id).filter(Boolean);
test('V23.1.1 (3) : super-carte, un convoi dérouté suit de vraies routes maritimes, sans changer de règle', () => {
  const s = game(supercarteMap);
  // Convoi de retour vers le port d'un allié (s09, Roc-Épine) qui ne l'est plus : dérouté vers un port de Valmorne.
  s.transports.push({ id: 'c900', nationId: ME, fromId: 's47', toId: 's09', via: 's09', lane: 's09|s47', stage: 59, turns: 60, returning: true, allyPort: ALLY, units: units(40), warships: 0, wounds: units() });
  advanceDay(s, supercarteMap);
  const e = s.events.find(x => x.type === 'convoy-rerouted'), t = s.transports.find(x => x.id === e?.convoyId);
  assert.ok(t, 'dérouté');
  assert.equal(linked(supercarteMap, t.fromId, t.toId), false, 'scénario : aucune route directe');
  assert.equal(t.turns, e.turns, 'durée du moteur inchangée');
  const path = convoySeaPath(supercarteMap, t), stops = portsOn(supercarteMap, path);
  assert.deepEqual([stops[0], stops.at(-1)], [t.fromId, t.toId]);
  assert.ok(stops.length > 2, 'passe par des îles');
  for (let i = 1; i < stops.length; i++) assert.ok(linked(supercarteMap, stops[i - 1], stops[i]), `${stops[i - 1]} → ${stops[i]} : route inexistante`);
});
test('V23.1.1 (3) : tous les ports de la super-carte, dans les deux sens ; une route directe garde son tracé', () => {
  const ports = supercarteMap.provinces.filter(p => supercarteMap.maritimeRoutes.some(r => r.includes(p.id))).map(p => p.id);
  for (const a of ports) for (const b of ports) if (a !== b) {
    const stops = portsOn(supercarteMap, convoySeaPath(supercarteMap, { fromId: a, toId: b, via: b }));
    assert.deepEqual([stops[0], stops.at(-1)], [a, b]);
    if (linked(supercarteMap, a, b)) assert.equal(stops.length, 2);
    for (let i = 1; i < stops.length; i++) assert.ok(linked(supercarteMap, stops[i - 1], stops[i]), `${a} → ${b} : ${stops}`);
  }
});

// --- 4. Sauvegarde abîmée ---------------------------------------------------------------------------------------
const INHERITED = ['toString', '__proto__', 'constructor', 'valueOf', 'hasOwnProperty'];
test('V23.1.1 (4) : un nom hérité n’est jamais une nation (diplomatie, échanges, aide)', () => {
  for (const id of INHERITED) {
    const s = game();
    assert.equal(queueDiplomaticOrder(s, { nationId: ME, target: id, action: 'war' }).ok, false, id);
    assert.equal(queueDiplomaticOrder(s, { nationId: id, target: ME, action: 'war' }).ok, false, id);
    assert.equal(queueTalk(s, map, { from: ME, to: id, tone: 'amical' }).ok, false, id);
    assert.equal(queueTalk(s, map, { from: id, to: ME, tone: 'amical' }).ok, false, id);
    s.diplomacy.treaties.push({ active: true, type: 'alliance', parties: [ME, ALLY], started: 1 });
    assert.equal(helpRequestStatus(s, { from: ME, to: ALLY, kind: 'attack', target: id }).ok, false, id);
    assert.equal(s.orders.length, 0);
  }
});
test('V23.1.1 (4) : sauvegarde abîmée, ni trésor NaN ni plantage ; les autres lignes sont gardées', () => {
  const order = x => ({ id: 'o900', status: 'pending', turn: 1, kind: 'diplomacy', nationId: ME, ...x });
  for (const id of INHERITED) {
    const s = game();
    s.diplomacy.wars.push({ active: true, participants: [ME, id], started: 1 }, { active: true, participants: [ME, 'oroel'], started: 1 });
    s.diplomacy.proposals.push({ from: id, to: ME, action: 'ceasefire', turn: 1, day: 1, amount: 5 });
    s.orders.push(order({ target: id, action: 'ceasefire', custom: true, amount: 5, demand: 0, acceptanceProbability: 1 }), order({ nationId: id, target: ME, action: 'war' }),
      { id: 'o901', status: 'pending', turn: 1, kind: 'talk', nationId: ME, to: id, tone: 'hostile', text: 'x' }, { id: 'o902', status: 'pending', turn: 1, kind: 'talk', nationId: ME, to: 'oroel', tone: 'neutre', text: 'y' });
    s.transports.push({ id: 'c900', nationId: id, fromId: 'p03', toId: 'p07', via: 'p07', lane: 'p03|p07', stage: 1, turns: 60, units: units(20), warships: 0, wounds: units() });
    const loaded = decodeRealtimeSave(encodeSave(s)).state;
    assert.ok(loaded, id);
    assert.deepEqual(loaded.orders.map(o => o.id), ['o902'], id);
    assert.deepEqual(loaded.diplomacy.wars.map(w => w.participants), [[ME, 'oroel']]);
    assert.equal(proposalsToAnswer(loaded, ME).length, 0);
    assert.equal(loaded.transports.length, 0);
    assert.doesNotThrow(() => advanceDays(loaded, map, 40), id);
    for (const n of Object.keys(loaded.nations)) assert.ok(Number.isFinite(loaded.nations[n].treasury), `${id} : trésor ${n}`);
    assert.deepEqual(Object.keys(Object.prototype), [], 'rien n’est écrit sur les objets JavaScript');
  }
});
test('V23.1.1 (4) : joueur au nom hérité = sauvegarde illisible ; sauvegarde saine inchangée', () => {
  const bad = game(); bad.playerNationId = 'toString';
  assert.deepEqual(decodeRealtimeSave(encodeSave(bad)), { state: null, error: 'invalid_save' });
  const s = advanceDays(game(), map, 35), text = encodeSave(s);
  assert.equal(encodeSave(decodeRealtimeSave(text).state), text);
});
