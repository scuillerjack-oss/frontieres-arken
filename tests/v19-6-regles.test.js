// V19.6 — Retours de bêta de Jack du 20/12/2026 (docs/V19.6-cahier-des-charges.md) :
//  1. les Barbares ne se téléportent plus : une invasion part d'une terre ENCORE barbare voisine de la cible, sinon pas
//     d'invasion ; attaquer les Barbares = guerre avec eux (rouge), sans alliance possible ;
//  2. victoire solo = tout le territoire (terres barbares comprises) ou les 20 ans : plus de victoire aux 5 capitales ;
//  3. un trajet qui passe par une province d'une autre nation la prend d'abord (guerre), puis continue ; les troupes
//     restent à la dernière province prise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { continentMapV19, continentMapV191 } from '../src/map/maps.js';
import { atWarWithBarbarians, barbarianProvinces, enterBarbarianWar } from '../src/domain/barbarians.js';
import { barbarianDay, entryRoute } from '../src/domain/realtime/invasions.js';
import { conquestVictor, dailyEnd, provincesLeftToConquer, victoryBlockers } from '../src/domain/realtime/end.js';
import { planItinerary, queueRouteOrder, reachableProvinces } from '../src/domain/realtime/itinerary.js';
import { endgameHelpText, goalText, soloVictoryText, victoryRemainingText } from '../src/domain/victory-texts.js';
import { barbarianEventText } from '../src/domain/barbarian-texts.js';
import { barbarianSheetView } from '../src/presentation/barbarians-view.js';
import { territoryBorders } from '../src/presentation/map-orders-view.js';
import { endVerdict, realtimeEndKicker, realtimeEndWhy } from '../src/presentation/ranking-view.js';
import { guideForMap, TUTORIAL_GUIDE } from '../src/presentation/guide-input.js';
import { TUTORIAL_STEPS, TUTORIAL_TIPS } from '../src/presentation/tutorial.js';
import { victoryTokensOf, TITLES } from '../src/domain/palmares.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers/sources.js';

const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const I = () => RULES.realtime.barbarians.invasion;
const game = (map = continentMapV191, seed = 'v196', nation = 'valmorne') => {
  const s = E.createRealtimeGame({ map, playerNationId: nation, seed, difficulty: 'normal' });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  return s;
};
const give = (s, ids, owner) => { for (const id of ids) s.provinces[id].ownerId = owner; };
const owned = (s, n) => Object.keys(s.provinces).filter(id => s.provinces[id].ownerId === n);
/** Rend `n` dominante au classement (trésor énorme). */
const dominate = (s, n) => { s.nations[n].treasury = 1e6; };

// --- 1. Barbares ------------------------------------------------------------------------------------------------------
test('V19.6 : invasion — la cible sans frontière avec une terre barbare n’est pas envahie (plus de téléportation)', () => {
  const s = game();
  // Aurel (Solmara) touche b05 et b06 : on donne ces deux terres à Valmorne → plus aucune frontière barbare pour Aurel.
  give(s, ['b05', 'b06'], 'valmorne');
  dominate(s, 'aurel');
  assert.equal(entryRoute(s, continentMapV191, 'aurel'), null, 'avant V19.6 : entrée « par la province la plus exposée »');
  const b = s.barbarians; b.nextDay = s.day + I().noticeDays; const seq = b.seq;
  barbarianDay(s, continentMapV191);
  assert.equal(b.notice, null); assert.equal(b.invasion, null); assert.equal(b.seq, seq);
  assert.ok(b.history.some(h => h.blocked === 'no-border' && h.targetId === 'aurel'));
  const ev = s.events.find(e => e.type === 'barbarian-postponed' && e.reason === 'no-border');
  assert.ok(ev && ev.nationId === 'aurel');
  assert.ok(b.nextDay > s.day + I().noticeDays, 'report');
});

