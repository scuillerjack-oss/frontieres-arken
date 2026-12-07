// V18.0.1 — campagne de contrôle et corrections (docs/V18-cahier-des-charges.md, section « V18.0.1 »).
// Aucune nouvelle règle : seulement des défauts relevés par les relectures, les batteries et le parcours dans Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay, executePendingOrders } from '../src/domain/realtime/day.js';
import { queueMoveOrder } from '../src/domain/engine/orders.js';
import { recallConvoy, recallMarch } from '../src/domain/realtime/marches.js';
import { movingArmy, queueRedirectOrder } from '../src/domain/realtime/redirect.js';
import { convoyTokens, marchTokens } from '../src/presentation/realtime-view.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers/sources.js';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { queueGroup } from '../src/domain/realtime/joint.js';
import { prudentEstimate } from '../src/domain/vision.js';
import { FULL_LENGTHS } from '../src/domain/palmares.js';
import { LAND_ONLY_MAP_IDS, NO_SEA_REFUSAL, landOnlyGame, queueConstruction, recruitmentRefusal } from '../src/domain/engine/orders.js';
import { mapById, MAP_CHOICES } from '../src/map/maps.js';
import { continentMap } from '../src/map/arken-v18-continent.js';

const read = f => readFileSync(join(root, f), 'utf8');

const AI = ['roc-epine', 'noireflamme', 'oroel', 'aurel'];
const ME = 'valmorne';
function game(seed = 'v18-0-1') {
  const s = createRealtimeGame({ map, playerNationId: ME, seed });
  for (const id of AI) s.controllers[id] = 'human';
  return s;
}
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const days = (s, n) => { for (let i = 0; i < n && !s.gameOver; i++) advanceDay(s, map); };
const send = (s, fromId, toId, units) => {
  const r = queueMoveOrder(s, map, { nationId: ME, fromId, toId, units }); assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
};
const redirect = (s, armyKind, armyId, toId) => {
  const r = queueRedirectOrder(s, map, { nationId: ME, armyKind, armyId, toId }); assert.equal(r.ok, true, r.error); executePendingOrders(s, map); return r;
};

// --- Rappel = vrai demi-tour en place (BLOQUANT relevé à la relecture de la PR #61) --------------------------------------
test('V18.0.1 : rappel puis redirection vers l’ancienne cible — jamais avant l’arrivée d’origine (marche)', () => {
  for (const [elapsed, wait] of [[6, 0], [6, 1], [10, 3], [1, 0], [15, 2]]) {
    const s = game();
    send(s, 'p01', 'p02', { infantry: 40 }); // Valmorne → Sylvaren (à soi)
    const m = s.marches[0], arrive = m.arriveDay, total = m.arriveDay - m.startDay;
    days(s, elapsed);
    const f0 = marchTokens(s, map, ME, new Set()).find(t => t.id === m.id).fraction;
    const r = recallMarch(s, { nationId: ME, marchId: m.id });
    assert.equal(r.arriveDay, s.day + elapsed, 'le retour dure le temps déjà parcouru');
    const back = s.marches.find(x => x.returning);
    assert.equal(back.arriveDay - back.startDay, total, 'même route entière, parcourue en sens inverse');
    const f1 = marchTokens(s, map, ME, new Set()).find(t => t.id === back.id).fraction;
    assert.ok(Math.abs((1 - f1) - f0) < 1e-9, `l’icône fait demi-tour sur place (${f0} → ${1 - f1})`);
    days(s, wait);
    const rr = redirect(s, 'march', back.id, 'p02');
    assert.ok(s.day + rr.days >= arrive, `redirigée après ${elapsed} + ${wait} j : arrivée ${s.day + rr.days} ≥ ${arrive}`);
    while (movingArmy(s, ME, 'march', back.id)) advanceDay(s, map);
    assert.ok(s.day + 1 >= arrive, 'arrivée réelle pas avant l’arrivée d’origine');
  }
});

