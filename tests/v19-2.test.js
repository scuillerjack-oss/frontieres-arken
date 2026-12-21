// V19.2 — Caractères des dirigeants IA nettement distincts (docs/V19.2-cahier-des-charges.md) et remarques de la relecture V19.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { continentMapV191 as map } from '../src/map/maps.js';
import { barbarianProvinces, troopCount } from '../src/domain/barbarians.js';
import { hordeEncounters } from '../src/domain/realtime/invasions.js';
import { createMarch } from '../src/domain/realtime/marches.js';
import { combatValue, legacyForce } from '../src/domain/combat.js';
import { aiBarbarianAttacks } from '../src/domain/engine/ai-barbarians.js';
import { landThreat } from '../src/domain/engine/ai-naval.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';

const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const def = id => map.provinces.find(p => p.id === id);
const game = (seed = 'v192', nation = 'valmorne') => {
  const s = E.createRealtimeGame({ map, playerNationId: nation, seed, difficulty: 'normal' });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  return s;
};

// --- Remarques de la relecture V19.1 ---------------------------------------------------------------------------------

test('V19.2 (relecture V19.1, a) : victoire en alliance gardée par une vieille sauvegarde alors qu’il reste des Barbares — refusée et effacée', () => {
  const s = game('alliance-vieille');
  s.controllers.valmorne = 'human';
  for (const n of ['roc-epine', 'oroel', 'aurel']) s.nations[n].eliminated = true;
  for (const id of Object.keys(s.provinces)) if (s.provinces[id].ownerId && !['valmorne', 'noireflamme'].includes(s.provinces[id].ownerId)) s.provinces[id].ownerId = 'valmorne';
  s.diplomacy.treaties.push({ id: 't-test', type: 'alliance', parties: ['valmorne', 'noireflamme'], active: true, startTurn: s.turn });
  // Offre enregistrée avant la V19.1 (aucune règle sur les Barbares) : elle est encore dans la sauvegarde.
  s.endOffer = { ...(s.endOffer || {}), allianceSince: 10, allianceOfferDay: 25 };
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(E.allianceVictoryPending(back), true, 'offre lue dans la sauvegarde');
  const r = E.answerAllianceVictory(back, true);
  assert.equal(r.ok, false); assert.match(r.error, /Barbares/);
  assert.ok(!back.gameOver, 'la partie continue');
  assert.equal(E.allianceVictoryPending(back), false, 'offre effacée');
  assert.ok(!Number.isFinite(back.endOffer.allianceOfferDay) && !Number.isFinite(back.endOffer.allianceSince));
  assert.ok(barbarianProvinces(back).length > 0);
});

const hordeSetup = (phase = 'march') => {
  const s = game('croise-v192');
  const from = 'b02', to = def(from).landConnections.find(id => def(id).initialOwner === 'noireflamme');
  s.day = 900;
  s.barbarians.invasion = { id: 'h9', n: 9, targetId: 'noireflamme', units: { infantry: 600, cavalry: 100, armor: 0, artillery: 0 }, warships: 0, wounds: {}, phase,
    fromId: from, toId: to, startDay: 900, departDay: 900, arriveDay: 920, endDay: 1265, assaults: 0, nextAssaultDay: null, taken: [], start: 700 };
  s.barbarians.history.push({ n: 9, id: 'h9', day: 900, targetId: 'noireflamme', taken: [], outcome: null, endDay: null });
  return { s, from, to };
};