test('V19.6 : invasion — elle part d’une terre ENCORE barbare voisine de la cible, et ne vise ensuite que des voisines', () => {
  const s = game();
  dominate(s, 'aurel');
  const r = entryRoute(s, continentMapV191, 'aurel');
  assert.ok(['b05', 'b06'].includes(r.fromId));
  assert.ok(continentMapV191.provinces.find(p => p.id === r.fromId).landConnections.includes(r.toId));
  assert.equal(s.provinces[r.toId].ownerId, 'aurel');
  // b05 reprise par Valmorne : l'entrée ne peut venir que de b06.
  give(s, ['b05'], 'valmorne');
  assert.equal(entryRoute(s, continentMapV191, 'aurel').fromId, 'b06');
  // Préavis donné depuis b06, puis b06 reprise avant le départ : l'invasion est annulée (aucune autre frontière).
  const b = s.barbarians; b.nextDay = s.day + I().noticeDays;
  barbarianDay(s, continentMapV191);
  assert.equal(b.notice?.fromId, 'b06');
  give(s, ['b06'], 'roc-epine');
  s.day = b.notice.launchDay;
  barbarianDay(s, continentMapV191);
  assert.equal(b.invasion, null, 'pas de départ depuis une terre qui n’est plus barbare');
  assert.ok(s.events.some(e => e.type === 'barbarian-postponed' && e.reason === 'no-border' && e.cancelled));
});

test('V19.6 : invasion — même règle sur l’ancienne carte V19 (12 provinces barbares)', () => {
  const s = game(continentMapV19);
  const map = continentMapV19;
  const n = 'aurel';
  const wildNear = barbarianProvinces(s).filter(b => map.provinces.find(p => p.id === b).landConnections.some(id => s.provinces[id].ownerId === n));
  give(s, wildNear, 'valmorne');
  assert.equal(entryRoute(s, map, n), null);
});

test('V19.6 : attaquer une terre barbare = guerre avec les Barbares ; frappé par une invasion aussi ; rouge sur la carte', () => {
  const s = game(); s.controllers.valmorne = 'human';
  assert.equal(atWarWithBarbarians(s, 'valmorne'), false);
  const sheet0 = barbarianSheetView(s, continentMapV191, 'b05');
  assert.ok(sheet0.chips.some(t => /entrer en guerre avec eux pour toujours/.test(t)) && !sheet0.atWar);
  // Attaque réelle de b05 depuis c02.
  const r = E.queueMoveOrder(s, continentMapV191, { nationId: 'valmorne', fromId: 'c02', toId: 'b05', units: { ...s.provinces.c02.units } });
  assert.ok(r.ok, r.error);
  for (let i = 0; i < 40 && !atWarWithBarbarians(s, 'valmorne'); i++) E.advanceDay(s, continentMapV191);
  assert.equal(atWarWithBarbarians(s, 'valmorne'), true);
  assert.ok(s.events.some(e => e.type === 'barbarian-war' && e.nationId === 'valmorne'));
  const sheet = barbarianSheetView(s, continentMapV191, 'b06');
  assert.ok(sheet.atWar && sheet.chips.some(t => t.startsWith('⚔ EN GUERRE')));
  assert.ok(territoryBorders(s, continentMapV191).some(g => g.kind === 'war' && g.nationId === 'barbares'), 'liseré rouge');
  const t = barbarianEventText({ type: 'barbarian-war', nationId: 'valmorne' }, 'valmorne', x => x, x => x);
  assert.match(t.text, /ni paix, ni trêve, ni alliance/);
  // Invasion lancée contre Aurel → Aurel en guerre avec les Barbares.
  const s2 = game(); dominate(s2, 'aurel'); const b = s2.barbarians; b.nextDay = s2.day + I().noticeDays;
  barbarianDay(s2, continentMapV191); s2.day = b.notice.launchDay; barbarianDay(s2, continentMapV191);
  assert.ok(b.invasion && atWarWithBarbarians(s2, 'aurel'));
});

test('V19.6 : aucune alliance, aide ni proposition ne peut viser les Barbares', () => {
  const s = game();
  enterBarbarianWar(s, 'valmorne');
  for (const action of ['alliance', 'ceasefire', 'peace', 'war']) {
    const r = E.queueDiplomaticOrder(s, { nationId: 'valmorne', target: 'barbares', action });
    assert.equal(r.ok, false, action);
  }
  assert.equal(enterBarbarianWar(s, 'barbares'), false, 'les Barbares ne sont pas une nation');
  assert.ok(!Object.keys(s.nations).includes('barbares'));
});