test('V18.0.1 : rappel puis redirection vers l’ancienne cible — jamais avant l’arrivée d’origine (convoi)', () => {
  for (const [elapsed, wait] of [[10, 0], [10, 4], [25, 1], [39, 0]]) {
    const s = game();
    send(s, 'p03', 'p13', { infantry: 30 }); // Branvale → Kerbrume, par la mer
    const t = s.transports[0], arrive = t.arriveDay, T = t.turns;
    days(s, elapsed);
    const k0 = convoyTokens(s, map, ME, new Set()).find(x => x.id === t.id);
    const r = recallConvoy(s, { nationId: ME, convoyId: t.id });
    assert.equal(r.arriveDay, s.day + elapsed);
    const back = s.transports[0];
    assert.equal(back.turns, T, 'même route entière, en sens inverse');
    const k1 = convoyTokens(s, map, ME, new Set()).find(x => x.id === back.id);
    assert.ok(Math.hypot(k1.x - k0.x, k1.y - k0.y) < 30, `le convoi fait demi-tour sur place (${k0.x},${k0.y} → ${k1.x},${k1.y})`);
    days(s, wait);
    const rr = redirect(s, 'convoy', back.id, 'p13');
    assert.ok(s.day + rr.days >= arrive, `redirigé après ${elapsed} + ${wait} j : arrivée ${s.day + rr.days} ≥ ${arrive}`);
  }
});

test('V18.0.1 : convoi renvoyé après une rupture d’alliance puis redirigé vers son ancienne cible — jamais avant', () => {
  const s = game();
  ally(s, ME, 'roc-epine');
  send(s, 'p03', 'p07', { infantry: 40 });
  const t = s.transports[0], arrive = t.arriveDay;
  days(s, 10);
  s.diplomacy.treaties.find(x => x.type === 'alliance').active = false;
  days(s, 31);
  const ret = s.transports.find(x => x.nationId === ME && x.returning);
  assert.ok(ret);
  const rr = redirect(s, 'convoy', ret.id, 'p07');
  assert.ok(s.day + rr.days >= arrive);
});

test('V18.0.1 : convoi qui a changé de cap puis rappelé — il repart de là où il est, puis jamais de raccourci vers l’ancienne cible', () => {
  const s = game();
  send(s, 'p03', 'p07', { infantry: 30 }); // 40 jours
  const t = s.transports[0], arrive7 = t.arriveDay;
  days(s, 20);
  redirect(s, 'convoy', t.id, 'p13'); // changement de cap vers Oroël
  days(s, 5);
  const k0 = convoyTokens(s, map, ME, new Set()).find(x => x.id === t.id);
  const r = recallConvoy(s, { nationId: ME, convoyId: t.id }, map);
  assert.equal(r.ok, true);
  const back = s.transports[0];
  const k1 = convoyTokens(s, map, ME, new Set()).find(x => x.id === back.id);
  assert.ok(Math.hypot(k1.x - k0.x, k1.y - k0.y) < 6, `pas de saut (${k0.x},${k0.y} → ${k1.x},${k1.y})`);
  assert.equal(back.seaFrom, 'p03', 'port de départ gardé');
  const rr = redirect(s, 'convoy', back.id, 'p07');
  assert.ok(s.day + rr.days >= arrive7, `vers Roc-Épine : ${s.day + rr.days} ≥ ${arrive7}`);
});