test('V19.2 (relecture V19.1, b) : horde anéantie sur le chemin du retour — pas de 2e message de fin de campagne', () => {
  // La campagne est finie et annoncée (goHome : « barbarian-retreat »), la horde rentre et croise une armée de la cible.
  const { s, from, to } = hordeSetup('return');
  Object.assign(s.barbarians.invasion, { fromId: to, toId: from, units: { infantry: 20, cavalry: 0, armor: 0, artillery: 0 } });
  s.barbarians.history.at(-1).outcome = 'campaign-end'; s.barbarians.history.at(-1).endDay = 899;
  s.events.push({ turn: s.turn, type: 'barbarian-retreat', nationId: 'noireflamme', target: 'noireflamme', provinceId: to, reason: 'campaign-end', amount: 20, taken: 0, homeId: from, public: true });
  createMarch(s, { nationId: 'noireflamme', fromId: from, toId: to, force: legacyForce({ units: { infantry: 900 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915 && s.barbarians.invasion; d++) { s.day = d; hordeEncounters(s, map, d); }
  assert.equal(s.barbarians.invasion, null, 'horde anéantie');
  assert.equal(s.events.filter(e => e.type === 'barbarian-retreat').length, 1, 'un seul message de fin');
  assert.equal(s.barbarians.history.at(-1).outcome, 'campaign-end', 'issue d’origine gardée');
  // En marche vers sa cible (campagne pas encore annoncée), l'anéantissement est annoncé une fois.
  const t = hordeSetup('march').s;
  t.barbarians.invasion.units = { infantry: 20, cavalry: 0, armor: 0, artillery: 0 };
  createMarch(t, { nationId: 'noireflamme', fromId: t.barbarians.invasion.toId, toId: t.barbarians.invasion.fromId, force: legacyForce({ units: { infantry: 900 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915 && t.barbarians.invasion; d++) { t.day = d; hordeEncounters(t, map, d); }
  assert.deepEqual(t.events.filter(e => e.type === 'barbarian-retreat').map(e => e.reason), ['destroyed']);
});

test('V19.2 (relecture V19.1, c) : attaque lointaine des Barbares — ni depuis une province menacée, ni en vidant la capitale', () => {
  const s = game('loin');
  const target = 'b01', near = new Set(def(target).landConnections);
  // Roc-Épine tient tout le continent sauf les provinces qui touchent b01 (à son allié Oroël) : aucune terre barbare voisine.
  for (const w of barbarianProvinces(s)) if (w !== target) s.provinces[w].ownerId = 'oroel';
  for (const p of map.provinces) if (p.id.startsWith('c')) s.provinces[p.id].ownerId = near.has(p.id) ? 'oroel' : 'roc-epine';
  s.diplomacy.treaties.push({ id: 't-allie', type: 'alliance', parties: ['roc-epine', 'oroel'], active: true, startTurn: s.turn });
  // Une province ennemie (Aurel, en guerre) menace la plus grosse armée de Roc-Épine.
  const foe = 'c10', threatened = def(foe).landConnections.find(id => s.provinces[id].ownerId === 'roc-epine'), cap = s.nations['roc-epine'].capitalId;
  s.provinces[foe].ownerId = 'aurel'; s.provinces[foe].units.infantry = 2500;
  s.diplomacy.wars.push({ participants: ['roc-epine', 'aurel'], active: true, started: s.turn });
  s.provinces[threatened].units.infantry = 3000; s.provinces[cap].units.infantry = 1200;
  assert.ok(landThreat(map, s, 'roc-epine', threatened) > 0 && !(landThreat(map, s, 'roc-epine', cap) > 0));
  assert.equal(aiBarbarianAttacks(s, map, 'roc-epine', { nature: 'conquerant', arch: 'conquerant', launched: 0, quota: 1, finishing: true }), 1);
  const o = s.orders.find(x => x.kind === 'move' && x.nationId === 'roc-epine' && x.finalId === target);
  assert.ok(o, 'ordre lointain vers la terre barbare');
  assert.notEqual(o.fromId, threatened, 'la province menacée garde son armée');
  assert.equal(o.fromId, cap);
  const left = Object.fromEntries(Object.entries(s.provinces[cap].units).map(([k, v]) => [k, v - (o.units[k] || 0)]));
  assert.ok(combatValue({ units: left }) >= combatValue({ units: { infantry: RULES.realtime.ai.capitalGuard } }), 'la capitale garde sa garde');
});

test('V19.2 (relecture V19.1, d) : la horde combat aussi l’armée d’un allié de la cible (pertes des deux côtés), pas celle d’un neutre', () => {
  const { s, from, to } = hordeSetup('march');
  s.diplomacy.treaties.push({ id: 't-allie', type: 'alliance', parties: ['noireflamme', 'oroel'], active: true, startTurn: s.turn });
  const ally = createMarch(s, { nationId: 'oroel', fromId: to, toId: from, force: legacyForce({ units: { infantry: 300 } }), map, startDay: 900, days: 20 });
  const neutral = createMarch(s, { nationId: 'aurel', fromId: to, toId: from, force: legacyForce({ units: { infantry: 300 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915; d++) { s.day = d; hordeEncounters(s, map, d); }
  const fights = s.events.filter(e => e.type === 'barbarian-field-battle');
  assert.equal(fights.length, 1, 'un seul combat, contre l’allié');
  assert.equal(fights[0].nationId, 'oroel'); assert.equal(fights[0].target, 'noireflamme');
  assert.ok(fights[0].attackerLosses > 0 && fights[0].defenderLosses > 0, 'pertes des deux côtés');
  assert.ok(troopCount(s.barbarians.invasion.units) < 700, 'la horde est entamée et continue');
  assert.ok(!s.marches.includes(ally) || troopCount(ally.units) < 300);
  assert.equal(troopCount(neutral.units), 300, 'le neutre passe sans combat');
});

// --- Caractères des dirigeants IA ----------------------------------------------------------------------------------------
const P = RULES.realtime.ai.personality;
const withLeader = (seed, id, archetype) => { const s = game(seed); s.leaders[id] = { archetype, revealed: false }; s.turn = 30; s.day = 900; return s; };

test('V19.2 : Conquérant lié à tous — en paix, sans proie, il rompt (sans guerre) l’alliance la plus ancienne avec un allié plus faible', () => {
  const C = 'aurel', s = withLeader('rupture', C, 'conquerant');
  NATIONS.filter(n => n !== C).forEach((n, i) => s.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 10 + i }));
  for (const p of Object.values(s.provinces)) if (p.ownerId === C) p.units.infantry += 3000;
  E.planAIOrders(s, map, { only: C });
  const breaks = s.orders.filter(o => o.nationId === C && o.kind === 'diplomacy' && o.action === 'break');
  assert.equal(breaks.length, 1, 'une seule rupture');
  assert.equal(breaks[0].target, 'valmorne', 'la plus ancienne alliance');
  assert.ok(!breaks[0].war, 'rupture ordinaire, pas une trahison');
  // Alliance trop récente (moins de idleBreak.afterPeriods périodes) : il la garde.
  const t = withLeader('rupture-recente', C, 'conquerant');
  NATIONS.filter(n => n !== C).forEach((n, i) => t.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 30 - P.conquerant.idleBreak.afterPeriods + 1 }));
  E.planAIOrders(t, map, { only: C });
  assert.ok(!t.orders.some(o => o.nationId === C && o.action === 'break'));
});

test('V19.2 : Traître — une vieille guerre qui n’est pas son coup ne le fait plus attaquer ; il demande la paix', () => {
  const T = 'roc-epine', s = withLeader('focus', T, 'traitre');
  const from = map.provinces.find(p => s.provinces[p.id].ownerId === T && p.landConnections.some(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== T));
  const to = from.landConnections.find(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== T), Y = s.provinces[to].ownerId;
  s.diplomacy.wars.push({ participants: [T, Y], active: true, started: 20 });
  s.provinces[from.id].units.infantry = 5000;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  E.planAIOrders(s, map, { only: T });
  assert.notEqual(s.ai.plans[T].mark, Y, 'Y n’est pas sa marque');
  assert.ok(!s.orders.some(o => o.nationId === T && o.kind === 'move' && s.provinces[o.toId]?.ownerId === Y), 'pas d’attaque contre Y');
  assert.ok(s.orders.some(o => o.nationId === T && o.kind === 'diplomacy' && o.action === 'ceasefire' && o.target === Y), 'cessez-le-feu proposé');
  // Riposte : Y vient de l'attaquer — il contre-attaque.
  const r = withLeader('focus', T, 'traitre');
  r.diplomacy.wars.push({ participants: [T, Y], active: true, started: 20 });
  r.provinces[from.id].units.infantry = 5000;
  for (const id of NATIONS) r.nations[id].food = { reserve: 1e9 };
  (r.ai.aggressions ||= []).push({ attacker: Y, victim: T, turn: 29, reason: 'attack' });
  E.planAIOrders(r, map, { only: T });
  assert.ok(r.orders.some(o => o.nationId === T && o.kind === 'move' && r.provinces[o.toId]?.ownerId === Y), 'riposte');
});

test('V19.2 : Bâtisseur — ne se « réveille » plus en Conquérant, une attaque au plus par 120 jours, garde sa prudence en guerre', async () => {
  const { builderAwake } = await import('../src/domain/engine/ai.js');
  const b = withLeader('reveil', 'oroel', 'batisseur');
  b.turn = 80;
  for (const p of Object.values(b.provinces)) if (p.ownerId === 'oroel') p.units.infantry += 9000;
  assert.equal(builderAwake(b, map, 'oroel'), false);
  assert.equal(P.batisseur.awake, false);
  assert.equal(P.batisseur.attackPaceDays, 120); assert.equal(P.batisseur.attacks, 1); assert.equal(P.batisseur.warMarginCut, 0);
  // Une attaque lancée il y a 60 jours : pas de nouvelle attaque (fenêtre de 120 jours), même en guerre avec une armée énorme.
  const B = 'oroel', s = withLeader('fenetre', B, 'batisseur');
  const from = map.provinces.find(p => s.provinces[p.id].ownerId === B && p.landConnections.some(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== B));
  const Y = s.provinces[from.landConnections.find(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== B)].ownerId;
  s.diplomacy.wars.push({ participants: [B, Y], active: true, started: 25 });
  s.provinces[from.id].units.infantry = 20000;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  // Attaque = ordre de marche vers une province qui n'est pas à lui (nation ou terre barbare : ses terres fertiles passent d'abord).
  const attacksOf = x => x.orders.filter(o => o.nationId === B && o.kind === 'move' && !o.passage && x.provinces[o.finalId || o.toId]?.ownerId !== B).length;
  const t = structuredClone(s);
  E.planAIOrders(t, map, { only: B });
  assert.equal(attacksOf(t), 1, 'sans attaque récente : une attaque (quota 1)');
  ((s.ai.pace ||= {})[B] ||= {}).attacks = [s.day - 60];
  E.planAIOrders(s, map, { only: B });
  assert.equal(attacksOf(s), 0, 'fenêtre de 120 jours');
});

test('V19.2 (relecture) : rupture du Conquérant — suivie de la guerre contre l’ex-allié, pas de réalliance pendant 1 an, jamais avec un plus fort', async () => {
  const { acceptsAlliance } = await import('../src/domain/leaders.js');
  const C = 'aurel', s = withLeader('rupture', C, 'conquerant');
  s.leaders.valmorne = { archetype: 'traitre', revealed: false };
  NATIONS.filter(n => n !== C).forEach((n, i) => s.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 10 + i }));
  for (const p of Object.values(s.provinces)) if (p.ownerId === C) p.units.infantry += 3000;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  E.planAIOrders(s, map, { only: C });
  for (let i = 0; i < 40; i++) E.advanceDay(s, map);
  assert.equal(s.ai.plans[C].idleBroke.valmorne, 30, 'rupture mémorisée');
  assert.ok(s.diplomacy.wars.some(w => w.active !== false && w.participants.includes(C) && w.participants.includes('valmorne')), 'guerre contre l’ex-allié');
  // Le Traître (belles paroles, tension basse) repropose : refusé pendant refuseAfterBreakPeriods périodes, accepté ensuite.
  const t = withLeader('reallie', C, 'conquerant');
  t.ai.plans = { [C]: { idleBroke: { valmorne: 30 } } };
  for (const n of NATIONS) t.diplomacy.tensions = {};
  const strong = () => { for (const p of Object.values(t.provinces)) if (p.ownerId === 'valmorne') p.units.infantry = 50000; };
  strong();
  // Ennemi commun (Roc-Épine en guerre contre les deux) : l'alliance lui serait utile — seule l'attente d'un an l'interdit.
  t.diplomacy.wars.push({ participants: [C, 'roc-epine'], active: true, started: 29 }, { participants: ['valmorne', 'roc-epine'], active: true, started: 29 });
  t.turn = 30 + P.conquerant.refuseAfterBreakPeriods - 1;
  assert.equal(acceptsAlliance(t, C, 'valmorne'), false, 'refusée pendant 1 an');
  t.turn = 30 + P.conquerant.refuseAfterBreakPeriods;
  assert.equal(acceptsAlliance(t, C, 'valmorne'), true, 'de nouveau possible ensuite');
  // Allié réellement plus fort (même si mal perçu) : pas de rupture.
  const u = withLeader('rupture-fort', C, 'conquerant');
  NATIONS.filter(n => n !== C).forEach((n, i) => u.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 10 + i }));
  for (const p of Object.values(u.provinces)) if (p.ownerId !== C && p.ownerId) p.units.infantry += 20000;
  E.planAIOrders(u, map, { only: C });
  assert.ok(!u.orders.some(o => o.nationId === C && o.action === 'break'));
});

// --- V19.2 (Jack, 14/12, 21 h 50) : abandonner un allié en perdition -----------------------------------------------------
/** Oroël (caractère `arch`) allié de Valmorne ; Solmara (aurel) en guerre contre les deux, a pris la capitale de Valmorne. */
function abandonGame(arch, { human = false, takeCapital = true, boost = 3000 } = {}) {
  const s = E.createRealtimeGame({ map, playerNationId: 'aurel', seed: 'abandon', difficulty: 'normal' });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  if (human) s.controllers.aurel = 'human';
  s.leaders.oroel = { archetype: arch, revealed: false }; s.leaders.aurel = { archetype: 'conquerant', revealed: false };
  s.turn = 30; s.day = 900; s.nations.oroel.treasury = 400;
  s.diplomacy.treaties.push({ id: 'al', type: 'alliance', parties: ['oroel', 'valmorne'], active: true, started: 5 });
  s.diplomacy.wars.push({ participants: ['aurel', 'valmorne'], active: true, started: 20 }, { participants: ['aurel', 'oroel'], active: true, started: 20 });
  if (takeCapital) s.provinces[s.nations.valmorne.capitalId].ownerId = 'aurel';
  for (const p of Object.values(s.provinces)) if (p.ownerId === 'aurel') p.units.infantry += boost;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  return s;
}
const diploOf = (s, id) => s.orders.filter(o => o.nationId === id && o.kind === 'diplomacy');

test('V19.2 : abandon — allié en perdition, ennemi nettement plus fort : rupture sans guerre + cessez-le-feu payé (25 % du trésor, plafonné)', () => {
  const s = abandonGame('batisseur');
  E.planAIOrders(s, map, { only: 'oroel' });
  const [brk] = diploOf(s, 'oroel').filter(o => o.action === 'break'), cf = diploOf(s, 'oroel').find(o => o.action === 'ceasefire');
  assert.equal(brk.target, 'valmorne'); assert.ok(!brk.war, 'sans guerre');
  assert.equal(cf.target, 'aurel'); assert.equal(cf.amount, Math.min(P.abandon.tributeMax, Math.floor(400 * P.abandon.tributeShare)));
  E.advanceDay(s, map);
  assert.ok(!s.diplomacy.treaties.some(t => t.active !== false && t.type === 'alliance' && t.parties.includes('oroel') && t.parties.includes('valmorne')), 'alliance rompue');
  assert.ok(!s.diplomacy.wars.some(w => w.active !== false && w.participants.includes('oroel') && w.participants.includes('valmorne')), 'pas de guerre entre eux');
  const ev = s.events.find(e => e.type === 'ally-abandoned');
  assert.ok(ev && ev.public && ev.enemy === 'aurel' && ev.amount === cf.amount);
  // Journal visible de tous (même une nation tierce).
  assert.equal(E.eventKnownToPlayer({ ...s, playerNationId: 'noireflamme' }, map, ev), true);
  assert.match(E.journalEntry(ev, map, 'noireflamme').text, /^Oroël abandonne Valmorne, en perdition, et demande la paix à Solmara \(tribut offert : 100 or\)\.$/);
  assert.match(E.journalEntry(ev, map, 'valmorne').text, /^Oroël vous abandonne/);
});

test('V19.2 : abandon — le Héros n’abandonne jamais ; rien si l’allié tient encore ou si l’ennemi n’est pas nettement plus fort', async () => {
  const { doomedAllyOf } = await import('../src/domain/engine/ai.js');
  assert.equal(doomedAllyOf(abandonGame('heros'), map, 'oroel'), null, 'Héros');
  const h = abandonGame('heros'); E.planAIOrders(h, map, { only: 'oroel' });
  assert.ok(!diploOf(h, 'oroel').some(o => o.action === 'break'));
  assert.equal(doomedAllyOf(abandonGame('batisseur', { takeCapital: false }), map, 'oroel'), null, 'allié qui tient');
  for (const arch of ['conquerant', 'traitre', 'batisseur']) assert.deepEqual(doomedAllyOf(abandonGame(arch), map, 'oroel'), { ally: 'valmorne', enemy: 'aurel' }, arch);
  // Ennemi pas assez fort pour le Bâtisseur (1,3 ×) mais assez pour le Traître (1,1 ×), qui lâche le plus volontiers.
  const { strengthOf } = await import('../src/domain/leaders.js');
  const tune = arch => { const s = abandonGame(arch, { boost: 0 }); s.ai.ranking = null;
    let k = 0; while (strengthOf(s, 'aurel') > 1.2 * strengthOf(s, 'oroel') && k++ < 500) s.provinces[s.nations.oroel.capitalId].units.infantry += 10;
    const r = strengthOf(s, 'aurel') / strengthOf(s, 'oroel'); assert.ok(r > 1.1 && r < 1.3, `rapport ${r}`);
    for (const n of ['roc-epine', 'noireflamme']) s.provinces[s.nations[n].capitalId].units.infantry += 20000; // Solmara ne mène pas le classement
    return s; };
  assert.equal(doomedAllyOf(tune('batisseur'), map, 'oroel'), null, 'Bâtisseur : 1,2 × ne suffit pas');
  assert.ok(doomedAllyOf(tune('traitre'), map, 'oroel'), 'Traître : 1,2 × suffit');
});

test('V19.2 : abandon — le joueur visé reçoit l’offre (Échanges) avec le tribut ; plus jamais d’alliance avec l’allié abandonné', async () => {
  const { acceptsAlliance, recentlyBroke } = await import('../src/domain/leaders.js');
  const s = abandonGame('traitre', { human: true });
  E.planAIOrders(s, map, { only: 'oroel' });
  E.advanceDay(s, map);
  const p = E.proposalsToAnswer(s, 'aurel').find(x => x.from === 'oroel');
  assert.equal(p.action, 'ceasefire'); assert.equal(p.amount, 100);
  const before = s.nations.aurel.treasury;
  assert.equal(E.respondToProposal(s, { nationId: 'aurel', from: 'oroel', accept: true }).gold, 100);
  assert.equal(s.nations.aurel.treasury, before + 100, 'tribut versé');
  assert.ok(!s.diplomacy.wars.some(w => w.active !== false && w.participants.includes('oroel') && w.participants.includes('aurel')), 'paix');
  // Valmorne repropose l'alliance : refusée, et Oroël ne la propose pas — plus jamais dans la partie (Jack, 15/12 : une fois par paire).
  s.diplomacy.tensions = {};
  assert.equal(acceptsAlliance(s, 'oroel', 'valmorne'), false);
  E.planAIOrders(s, map, { only: 'oroel' });
  assert.ok(!diploOf(s, 'oroel').some(o => o.action === 'alliance' && o.target === 'valmorne'));
  s.turn += 120; s.provinces[s.nations.valmorne.capitalId].ownerId = 'valmorne';
  assert.equal(recentlyBroke(s, 'oroel', 'valmorne'), true, '10 ans plus tard, capitale reprise : toujours non');
});

test('V19.2 (Jack, 15/12) : on peut s’allier à une nation en perdition ; pas d’abandon dans les 6 mois ; mémoire datée à la rupture ; plus de cycle', async () => {
  const { acceptsAlliance } = await import('../src/domain/leaders.js');
  const { doomedAllyOf } = await import('../src/domain/engine/ai.js');
  // Valmorne (capitale prise, en guerre contre plus fort) : un Bâtisseur calme peut quand même s'allier à elle.
  const s = abandonGame('batisseur');
  s.leaders['roc-epine'] = { archetype: 'batisseur', revealed: false }; s.diplomacy.tensions = {};
  assert.equal(acceptsAlliance(s, 'roc-epine', 'valmorne'), true);
  // Alliance signée il y a moins de 6 mois : pas d'abandon.
  const y = abandonGame('batisseur'); y.diplomacy.treaties.find(t => t.id === 'al').started = y.turn - P.abandon.minAllyPeriods + 1;
  assert.equal(doomedAllyOf(y, map, 'oroel'), null);
  y.diplomacy.treaties.find(t => t.id === 'al').started = y.turn - P.abandon.minAllyPeriods;
  assert.ok(doomedAllyOf(y, map, 'oroel'));
  // Mémoire de l'abandon : posée quand la rupture a lieu, pas à la mise en file.
  const t = abandonGame('batisseur');
  E.planAIOrders(t, map, { only: 'oroel' });
  assert.equal(t.ai.plans.oroel.abandoned?.valmorne, undefined, 'pas encore rompue');
  const queued = t.turn; E.advanceDay(t, map);
  assert.ok(t.events.some(e => e.type === 'ally-abandoned' && e.nationId === 'oroel'), 'rupture faite');
  assert.equal(t.ai.plans.oroel.abandoned.valmorne, t.events.find(e => e.type === 'ally-abandoned').turn, 'datée au tour de la rupture');
  assert.ok(t.ai.plans.oroel.abandoned.valmorne >= queued);
  // Partie complète signalée par la relecture (v192-iles-opportuniste-9) : aucune nation n'abandonne deux fois le même allié.
  const { playBattery } = await import('../tools/v17/batterie-v17.9b.mjs');
  let idx = 0; const pairs = [];
  playBattery('v192-iles-opportuniste-9', { player: true, nation: 'aurel', difficulty: 'normal', invariants: false, saveChecks: 0, playerStyle: 'opportuniste', playerEvery: 5,
    onDay: g => { for (; idx < g.events.length; idx++) if (g.events[idx].type === 'ally-abandoned') pairs.push(`${g.events[idx].nationId}>${g.events[idx].target}`); } });
  assert.equal(new Set(pairs).size, pairs.length, `abandon répété : ${pairs.join(', ')}`); // au plus 1 abandon par paire
});

test('V19.2 (Jack, 15/12) : le Conquérant n’accepte et ne propose que des alliances utiles à ses conquêtes — sans plafond', async () => {
  const { conquerorAllianceUseful, acceptsAlliance } = await import('../src/domain/leaders.js');
  const C = 'aurel', s = withLeader('utile', C, 'conquerant');
  s.diplomacy.tensions = {};
  // En paix, sans proie ni guerre : une alliance ne lui apporte rien.
  assert.equal(conquerorAllianceUseful(s, C, 'oroel'), false);
  assert.equal(acceptsAlliance(s, C, 'oroel'), false);
  // Ennemi commun : utile, même avec plusieurs alliés déjà (aucun plafond).
  s.diplomacy.wars.push({ participants: [C, 'valmorne'], active: true, started: 25 }, { participants: ['oroel', 'valmorne'], active: true, started: 25 });
  for (const n of ['roc-epine', 'noireflamme']) s.diplomacy.treaties.push({ id: `x${n}`, type: 'alliance', parties: [C, n], active: true, started: 10 });
  assert.equal(acceptsAlliance(s, C, 'oroel'), true);
  // Sa proie du moment : jamais.
  ((s.ai.plans ||= {})[C] ||= {}).prey = 'oroel';
  assert.equal(conquerorAllianceUseful(s, C, 'oroel'), false);
  assert.equal(P.conquerant.maxAllies, 9, 'pas de plafond effectif');
});

test('V19.2 (3e relecture) : le Conquérant ne réaccepte pas un Traître démasqué (même avec un ennemi commun) ; aide « Alliés qui lâchent » juste', async () => {
  const { acceptsAlliance } = await import('../src/domain/leaders.js');
  const { TUTORIAL_GUIDE } = await import('../src/presentation/guide-input.js');
  const C = 'aurel', s = withLeader('demasque', C, 'conquerant');
  s.leaders.oroel = { archetype: 'traitre', revealed: false }; s.diplomacy.tensions = {};
  s.diplomacy.wars.push({ participants: [C, 'valmorne'], active: true, started: 25 }, { participants: ['oroel', 'valmorne'], active: true, started: 25 });
  assert.equal(acceptsAlliance(s, C, 'oroel'), true, 'ennemi commun : utile');
  s.leaders.oroel.revealed = true;
  (s.ai.aggressions ||= []).push({ attacker: 'oroel', victim: 'noireflamme', turn: 28, reason: 'betrayal' });
  assert.equal(acceptsAlliance(s, C, 'oroel'), false, 'Traître démasqué : refusé');
  const text = TUTORIAL_GUIDE.find(x => x.id === 'abandon').text;
  assert.match(text, /Après un abandon, plus jamais d’alliance entre eux/);
  assert.match(text, /rupture du Conquérant, 1 an d’attente/);
});

// --- V19.2 (Jack, 21/12/2026) : trahison = attaque ; plus jamais d'alliance avec son traître ---------------------------
test('V19.2 (Jack, 21/12) : une nation trahie ne se réallie plus jamais avec son traître (Héros compris), ni par l’IA ni avec le joueur', async () => {
  const { acceptsAlliance, betrayedPair } = await import('../src/domain/leaders.js');
  const s = withLeader('trahie', 'oroel', 'heros');
  s.leaders.aurel = { archetype: 'traitre', revealed: false }; s.diplomacy.tensions = {};
  s.diplomacy.treaties.push({ id: 'al', type: 'alliance', parties: ['aurel', 'oroel'], active: true, started: 5 });
  E.queueDiplomaticOrder(s, { nationId: 'aurel', target: 'oroel', action: 'break', war: true });
  E.executePendingOrders(s, map);
  assert.ok(s.events.some(e => e.type === 'betrayal' && e.nationId === 'aurel' && e.target === 'oroel'));
  assert.ok(s.diplomacy.wars.some(w => w.active !== false && w.participants.includes('aurel') && w.participants.includes('oroel')), 'la trahison ouvre la guerre');
  assert.equal(betrayedPair(s, 'oroel', 'aurel'), true);
  // Paix revenue, des années plus tard : le Héros trahi refuse toujours, et l'IA ne propose pas d'alliance à qui l'a trahie.
  s.diplomacy.wars = []; s.turn += 100; s.leaders.aurel.revealed = false;
  assert.equal(acceptsAlliance(s, 'oroel', 'aurel'), false, 'Héros trahi : non');
  s.controllers.aurel = 'human';
  E.planAIOrders(s, map, { only: 'oroel' });
  assert.ok(!s.orders.some(o => o.nationId === 'oroel' && o.action === 'alliance' && o.target === 'aurel'));
  // Partie à cycles (relecture : sauvage-passif-8, aurel + noireflamme : 12 alliances / 11 trahisons) : au plus 1 trahison par paire.
  const { playBattery } = await import('../tools/v17/batterie-v17.9b.mjs');
  let idx = 0; const pairs = [];
  playBattery('v192-iles-batisseur-5', { player: true, nation: 'valmorne', difficulty: 'normal', invariants: false, saveChecks: 0, playerStyle: 'offensif', playerEvery: 5,
    onDay: g => { for (; idx < g.events.length; idx++) { const e = g.events[idx]; if (e.type === 'betrayal' && !e.truce) pairs.push([e.nationId, e.target].sort().join('+')); } } });
  assert.ok(pairs.length >= 1);
  assert.equal(new Set(pairs).size, pairs.length, `trahisons répétées : ${pairs.join(', ')}`);
});

test('V19.2 (Jack, 21/12) : « une trahison, c’est une attaque » — l’IA ne trahit pas sans pouvoir frapper ; suite proposée au joueur', async () => {
  const { canStrikeNow } = await import('../src/domain/engine/ai.js');
  const { betrayalFollowUp } = await import('../src/presentation/overview-view.js');
  const T = 'roc-epine', s = withLeader('frappe', T, 'traitre');
  const mark = map.provinces.filter(p => s.provinces[p.id].ownerId === T).flatMap(p => p.landConnections).map(id => s.provinces[id]?.ownerId).find(o => o && o !== T);
  s.diplomacy.treaties.push({ id: 'al', type: 'alliance', parties: [T, mark], active: true, started: 5 });
  for (const p of Object.values(s.provinces)) if (p.ownerId === T) p.units = { infantry: 0, cavalry: 0, armor: 0, artillery: 0 };
  assert.equal(canStrikeNow(s, map, T, mark), false, 'aucune armée : pas de trahison possible');
  // Coup du Traître très en retard, sans armée : pas de guerre (il garde son masque), donc pas de trahison sans attaque.
  s.ai.plans = { [T]: { mark, strikeTurn: s.turn - 10 } };
  E.planAIOrders(s, map, { only: T });
  E.executePendingOrders(s, map);
  assert.ok(!s.events.some(e => e.type === 'betrayal' && e.nationId === T), 'pas de trahison sans moyen');
  // Avec une grosse armée à la frontière : il peut frapper.
  const border = map.provinces.find(p => s.provinces[p.id].ownerId === T && p.landConnections.some(id => s.provinces[id]?.ownerId === mark));
  s.provinces[border.id].units.infantry = 6000;
  assert.equal(canStrikeNow(s, map, T, mark), 'army');
  // Trahison prévue avec les seules troupes stationnées, reparties avant la résolution : simple rupture, pas de guerre.
  const u = withLeader('partie', T, 'traitre');
  u.diplomacy.treaties.push({ id: 'al', type: 'alliance', parties: [T, mark], active: true, started: 5 });
  const r = E.queueDiplomaticOrder(u, { nationId: T, target: mark, action: 'break', war: true });
  u.orders.find(o => o.id === r.orderId).stationedStrike = true;
  E.executePendingOrders(u, map);
  assert.ok(!u.events.some(e => e.type === 'betrayal'), 'sans troupes sur place : pas de trahison');
  assert.ok(u.events.some(e => e.type === 'alliance-broken' && e.nationId === T));
  // Côté joueur : d'où attaquer après « Trahir », et ses troupes stationnées qui frappent sur place.
  const p = withLeader('joueur', T, 'traitre'), me = 'valmorne';
  const ally = map.provinces.filter(d => p.provinces[d.id].ownerId === me).flatMap(d => d.landConnections).map(id => p.provinces[id]?.ownerId).find(o => o && o !== me);
  const f = betrayalFollowUp(p, me, ally, id => E.legalDestinations(map, p, id));
  assert.ok(f.from && p.provinces[f.from].ownerId === me, 'une province d’où attaquer');
  const inside = map.provinces.find(d => p.provinces[d.id].ownerId === ally).id;
  (p.stationed ||= []).push({ nationId: me, provinceId: inside, units: { infantry: 50, cavalry: 0, armor: 0, artillery: 0 }, warships: 0 });
  assert.deepEqual(betrayalFollowUp(p, me, ally, id => E.legalDestinations(map, p, id)).stationed, [inside]);
  const ui = (await import('node:fs')).readFileSync(new URL('../src/presentation/ui/diplomacy-screen.js', import.meta.url), 'utf8');
  assert.match(ui, /kicker:'TRAHISON · GUERRE'/); assert.match(ui, /Choisir la province à attaquer/);
});