// --- 2. Victoire solo -------------------------------------------------------------------------------------------------
test('V19.6 : BUG victoire solo — 5 capitales + toutes les terres barbares, un autre dirigeant tient encore 3 provinces : pas de victoire', () => {
  const s = game();
  // Cas réel de Jack : le joueur tient tout, terres barbares comprises, sauf 3 provinces d'un autre dirigeant (pas sa capitale).
  const keep = ['c14', 'c15', 'c16'];
  give(s, Object.keys(s.provinces).filter(id => !keep.includes(id)), 'valmorne');
  give(s, keep, 'oroel');
  for (const n of NATIONS) if (n !== 'valmorne' && n !== 'oroel') s.nations[n].eliminated = true;
  assert.equal(E.capitalsVictor(s), 'valmorne', 'il tient bien les 5 capitales (ancienne victoire)');
  assert.equal(dailyEnd(s, []), null, 'avant V19.6 : fin « capitals »');
  assert.ok(!s.gameOver);
  const ev = s.events.find(e => e.type === 'victory-remaining');
  assert.ok(ev && ev.nationId === 'valmorne' && ev.left === 3 && ev.barbarians === 0);
  assert.deepEqual(victoryBlockers(s, 'valmorne'), keep);
  const t = victoryRemainingText(ev, 'valmorne', x => x, x => x);
  assert.match(t.short, /Encore 3 provinces à conquérir/);
  // Il prend les 3 dernières : conquête.
  give(s, keep, 'valmorne'); s.nations.oroel.eliminated = true;
  const go = dailyEnd(s, []);
  assert.equal(go.reason, 'conquest'); assert.equal(go.winnerId, 'valmorne'); assert.equal(go.barbariansSubdued, true);
});

test('V19.6 : victoire solo — dernière nation debout mais une terre barbare reste : pas de victoire ; tout pris : conquête', () => {
  const s = game();
  give(s, Object.keys(s.provinces).filter(id => id !== 'b01'), 'aurel');
  for (const n of NATIONS) if (n !== 'aurel') s.nations[n].eliminated = true;
  assert.equal(dailyEnd(s, []), null);
  assert.deepEqual(provincesLeftToConquer(s, 'aurel'), ['b01']);
  assert.ok(['capitals', 'last-nation'].includes(s.events.find(e => e.type === 'victory-remaining')?.why));
  give(s, ['b01'], 'aurel');
  assert.equal(conquestVictor(s), 'aurel');
  const go = dailyEnd(s, []);
  assert.equal(go.reason, 'conquest'); assert.equal(go.winnerId, 'aurel', 'une IA gagne aussi par la conquête totale');
});

test('V19.6 : victoire solo — carte des îles : tout le territoire sauf l’île mystérieuse ; 5 capitales ne suffisent plus', async () => {
  const { mapById, ISLANDS_MAP_ID } = await import('../src/map/maps.js');
  const map = mapById(ISLANDS_MAP_ID);
  const s = E.createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'iles', difficulty: 'normal' });
  for (const n of NATIONS) s.provinces[s.nations[n].capitalId].ownerId = 'valmorne';
  assert.equal(dailyEnd(s, []), null);
  const island = Object.keys(s.provinces).find(id => s.provinces[id].ownerId == null);
  give(s, Object.keys(s.provinces).filter(id => id !== island), 'valmorne');
  for (const n of NATIONS) if (n !== 'valmorne') s.nations[n].eliminated = true;
  assert.equal(dailyEnd(s, [])?.reason, 'conquest');
});