// --- Relectures V17.18 (mineurs) ---------------------------------------------------------------------------------------
test('V18.0.1 : ⚑ « réunies » annoncé le jour où la dernière armée arrive (ni avant, ni après) — vérifié, pas de décalage', () => {
  for (const [toId, members] of [['p03', [['p01', 100], ['p04', 30]]], ['p02', [['p03', 30], ['p04', 30]]], ['p13', [['p01', 150], ['p02', 150], ['p04', 150]]]]) {
    const s = game('multi');
    s.provinces.p02.units.infantry = 200; s.provinces.p04.units.infantry = 200;
    const r = queueGroup(s, map, { nationId: ME, toId, members: members.map(([fromId, n]) => ({ type: 'province', fromId, units: { infantry: n } })), mode: 'rally' });
    assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
    const mine = () => [...s.marches, ...s.transports].filter(x => x.nationId === ME).length + s.orders.filter(o => o.status === 'pending' && o.nationId === ME).length;
    let gathered = null, arrived = null;
    while (s.day < r.arriveDay + 5) {
      const d = s.day; advanceDay(s, map);
      if (gathered === null && s.events.some(e => e.type === 'group-gathered')) gathered = d;
      if (arrived === null && mine() === 0) arrived = d;
    }
    assert.equal(gathered, arrived, `${toId} : annonce le jour de la dernière arrivée`);
    assert.equal(gathered + 1, r.arriveDay, 'le jour annoncé à la création du groupe');
  }
});
test('V18.0.1 : redirection « suite » — la durée annoncée est la durée réelle, jusqu’au dernier jour de la marche', () => {
  for (let k = 0; k < 17; k++) {
    const s = game();
    send(s, 'p01', 'p02', { infantry: 40 });
    const m = s.marches[0];
    days(s, k);
    const before = s.provinces.p04.units.infantry;
    const r = redirect(s, 'march', m.id, 'p04'), d0 = s.day;
    while (s.provinces.p04.units.infantry === before && s.day - d0 < 200) advanceDay(s, map);
    assert.equal(s.day - d0, r.days, `après ${k} jours : annoncé ${r.days}`);
  }
});