test('V19.6 : fins — chrono, défaite, alliance inchangés ; textes de fin, palmarès, jetons', () => {
  const s = game();
  s.day = E.gameDaysOf ? E.gameDaysOf(s) : RULES.realtime.gameDays.normal;
  assert.equal(dailyEnd(s, []).reason, 'turn-limit');
  const s2 = game(); s2.controllers.valmorne = 'human';
  give(s2, owned(s2, 'valmorne'), 'roc-epine'); s2.nations.valmorne.eliminated = true;
  assert.equal(dailyEnd(s2, []).reason, 'player-eliminated');
  const go = { reason: 'conquest', winnerId: 'valmorne', day: 4000, barbariansSubdued: true };
  assert.match(realtimeEndWhy(go, { me: 'valmorne', name: x => x }), /tout le territoire.*terres barbares comprises/);
  assert.match(realtimeEndKicker(go), /CONQUÊTE DU MONDE/);
  assert.equal(endVerdict(go, { me: 'valmorne' }).id, 'total');
  assert.equal(endVerdict(go, { me: 'aurel' }).id, 'defeat');
  assert.equal(victoryTokensOf({ won: true, reason: 'conquest' }), 2);
  assert.ok(TITLES.find(t => t.id === 'maitre-arken').earned({ won: true, reason: 'conquest' }));
});

test('V19.6 : textes — but du jeu, aide « Fin de partie », bulle et tutoriel : tout le territoire, sans chiffre en dur', () => {
  const years = new Date(2026, 0, 1) && (RULES.realtime.gameDays.normal / 365.25) | 0;
  assert.match(goalText(continentMapV191), /terres barbares/);
  assert.doesNotMatch(goalText(), /barbares/);
  assert.match(soloVictoryText(), /tout le territoire/);
  for (const text of [endgameHelpText(), guideForMap(continentMapV191).find(x => x.id === 'endgame').text, TUTORIAL_GUIDE.find(x => x.id === 'endgame').text, TUTORIAL_TIPS.fin.text, TUTORIAL_STEPS[0].text]) {
    assert.doesNotMatch(text, /5 capitales|cinq capitales/, text);
    assert.match(text, /tout (le territoire|Arken)/, text);
  }
  assert.match(endgameHelpText(), new RegExp(`${years} ans`));
  assert.match(guideForMap(continentMapV191).find(x => x.id === 'endgame').text, /terres barbares/);
  const src = readFileSync(join(root, 'src/domain/victory-texts.js'), 'utf8');
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /\b20 ans|\b7 ans|\b15 jours/, 'aucun chiffre en dur');
});

// --- 3. Traversées ----------------------------------------------------------------------------------------------------
const CROSS = continentMapV191;
test('V19.6 : itinéraire — sans allowWar, aucune traversée d’une nation (inchangé) ; avec, le moins de guerres possible', () => {
  const s = game();
  assert.equal(planItinerary(CROSS, s, 'valmorne', 'c04', 'c12'), null, 'c12 (Noireflamme) n’est atteignable qu’en traversant');
  assert.ok(!reachableProvinces(CROSS, s, 'valmorne', 'c04').has('c12'));
  const plan = planItinerary(CROSS, s, 'valmorne', 'c04', 'c12', { allowWar: true });
  assert.equal(plan.path.length, 3);
  assert.equal(plan.crossings.length, 1);
  assert.ok(['c06', 'c20'].includes(plan.crossings[0].provinceId));
  assert.ok(reachableProvinces(CROSS, s, 'valmorne', 'c04', { allowWar: true }).has('c12'));
  // Une traversée alliée n'est pas une guerre.
  const ally = plan.crossings[0].ownerId;
  s.diplomacy.treaties.push({ type: 'alliance', parties: ['valmorne', ally], active: true });
  const p2 = planItinerary(CROSS, s, 'valmorne', 'c04', 'c12', { allowWar: true });
  assert.equal(p2.crossings.length, 0);
});