// --- Relectures V17.20 (mineurs) ---------------------------------------------------------------------------------------
function onlyAllies(allies) {
  const s = game('v18-0-1-alliance');
  s.diplomacy.wars = [];
  for (const id of map.nations.map(n => n.id)) if (id !== ME && !allies.includes(id)) { s.nations[id].eliminated = true; for (const p of Object.values(s.provinces)) if (p.ownerId === id) p.ownerId = ME; }
  for (const a of allies) ally(s, ME, a);
  return s;
}
const untilOffer = (s, max) => { const d0 = s.day; while (s.day < d0 + max && !s.gameOver && !E.allianceVictoryPending(s)) advanceDay(s, map); };
test('V18.0.1 : « Continuer », puis une guerre et la paix entre deux alliés du joueur → la victoire en alliance est reproposée', () => {
  const s = onlyAllies(['roc-epine', 'aurel']);
  untilOffer(s, 30);
  assert.ok(E.allianceVictoryPending(s));
  E.answerAllianceVictory(s, false);
  untilOffer(s, 100);
  assert.equal(E.allianceVictoryPending(s), false, 'même situation : pas reposée');
  const war = { id: 'w-test', participants: ['roc-epine', 'aurel'], active: true, started: s.turn };
  s.diplomacy.wars.push(war);
  advanceDay(s, map);
  assert.equal(s.endOffer.allianceDeclined, undefined, 'la guerre change la situation : le refus est oublié');
  war.active = false;
  const from = s.day;
  untilOffer(s, 40);
  assert.ok(E.allianceVictoryPending(s), 'la paix revenue, 15 jours calmes : la question revient');
  assert.ok(s.day - from >= 15 && s.day - from <= 17);
  // La fin porte la date affichée dans la fenêtre (même convention que la paix générale).
  const shown = s.day;
  E.answerAllianceVictory(s, true);
  assert.equal(s.gameOver.day, shown);
});
test('V18.0.1 : garnison estimée plafonnée à × 2 (fin des 15 ans) — identique avant, plus de gonflement jusqu’en 2046', () => {
  const s = game();
  const at = day => { s.day = day; return prudentEstimate(s, 'p07').units.infantry; };
  const base = (() => { s.day = 0; return prudentEstimate(s, 'p07').units.infantry; })();
  assert.equal(at(RULES.realtime.formerGameDays), at(RULES.realtime.gameDays.normal), 'même estimation au 31/12/2041 et au 31/12/2046');
  assert.ok(at(RULES.realtime.formerGameDays) <= 2 * base + 1);
  assert.ok(at(2000) < at(4000), 'elle grandit toujours pendant les 15 premières années');
  assert.equal(RULES.realtime.vision.referenceDays, RULES.realtime.formerGameDays);
});
test('V18.0.1 : 5479 n’est plus écrit en dur (constante RULES.realtime.formerGameDays)', () => {
  assert.equal(RULES.realtime.formerGameDays, 5479); assert.equal(E.formatDate(RULES.realtime.formerGameDays), '31 décembre 2041');
  assert.ok(FULL_LENGTHS.includes(5479));
  for (const f of ['src/domain/palmares.js', 'src/presentation/palmares-view.js', 'src/domain/vision.js']) assert.doesNotMatch(read(f), /\b5479\b/, f);
});
test('V18.0.1 : le Traître ne pose jamais son dernier coup et une aide piégée le même jour', () => {
  const src = read('src/domain/engine/ai.js');
  assert.match(src, /arch === 'traitre' && !lastStrike \? traitorPlant\(/);
  // Vraie partie : le dernier allié Traître, plus fort, trahit ; au plus une trahison par jour.
  const s = onlyAllies(['roc-epine']);
  s.controllers['roc-epine'] = 'ai'; s.leaders['roc-epine'].archetype = 'traitre';
  s.diplomacy.treaties[s.diplomacy.treaties.length - 1].started = 0;
  s.turn = 60; s.day = 1771;
  for (const p of map.provinces) if (s.provinces[p.id].ownerId === ME) for (const k of Object.keys(s.provinces[p.id].units)) s.provinces[p.id].units[k] = Math.floor(s.provinces[p.id].units[k] * .3);
  const start = s.day;
  while (s.day < start + 20 && !s.gameOver && !E.allianceVictoryPending(s)) {
    const from = s.events.length; advanceDay(s, map);
    assert.ok(s.events.slice(from).filter(e => e.type === 'betrayal' && e.nationId === 'roc-epine').length <= 1);
    assert.ok(s.orders.filter(o => o.kind === 'diplomacy' && o.status === 'pending' && o.nationId === 'roc-epine' && o.action === 'break').length <= 1);
  }
});

// --- Relectures V18 (mineurs) ------------------------------------------------------------------------------------------
test('V18.0.1 : refus « Super-continent » décidé par la carte de la partie (mapId), îles inchangées', () => {
  assert.deepEqual([...LAND_ONLY_MAP_IDS], MAP_CHOICES.map(c => c.id).filter(id => mapById(id).landOnly), 'même liste que le registre des cartes');
  const c = createRealtimeGame({ map: continentMap, playerNationId: ME, seed: 'v18-0-1-c' });
  assert.equal(landOnlyGame(c), true);
  assert.equal(queueConstruction(c, { nationId: ME, provinceId: 'c01', type: 'port' }).error, NO_SEA_REFUSAL);
  assert.equal(recruitmentRefusal(c, { nationId: ME, provinceId: 'c01', type: 'warship' }), NO_SEA_REFUSAL);
  const s = game();
  assert.equal(landOnlyGame(s), false);
  for (const p of Object.values(s.provinces)) p.portSite = false; // même sans aucun point de port, une partie des îles n'est pas « Super-continent »
  assert.notEqual(queueConstruction(s, { nationId: ME, provinceId: 'p01', type: 'port' }).error, NO_SEA_REFUSAL);
  assert.notEqual(recruitmentRefusal(s, { nationId: ME, provinceId: 'p01', type: 'warship' }), NO_SEA_REFUSAL);
});
test('V18.0.1 : aide qui marche chez l’allié — règle du super-continent seulement (îles identiques à la V17.20)', () => {
  assert.match(read('src/domain/engine/ai-help.js'), /const moving = Boolean\(map\.landOnly\) && \(state\.marches/);
});
test('V18.0.1 : l’accueil ne change pas la carte affichée (seule la reprise passe sur la carte de la sauvegarde)', () => {
  const flow = read('src/presentation/ui/game-flow.js'), session = read('src/presentation/ui/session.js');
  assert.equal((flow.match(/saved=resumableSave\(raw\)/g) || []).length, 2, 'accueil et démarrage : vérification seule');
  assert.match(flow, /continueSavedGame\(\)\{stopTuto\(\);setState\(hydrateState\(load\(\)\)\)/, 'Continuer : la carte de la sauvegarde');
  assert.match(session, /export const resumableSave = value => Boolean\(value && value\.nations && value\.provinces && isKnownMapId\(value\.mapId\)\)/);
});

// --- Décision de Jack (07/12/2026, 7 h 45) : jetons de fin de partie ---------------------------------------------------
import { recordFinishedGame, VICTORY_TOKENS } from '../src/domain/palmares.js';
import { createProfile, sanitizeProfile } from '../src/domain/profile.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { endTokensHtml } from '../src/presentation/palmares-view.js';
import { boostScreenHtml } from '../src/presentation/boosts-screen.js';
const ended = (reason, winnerId = ME, seed = `fin-${reason}`) => { const s = game(seed); s.day = 3000; E.endRealtimeGame(s, reason, winnerId); return s; };
test('V18.0.1 jetons : victoire totale +2, victoire en alliance +1 ; rien en défaite, au chrono, à la paix, pour une IA gagnante', () => {
  assert.deepEqual({ ...VICTORY_TOKENS }, { total: 2, alliance: 1 });
  const p = createProfile();
  assert.equal(recordFinishedGame(p, ended('capitals')).tokens, 2); assert.equal(p.tokens, 2);
  assert.equal(recordFinishedGame(p, ended('last-nation')).tokens, 2); assert.equal(p.tokens, 4);
  const a = onlyAllies(['roc-epine']); untilOffer(a, 30); E.answerAllianceVictory(a, true);
  assert.equal(a.gameOver.reason, 'alliance');
  const r = recordFinishedGame(p, a);
  assert.equal(r.tokens, 1); assert.equal(p.tokens, 5);
  assert.ok(r.titles.length >= 0 && p.palmares.winsAlliance === 1);
  for (const [reason, w] of [['player-eliminated', 'aurel'], ['turn-limit', ME], ['turn-limit', 'aurel'], ['peace', ME], ['capitals', 'aurel']])
    assert.equal(recordFinishedGame(p, ended(reason, w, `fin-${reason}-${w}`)).tokens, 0, `${reason} / ${w}`);
  assert.equal(p.tokens, 5); assert.equal(p.earned.victories, 5);
  assert.equal(sanitizeProfile(JSON.parse(JSON.stringify(p))).earned.victories, 5, 'compteur gardé dans le profil');
  assert.ok(recordFinishedGame(createProfile(), ended('capitals', ME, 'maitre')).titles.includes('maitre-arken'), 'le titre de la victoire totale reste');
});
test('V18.0.1 jetons : une seule fois par partie (écran rouvert, sauvegarde rechargée), jamais en tutoriel', () => {
  const p = createProfile(), s = ended('capitals');
  assert.equal(recordFinishedGame(p, s).tokens, 2);
  const again = recordFinishedGame(p, s);
  assert.equal(again.counted, false); assert.equal(again.tokens, 2, 'l’écran rouvert rappelle le gain…'); assert.equal(p.tokens, 2, '…sans le redonner');
  const reloaded = decodeRealtimeSave(encodeSave(s)).state;
  assert.ok(reloaded?.gameOver);
  assert.equal(recordFinishedGame(p, reloaded).counted, false); assert.equal(p.tokens, 2, 'partie chargée déjà terminée : rien de plus');
  const sp = sanitizeProfile(JSON.parse(JSON.stringify(p)));
  assert.equal(recordFinishedGame(sp, reloaded).counted, false); assert.equal(sp.tokens, 2, 'profil relu : rien de plus');
  const t = ended('capitals', ME, 'tuto'); t.tutorialMode = true;
  const q = createProfile();
  assert.equal(recordFinishedGame(q, t).tokens, 0); assert.equal(q.tokens, 0);
});
test('V18.0.1 jetons : affichés sur l’écran de fin et dans « Atouts & missions »', () => {
  assert.match(endTokensHtml(2), /\+2 jetons d’atout/); assert.match(endTokensHtml(1), /\+1 jeton d’atout</); assert.equal(endTokensHtml(0), '');
  assert.match(read('src/presentation/ui/turn-flow.js'), /\$\{endTokensHtml\(record\.tokens\)\}\$\{endTitlesHtml\(record\.titles\)\}\$\{finalRankingHtml\(/);
  assert.match(boostScreenHtml(createProfile(), '2026-12-07'), /victoire rapporte aussi des jetons : \+2 pour une victoire totale, \+1 pour une victoire en alliance/);
});

// --- Décision de Jack (07/12/2026, 7 h 45) : lignes maritimes invisibles ------------------------------------------------
test('V18.0.1 : aucune ligne sur la mer — routes, flèches d’ordre par mer, trajet d’un convoi ; armées par la terre inchangées', () => {
  const view = read('src/presentation/ui/map-view.js'), units = read('src/presentation/ui/map-units-layer.js');
  assert.match(view, /export const SHOW_SEA_LINES=false;/);
  assert.match(view, /if\(SHOW_SEA_LINES\)map\.seaLanes\.forEach\(lane=>routeLayer\.push\(seaLane\(lane\)\)\);/, 'routes entre ports et vers l’île : non dessinées');
  assert.equal((view.match(/seaLanes\.forEach/g) || []).length, 1);
  assert.match(view, /playerOrderArrows\(state,map\)\.filter\(o=>SHOW_SEA_LINES\|\|o\.routeType!=='sea'\)/, 'pas de flèche d’ordre sur la mer');
  assert.match(view, /m\.own&&SHOW_SEA_LINES\)\{g\.append\(E\('path'/); assert.match(view, /if\(SHOW_SEA_LINES\)for\(const p of m\.stages\)/); assert.match(view, /at\.shifted&&SHOW_SEA_LINES/);
  assert.match(units, /if \(t\.kind !== 'convoy'\) routes\.append\(routeOf\(t\)\); icons\.append\(tokenOf\(t\)\);/, 'convoi : icône seule ; armée : trajet et icône');
  // Les convois restent des icônes qui avancent, avec leurs jours.
  const s = game();
  send(s, 'p03', 'p13', { infantry: 30 });
  days(s, 5);
  const tok = convoyTokens(s, map, ME, new Set()).find(t => t.kind === 'convoy');
  assert.ok(tok && Number.isFinite(tok.x) && tok.arriveDay > s.day);
});

// --- Trouvé par la batterie (îles, Difficile, graine v1801-3, jour 3 127) ------------------------------------------------
import { fightAssault } from '../src/domain/engine/battles.js';
import { addStationed } from '../src/domain/passage.js';
import { normalizeForce } from '../src/domain/combat.js';
test('V18.0.1 : bataille avec des alliés stationnés — aucune unité ne passe d’une nation à l’autre par les arrondis', () => {
  let cases = 0;
  for (let i = 0; i < 300; i++) {
    const s = game(`arrondi-${i}`);
    ally(s, ME, 'roc-epine'); ally(s, ME, 'aurel');
    s.diplomacy.wars.push({ id: 'w', participants: ['oroel', ME], active: true, started: 0 });
    const p = s.provinces.p02, r = n => (i * 7919 + n * 104729) % 37;
    p.units = { infantry: 20 + r(1), cavalry: r(2) % 3, armor: r(3) % 2, artillery: r(4) % 2 }; p.buildings.fort = 0;
    addStationed(s, 'roc-epine', 'p02', normalizeForce({ units: { infantry: 10 + r(5), cavalry: 1 + r(6) % 4, armor: 1 + r(7) % 5, artillery: r(8) % 3 } }));
    addStationed(s, 'aurel', 'p02', normalizeForce({ units: { infantry: 5 + r(9), cavalry: 1 + r(10) % 3, armor: 1 + r(11) % 4, artillery: r(12) % 2 } }));
    const own0 = { ...p.units }, guest0 = Object.fromEntries(['roc-epine', 'aurel'].map(id => [id, { ...s.stationed.find(e => e.nationId === id).units }]));
    const atk = normalizeForce({ units: { infantry: 40 + r(13) * 3, cavalry: r(14) % 6, armor: r(15) % 6, artillery: r(16) % 4 } });
    const ctx = fightAssault(s, 'p02', [{ nationId: 'oroel', force: atk, mode: 'land', originIds: ['p13'], retreatTo: ['p13'] }], new Set(), { passes: 1 });
    if (!ctx || ctx.res.captured) continue;
    cases++;
    for (const k of ['infantry', 'cavalry', 'armor', 'artillery']) {
      assert.ok((p.units[k] || 0) <= own0[k], `cas ${i} : ${k} du propriétaire ${own0[k]} → ${p.units[k]}`);
      assert.ok(ctx.ownLosses[k] === own0[k] - (p.units[k] || 0), `cas ${i} : pertes ${k} du propriétaire exactes`);
      for (const id of ['roc-epine', 'aurel']) {
        const after = s.stationed.find(e => e.nationId === id && e.provinceId === 'p02')?.units?.[k] || 0;
        assert.equal(ctx.guestLosses[id][k], guest0[id][k] - after, `cas ${i} : pertes ${k} de ${id} exactes`);
      }
    }
  }
  assert.ok(cases > 50, `${cases} batailles tenues`);
});

// --- Trouvé par le parcours du tutoriel dans Chrome (Pixel 7, portrait) -------------------------------------------------
test('V18.0.1 tutoriel : une fenêtre restée ouverte (fiche de bataille) qui cache la cible → sa croix ✕ est surlignée', () => {
  const src = read('src/presentation/ui/tutorials.js');
  assert.match(src, /const el=sel\?document\.querySelector\(sel\):\(topDialog&&\(v\.targets\|\|\[\]\)\.length\?topDialog\.querySelector\('\.close\[data-close\]'\):null\);/);
  assert.match(read('index.html'), /<dialog id="actionDialog"><section><button class="close" data-close>×<\/button>/, 'la fiche de bataille a bien une croix .close[data-close]');
});
import { realtimeText } from '../src/presentation/realtime-view.js';
import { HELP_TURNS } from '../src/domain/alliances.js';
test('V18.0.1 : demande d’aide en temps réel — plus de « répond à la fin du tour » (parcours Chrome)', () => {
  const t = realtimeText(`Votre allié répond à la fin du tour, <b>selon son caractère</b>. Une aide acceptée dure ${HELP_TURNS} tours <b>une fois ses troupes arrivées</b>`);
  assert.doesNotMatch(t, /tour/);
  assert.match(t, /répond à sa prochaine décision \(10 jours au plus\)/);
  assert.match(t, new RegExp(`dure ${HELP_TURNS * RULES.realtime.daysPerPeriod} jours`), 'engagement : HELP_TURNS périodes de 30 jours');
  assert.match(read('src/presentation/ui/diplomacy-screen.js'), /Votre allié répond à la fin du tour/, 'texte du tour par tour, traduit par rtx');
});
test('V18.0.1 : message « Demande envoyée » en temps réel — plus de « Réponse à la fin du tour »', () => {
  assert.equal(realtimeText('Demande envoyée à Roc-Épine : vous défendre. Réponse à la fin du tour.'), 'Demande envoyée à Roc-Épine : vous défendre. Réponse à sa prochaine décision (10 jours au plus).');
  assert.match(read('src/presentation/ui/diplomacy-screen.js'), /toast\(rtx\(`Demande envoyée à/);
});