test('V19.6 : traversée — l’armée prend B (guerre avec son propriétaire), puis C ; toutes les troupes finissent en C', () => {
  const s = game(); s.controllers.valmorne = 'human';
  // Garnisons faibles en c06 (Roc-Épine) et c12 (Noireflamme), Valmorne très fort en c04 ; c20 (Aurel) très fort pour forcer c06.
  s.provinces.c06.units = { infantry: 20, cavalry: 0, armor: 0, artillery: 0 };
  s.provinces.c12.units = { infantry: 20, cavalry: 0, armor: 0, artillery: 0 };
  s.provinces.c20.units = { infantry: 5000, cavalry: 0, armor: 0, artillery: 0 };
  s.provinces.c04.units = { infantry: 3000, cavalry: 0, armor: 0, artillery: 0 };
  for (const id of ['c06', 'c12']) s.provinces[id].buildings.fort = 0;
  const r = queueRouteOrder(s, CROSS, { nationId: 'valmorne', fromId: 'c04', toId: 'c12', units: { infantry: 3000 }, allowWar: true });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.plan.path, ['c04', 'c06', 'c12']);
  assert.equal(E.pairWar?.(s, 'valmorne', 'roc-epine') ?? false, false, 'pas de guerre avant l’assaut');
  for (let i = 0; i < 200 && s.provinces.c12.ownerId !== 'valmorne'; i++) E.advanceDay(s, CROSS);
  const tookB = s.events.find(e => e.type === 'conquest' && e.provinceId === 'c06' && (e.newOwnerId || e.attacker) === 'valmorne');
  assert.ok(tookB, 'B prise');
  assert.equal(s.provinces.c12.ownerId, 'valmorne', 'C prise');
  const leg = s.events.find(e => e.type === 'march-departed' && e.nationId === 'valmorne' && e.fromId === 'c06' && e.toId === 'c12');
  assert.ok(leg && leg.day >= tookB.day, 'repart de B vers C après la prise');
  assert.ok(s.events.some(e => e.type === 'diplomacy' && e.relation === 'war' && e.nationId === 'valmorne' && e.target === 'roc-epine'), 'guerre avec le propriétaire de B');
  const troopsIn = id => Object.values(s.provinces[id].units).reduce((a, b) => a + b, 0);
  if (s.provinces.c06.ownerId === 'valmorne') assert.equal(troopsIn('c06'), 0, 'aucune garnison laissée en B');
  assert.ok(leg.amount > 2000, `toutes les troupes partent vers C (${leg.amount})`);
  assert.ok(troopsIn('c12') > 1500, `les troupes sont stationnées en C (${troopsIn('c12')})`);
});

test('V19.6 : traversée — repoussée en B, l’armée se replie et ne va pas plus loin ; B passée à une autre nation : arrêt', () => {
  const s = game(); s.controllers.valmorne = 'human';
  s.provinces.c06.units = { infantry: 5000, cavalry: 0, armor: 0, artillery: 0 };
  s.provinces.c20.units = { infantry: 9000, cavalry: 0, armor: 0, artillery: 0 };
  s.provinces.c04.units = { infantry: 300, cavalry: 0, armor: 0, artillery: 0 };
  const r = queueRouteOrder(s, CROSS, { nationId: 'valmorne', fromId: 'c04', toId: 'c12', units: { infantry: 300 }, allowWar: true });
  assert.ok(r.ok, r.error);
  for (let i = 0; i < 120; i++) E.advanceDay(s, CROSS);
  assert.notEqual(s.provinces.c12.ownerId, 'valmorne');
  assert.ok(!(s.marches || []).some(m => m.nationId === 'valmorne' && m.toId === 'c12'));
  // Propriétaire de B changé après l'ordre : l'armée s'arrête à l'étape amie (continueRoute refuse).
  const s2 = game();
  const { continueRoute } = await_import_itinerary;
  give(s2, ['c06'], 'oroel');
  const out = continueRoute(s2, CROSS, { nationId: 'valmorne', route: ['c06', 'c12'], finalId: 'c12', crossings: { c06: 'roc-epine' } }, 'c04', { units: { infantry: 10 } });
  assert.equal(out, null);
  assert.ok(s2.events.some(e => e.type === 'route-stopped'));
});
import * as itineraryModule from '../src/domain/realtime/itinerary.js';
const await_import_itinerary = itineraryModule;

test('V19.6 : nouveau module en cache hors ligne', () => {
  assert.match(readFileSync(join(root, 'sw.js'), 'utf8'), /victory-texts\.js/);
  assert.match(readFileSync(join(root, 'tests/helpers/sources.js'), 'utf8'), /victory-texts\.js/);
});
