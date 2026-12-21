// V19 — Garnisons qui grossissent et invasions barbares (docs/V19-barbares-cahier-des-charges.md §2 et §4). Module pur,
// déterministe (tirages à la graine de la partie : leaders.js `chance`, sans consommer randomCounter), sans DOM.
//
// Chaque jour (realtime/day.js, après les assauts) : `barbarianDay(state, map, fought)`.
//  - 1er de chaque année de jeu (tous les 365 jours) : chaque province barbare reçoit +10 % de sa garnison de départ (plafond
//    × 2). Une province reprise par une invasion repart à la moitié de la garnison de départ.
//  - Invasions : la première pas avant la 3e année, puis une tous les 2 à 3 ans. 30 jours avant, la cible est choisie : la 1re
//    nation au classement, seulement si elle domine (score ≥ 1,35 × la 2e ; sinon report d'un an). Préavis public
//    (« barbarian-notice ») ; le jour venu, une horde de 40 % (Facile 25, Difficile 50) de la valeur de l'armée de la cible
//    (au moins 400 troupes ; chiffres dans RULES.realtime.barbarians.invasion, realtime/rules.js) part de
//    la province barbare voisine la plus proche (V19.6 : seulement si la cible touche une terre ENCORE barbare ; sinon pas
//    d'invasion, report d'un an — plus d'entrée « par la province la plus exposée », la horde s'y téléportait), assiège
//    la province (3 assauts, comme une bataille), puis la suivante (V19.6 : une voisine seulement), jusqu'à être repoussée ou au bout d'un an de campagne ;
//    les survivants rentrent alors à la province barbare la plus proche. Une province prise devient barbare.
// La horde n'est pas une nation : elle n'entre dans aucune guerre, aucun traité, aucun classement. Les assauts réutilisent
// fightAssault (mêmes PV, forteresse, alliés stationnés qui défendent), sans déclaration de guerre.
import { combatValue, legacyForce, mergeForce, normalizeForce, provinceForce, resolveCombat, toLegacy, totalHp, writeProvinceForce } from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { chance, strengthOf } from '../leaders.js';
import { BARBARIANS_KEY, enterBarbarianWar, hasBarbarians, hordeProvinces as barbarianProvinces, isHordeLand as isBarbarianProvince, troopCount } from '../barbarians.js';
import { guardiansNewYear } from '../guardians.js';
// V22 : ici, « barbare » = les Barbares eux-mêmes ; les Gardiens de l'île mystérieuse n'envahissent jamais (guardians.js).
import { fightAssault, lossCount, refundProduction } from '../engine/battles.js';
import { pairTreaty } from '../engine/shared.js';
import { fireFactorFor } from './food.js';
import { landTravelDays, marchContact } from './marches.js';
import { realtimeRanking } from './ranking.js';

const B = () => RULES.realtime.barbarians;
const I = () => RULES.realtime.barbarians.invasion;
const BT = () => RULES.realtime.battle;
const defOf = (map, id) => map?.provinces?.find(p => p.id === id) || null;
const ownedBy = (state, nationId) => Object.keys(state.provinces).filter(id => state.provinces[id].ownerId === nationId).sort();
const units4 = f => Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, f.units[k] || 0]));
const days = (map, units, a, b) => landTravelDays(units || { infantry: 1 }, map, a, b);

/** Prochaine invasion (jour de départ), tirée à la graine. */
function drawNext(state, fromDay, first = false) {
  const b = state.barbarians, r = chance(state, 'barbares', 'invasion', b.seq || 0, first ? 'premiere' : 'suivante');
  if (first) return I().firstDay + Math.floor(r * I().firstSpread);
  const [lo, hi] = I().everyDays;
  return fromDay + lo + Math.floor(r * (hi - lo + 1));
}
/** État des Barbares complété (ancienne forme, partie neuve) ; null si la partie n'en a pas. */
export function barbariansOf(state) {
  if (!hasBarbarians(state)) return null;
  const b = state.barbarians;
  b.history = Array.isArray(b.history) ? b.history : [];
  b.seq = Number.isFinite(b.seq) ? b.seq : 0;
  if (!Number.isFinite(b.nextDay)) b.nextDay = drawNext(state, 0, true);
  return b;
}

// --- Garnisons --------------------------------------------------------------------------------------------------------
/** +10 % de la garnison de départ, chaque année, plafond × 2 (blessés compris dans le plafond : on compte les unités). */
export function growGarrisons(state) {
  const b = state.barbarians;
  for (const id of barbarianProvinces(state)) {
    const p = state.provinces[id], base = b.lands[id];
    for (const k of LAND_UNIT_TYPES) {
      const cap = Math.round((base[k] || 0) * B().growthCap), add = Math.round((base[k] || 0) * B().growthPct / 100);
      if ((p.units[k] || 0) < cap) p.units[k] = Math.min(cap, (p.units[k] || 0) + add);
    }
  }
  state.events.push({ turn: state.turn, type: 'barbarian-growth', pct: B().growthPct, provinces: barbarianProvinces(state).length });
}

// --- Cible et itinéraire ----------------------------------------------------------------------------------------------
/** Nation visée si elle domine (1re au classement, score ≥ dominance × la 2e) ; sinon null. { targetId, score, second } */
export function dominantNation(state) {
  const rows = realtimeRanking(state).filter(r => !r.eliminated);
  if (rows.length < 2) return null;
  const [a, b] = rows;
  return a.score >= I().dominance * Math.max(1, b.score) ? { targetId: a.nationId, score: a.score, second: b.score, secondId: b.nationId } : null;
}
/**
 * Entrée de la horde chez `targetId` : la frontière barbare la plus courte (province ENCORE barbare → province voisine de la
 * cible). { fromId, toId, days } ou null.
 * V19.6 (bêta de Jack du 20/12/2026 : « pour pouvoir attaquer quelqu'un, il faut qu'il ait un territoire collé à celui des
 * Barbares ») : sans frontière commune, plus d'entrée « par la province la plus exposée » depuis une voisine étrangère (la
 * horde s'y téléportait) → null : l'invasion est reportée (noticeOf / launch).
 */
export function entryRoute(state, map, targetId) {
  const own = new Set(ownedBy(state, targetId));
  if (!own.size) return null;
  const pairs = [];
  for (const b of barbarianProvinces(state)) for (const t of defOf(map, b)?.landConnections || []) if (own.has(t)) pairs.push({ fromId: b, toId: t, days: days(map, null, b, t) });
  pairs.sort((x, y) => x.days - y.days || x.toId.localeCompare(y.toId) || x.fromId.localeCompare(y.fromId));
  return pairs[0] || null;
}
/** V19.6 : `nationId` a-t-elle une province voisine d'une terre encore barbare (les Barbares peuvent-ils la frapper) ? */
export const bordersBarbarians = (state, map, nationId) => Boolean(entryRoute(state, map, nationId));
/**
 * Province suivante de la cible après `atId` (où se tient la horde) : une voisine de `atId` tenue par la cible (la plus
 * proche). V19.6 : jamais une province lointaine (la horde ne traverse ni la mer ni une autre nation) → null, fin de campagne.
 */
function nextTarget(state, map, targetId, atId) {
  const own = new Set(ownedBy(state, targetId));
  const near = (defOf(map, atId)?.landConnections || []).filter(id => own.has(id));
  return near.map(id => ({ id, days: days(map, null, atId, id) })).sort((a, b) => a.days - b.days || a.id.localeCompare(b.id))[0] || null;
}
/**
 * Province barbare où rentre la horde qui se tient devant `atId` après être partie de `fromId` : `fromId` s'il est encore
 * barbare, sinon une voisine barbare de `atId` (la plus proche) ; null s'il n'y en a aucune (V19.6 : la horde se disperse
 * plutôt que de traverser une nation pour rentrer).
 */
function homeOf(state, map, atId, fromId = null) {
  if (atId && isBarbarianProvince(state, atId)) return { id: atId, days: 0 };
  if (fromId && isBarbarianProvince(state, fromId)) return { id: fromId, days: days(map, null, atId, fromId) };
  const near = (defOf(map, atId)?.landConnections || []).filter(id => isBarbarianProvince(state, id));
  return near.map(id => ({ id, days: days(map, null, atId, id) })).sort((a, b) => a.days - b.days || a.id.localeCompare(b.id))[0] || null;
}
/** Horde : share × la valeur de combat de l'armée de la cible, en fantassins et cavaliers, au moins minTroops troupes. */
export function hordeFor(state, targetId) {
  // V22 : une carte peut réduire la horde (`state.barbarians.hordeScale`, écrit à la création : super-carte, armées plus grandes et
  // plus de provinces à traverser — mesuré : 4,8 provinces perdues par invasion à 40 %).
  const share = (I().share[state.difficulty] ?? I().share.normal) * (Number(state.barbarians?.hordeScale) || 1), cav = I().cavalryShare;
  const unit = combatValue({ units: { infantry: Math.round(1000 * (1 - cav)), cavalry: Math.round(1000 * cav) } }) / 1000 || 1;
  const n = Math.max(I().minTroops, Math.round(share * strengthOf(state, targetId) / unit));
  const cavalry = Math.round(n * cav);
  return { infantry: n - cavalry, cavalry, armor: 0, artillery: 0 };
}

// --- Le jour des Barbares ---------------------------------------------------------------------------------------------
function noticeOf(state, map, b, day) {
  // V19.1 : plus aucune province barbare (toutes soumises) → plus d'invasion (plus de source), sans message.
  if (!barbarianProvinces(state).length) { b.nextDay += I().postponeDays; return; }
  const dom = dominantNation(state);
  if (!dom) {
    b.history.push({ n: b.seq + 1, postponed: true, day: b.nextDay });
    state.events.push({ turn: state.turn, type: 'barbarian-postponed', day: b.nextDay, nextDay: b.nextDay + I().postponeDays });
    b.nextDay += I().postponeDays;
    return;
  }
  const route = entryRoute(state, map, dom.targetId);
  if (!route) { // V19.6 : la nation dominante ne touche aucune terre barbare → pas d'invasion (report d'un an)
    b.history.push({ n: b.seq + 1, postponed: true, blocked: 'no-border', targetId: dom.targetId, day: b.nextDay });
    state.events.push({ turn: state.turn, type: 'barbarian-postponed', reason: 'no-border', nationId: dom.targetId, day: b.nextDay, nextDay: b.nextDay + I().postponeDays });
    b.nextDay += I().postponeDays;
    return;
  }
  const horde = hordeFor(state, dom.targetId);
  b.notice = { targetId: dom.targetId, fromId: route.fromId, toId: route.toId, launchDay: b.nextDay, arriveDay: b.nextDay + route.days, amount: troopCount(horde), score: dom.score, second: dom.second };
  state.events.push({ turn: state.turn, type: 'barbarian-notice', nationId: dom.targetId, target: dom.targetId, provinceId: route.toId, fromId: route.fromId,
    launchDay: b.nextDay, arriveDay: b.notice.arriveDay, amount: troopCount(horde), public: true });
}
function launch(state, map, b, day) {
  const n = b.notice;
  b.notice = null;
  if (!n || state.nations[n.targetId]?.eliminated || !barbarianProvinces(state).length) { b.nextDay = day + I().postponeDays; return; } // V19.1 : plus de source
  // La cible a pu perdre la province d'entrée pendant le préavis : nouvelle entrée.
  // V19.6 : la province de départ doit être encore barbare (reprise pendant le préavis : nouvelle entrée, frontière seulement).
  const keep = state.provinces[n.toId]?.ownerId === n.targetId && isBarbarianProvince(state, n.fromId);
  const route = keep ? { fromId: n.fromId, toId: n.toId, days: days(map, null, n.fromId, n.toId) } : entryRoute(state, map, n.targetId);
  if (!route) {
    b.history.push({ n: b.seq + 1, postponed: true, blocked: 'no-border', targetId: n.targetId, day });
    state.events.push({ turn: state.turn, type: 'barbarian-postponed', reason: 'no-border', nationId: n.targetId, day, nextDay: day + I().postponeDays, cancelled: true, public: true });
    b.nextDay = day + I().postponeDays;
    return;
  }
  const units = hordeFor(state, n.targetId);
  b.seq++;
  const id = `h${b.seq}`, rank = realtimeRanking(state).filter(r => !r.eliminated);
  b.invasion = { id, n: b.seq, targetId: n.targetId, ...toLegacy(normalizeForce({ units })), phase: 'march', fromId: route.fromId, toId: route.toId,
    startDay: day, departDay: day, arriveDay: day + route.days, endDay: day + I().campaignDays, assaults: 0, nextAssaultDay: null, taken: [], start: troopCount(units) };
  b.history.push({ n: b.seq, id, day, targetId: n.targetId, topAtLaunch: rank[0]?.nationId === n.targetId, amount: troopCount(units), targetProvinces: ownedBy(state, n.targetId).length, taken: [], outcome: null, endDay: null });
  b.nextDay = drawNext(state, day);
  enterBarbarianWar(state, n.targetId); // V19.6 : frappée par les Barbares = en guerre avec eux
  state.events.push({ turn: state.turn, type: 'barbarian-invasion', nationId: n.targetId, target: n.targetId, provinceId: route.toId, fromId: route.fromId, amount: troopCount(units), arriveDay: b.invasion.arriveDay, public: true });
}
const historyOf = (b, inv) => b.history.find(h => h.id === inv.id);
/** Fin de campagne : les survivants rentrent à la province barbare la plus proche (ou se dispersent s'il n'en reste aucune). */
function goHome(state, map, b, inv, day, outcome) {
  const h = historyOf(b, inv);
  if (h && !h.outcome) { h.outcome = outcome; h.endDay = day; }
  const left = troopCount(inv.units), at = inv.toId;
  const home = left ? homeOf(state, map, at, inv.fromId) : null;
  state.events.push({ turn: state.turn, type: 'barbarian-retreat', nationId: inv.targetId, target: inv.targetId, provinceId: at, reason: outcome, amount: left, taken: inv.taken.length, homeId: home?.id || null, public: true });
  if (!home) { b.invasion = null; return; }
  if (home.days === 0) { addHome(state, home.id, inv); b.invasion = null; return; }
  Object.assign(inv, { phase: 'return', fromId: at, toId: home.id, departDay: day + 1, arriveDay: day + 1 + Math.max(1, home.days), nextAssaultDay: null });
}
function addHome(state, id, inv) {
  const p = state.provinces[id];
  if (p && p.ownerId == null) writeProvinceForce(p, mergeForce(provinceForce(p), legacyForce(inv)));
}
/** La horde arrive devant `inv.toId` (ou change de cible : province prise par un autre, perdue par la cible). */
function arrive(state, map, b, inv, day) {
  const owner = state.provinces[inv.toId]?.ownerId;
  if (owner !== inv.targetId) {
    // V19.6 : la horde repart de là d'où elle vient (fromId, barbare) vers une voisine de la cible — jamais à travers la
    // province passée à une autre nation.
    const next = isBarbarianProvince(state, inv.fromId) ? nextTarget(state, map, inv.targetId, inv.fromId) : null;
    if (!next || state.nations[inv.targetId]?.eliminated) return goHome(state, map, b, inv, day, 'target-gone');
    Object.assign(inv, { phase: 'march', toId: next.id, departDay: day + 1, arriveDay: day + 1 + next.days });
    return;
  }
  Object.assign(inv, { phase: 'siege', assaults: 0, nextAssaultDay: day, siegeStart: day });
  state.events.push({ turn: state.turn, type: 'barbarian-siege', nationId: inv.targetId, target: inv.targetId, provinceId: inv.toId, amount: troopCount(inv.units), public: true });
}
/** Un assaut de la horde (règles d'une bataille : forteresse, alliés stationnés en défense, famine du défenseur). */
function assault(state, map, b, inv, day, fought) {
  const id = inv.toId, target = state.provinces[id], owner = target.ownerId;
  if (owner !== inv.targetId) return arrive(state, map, b, inv, day);
  const force = legacyForce(inv), before = troopCount(provinceForce(target).units);
  const ctx = fightAssault(state, id, [{ nationId: BARBARIANS_KEY, force, originIds: [], retreatTo: [], mode: 'land', fireFactor: 1 }], fought,
    { passes: 1, strike: () => false, defenderFireFactor: fireFactorFor(state, owner) });
  if (state.ai?.seenGarrisons) delete state.ai.seenGarrisons[BARBARIANS_KEY];
  if (!ctx) return goHome(state, map, b, inv, day, 'destroyed');
  const after = ctx.res.attackers[0].force;
  inv.assaults++;
  const lossesBarb = troopCount(inv.units) - troopCount(after.units);
  if (ctx.res.captured) {
    // La province devient barbare : la horde poursuit, la province garde la moitié de la garnison de départ.
    target.ownerId = null;
    writeProvinceForce(target, normalizeForce({}));
    const half = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.round((B().garrison[k] || 0) * (B().difficulty[state.difficulty] ?? 1) * B().retakenShare)]));
    b.lands[id] ||= Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.round((B().garrison[k] || 0) * (B().difficulty[state.difficulty] ?? 1))]));
    const moved = mergeForce(normalizeForce({}), after);
    const keep = normalizeForce({ units: half });
    // La garnison laissée sort de la horde (jamais plus que ce qu'elle a).
    const take = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.min(keep.units[k], moved.units[k])]));
    writeProvinceForce(target, normalizeForce({ units: take }));
    const rest = normalizeForce({ units: Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, moved.units[k] - take[k]])) });
    Object.assign(inv, toLegacy(rest));
    const lost = (state.productionQueue || []).filter(q => q.provinceId === id);
    for (const q of lost) refundProduction(state, q, id);
    state.productionQueue = (state.productionQueue || []).filter(q => !lost.includes(q));
    if (state.nations[owner]?.capitalId === id) state.events.push({ turn: state.turn, type: 'barbarian-capital', nationId: owner, provinceId: id, public: true });
    inv.taken.push(id);
    const h = historyOf(b, inv); if (h) h.taken.push(id);
    state.events.push({ turn: state.turn, type: 'barbarian-capture', nationId: owner, target: owner, defender: owner, provinceId: id, attackerLosses: lossesBarb, defenderLosses: before, left: troopCount(inv.units), public: true });
    if (!troopCount(inv.units) || day >= inv.endDay) return goHome(state, map, b, inv, day, day >= inv.endDay ? 'campaign-end' : 'spent');
    const next = nextTarget(state, map, inv.targetId, id);
    if (!next) return goHome(state, map, b, inv, day, 'target-gone');
    Object.assign(inv, { phase: 'march', fromId: id, toId: next.id, departDay: day + 1, arriveDay: day + 1 + next.days, assaults: 0, nextAssaultDay: null });
    return;
  }
  Object.assign(inv, toLegacy(after));
  const defLeft = troopCount(provinceForce(target).units);
  state.events.push({ turn: state.turn, type: 'barbarian-assault', nationId: owner, target: owner, provinceId: id, assault: inv.assaults, assaults: BT().assaults, attackerLosses: lossesBarb, defenderLosses: Math.max(0, before - defLeft), left: troopCount(inv.units), public: true });
  if (!totalHp(after) || !ctx.res.passes.length) return goHome(state, map, b, inv, day, 'destroyed');
  if (inv.assaults >= BT().assaults) return goHome(state, map, b, inv, day, 'repelled');
  inv.nextAssaultDay = day + BT().assaultEveryDays;
}

/**
 * V19.1 (règle de Jack : des troupes ennemies qui se croisent se battent, sans bonus) — la horde en marche (vers sa cible ou
 * sur le retour) combat les armées qu'elle croise : celles de la nation visée et de ses alliés, pas les neutres qui passent.
 * Même détection que deux marches (marchContact : icônes à moins de RULES.realtime.battle.meet.radius ; même route en sens
 * opposés : avancées qui couvrent le trajet), une fois par armée ; combat de rase campagne symétrique (resolveCombat, sans
 * forteresse). Appelée chaque jour par realtime/day.js, juste après les rencontres entre marches.
 */
export function hordeEncounters(state, map, day = state.day) {
  const b = hasBarbarians(state) ? state.barbarians : null, inv = b?.invasion;
  if (!inv || (inv.phase !== 'march' && inv.phase !== 'return') || !map) return;
  const target = inv.targetId, horde = { id: inv.id, fromId: inv.fromId, toId: inv.toId, startDay: inv.departDay, arriveDay: inv.arriveDay };
  if (day < horde.startDay) return;
  const dur = m => Math.max(1, m.arriveDay - m.startDay), done = m => Math.max(0, day + 1 - m.startDay);
  const list = [...(state.marches || [])].sort((x, y) => String(x.id).localeCompare(String(y.id)));
  for (const m of list) {
    if (!troopCount(inv.units)) break;
    if (m.nationId !== target && !pairTreaty(state, target, m.nationId, 'alliance')) continue;
    if ((inv.met || []).includes(m.id) || !troopCount(m.units)) continue;
    const opposite = m.fromId === horde.toId && m.toId === horde.fromId;
    const crossed = opposite ? done(horde) * dur(m) + done(m) * dur(horde) >= dur(horde) * dur(m) : Boolean(marchContact(map, horde, m, day));
    if (!crossed) continue;
    (inv.met ||= []).push(m.id);
    const before = troopCount(inv.units);
    const r = resolveCombat({ attacker: legacyForce(inv), defender: legacyForce(m), mode: 'land', fireFactor: 1, defenderFireFactor: fireFactorFor(state, m.nationId) });
    Object.assign(inv, toLegacy(r.attacker)); Object.assign(m, toLegacy(r.defender));
    const at = marchContact(map, horde, m, day);
    state.events.push({ turn: state.turn, type: 'barbarian-field-battle', nationId: m.nationId, target, defender: m.nationId, provinceId: inv.toId, fromId: m.fromId, toId: m.toId,
      ...(at ? { at } : {}), attackerLosses: lossCount(r.attackerLossesByType), defenderLosses: lossCount(r.defenderLossesByType), left: troopCount(inv.units), armyLeft: troopCount(m.units), hordeBefore: before, public: true });
  }
  state.marches = (state.marches || []).filter(m => LAND_UNIT_TYPES.some(k => (m.units?.[k] || 0) > 0) || (m.warships || 0) > 0);
  if (!troopCount(inv.units)) {
    const h = historyOf(b, inv);
    // V19.2 (relecture V19.1) : sur le chemin du retour, la fin de campagne a déjà été annoncée (goHome) : pas de 2e message.
    const announced = inv.phase === 'return' || Boolean(h?.outcome);
    if (h && !h.outcome) { h.outcome = 'destroyed'; h.endDay = day; }
    if (!announced) state.events.push({ turn: state.turn, type: 'barbarian-retreat', nationId: target, target, provinceId: inv.toId, reason: 'destroyed', amount: 0, taken: inv.taken.length, homeId: null, public: true });
    b.invasion = null;
  }
}

/** Étape du jour (realtime/day.js). Sans Barbares : rien. */
export function barbarianDay(state, map, fought = new Set(), day = state.day) {
  const b = barbariansOf(state);
  if (!b) return;
  if (day > 1 && (day - 1) % 365 === 0 && b.grownDay !== day) { b.grownDay = day; growGarrisons(state); guardiansNewYear(state, day); }
  if (!b.invasion && !b.notice && day >= b.nextDay - I().noticeDays) noticeOf(state, map, b, day);
  if (b.notice && day >= b.notice.launchDay) launch(state, map, b, day);
  const inv = b.invasion;
  if (!inv) return;
  if (state.nations[inv.targetId]?.eliminated && inv.phase !== 'return') return goHome(state, map, b, inv, day, 'target-gone');
  if (inv.phase !== 'return' && day >= inv.endDay && inv.phase !== 'siege') return goHome(state, map, b, inv, day, 'campaign-end');
  if (inv.phase === 'march' && day + 1 >= inv.arriveDay) arrive(state, map, b, inv, day);
  if (inv.phase === 'siege' && day >= inv.nextAssaultDay) assault(state, map, b, inv, day, fought);
  if (b.invasion?.phase === 'return' && day + 1 >= b.invasion.arriveDay) {
    const home = state.provinces[b.invasion.toId];
    if (home && home.ownerId == null && isBarbarianProvince(state, b.invasion.toId)) addHome(state, b.invasion.toId, b.invasion);
    else { const other = homeOf(state, map, b.invasion.toId); if (other) addHome(state, other.id, b.invasion); } // V19.6 : voisine barbare seulement
    b.invasion = null;
  }
}

// --- Lecture (interface, IA, outils) -----------------------------------------------------------------------------------
/** Menace de la horde sur `provinceId` de `nationId` (préavis compris) : { force, arriveDay } ou null. */
export function invasionThreat(state, nationId, provinceId) {
  const b = hasBarbarians(state) ? state.barbarians : null;
  if (!b) return null;
  const inv = b.invasion;
  if (inv && inv.targetId === nationId && inv.toId === provinceId && inv.phase !== 'return')
    return { force: legacyForce(inv), arriveDay: inv.phase === 'siege' ? inv.nextAssaultDay + 1 : inv.arriveDay };
  const n = b.notice;
  if (n && n.targetId === nationId && n.toId === provinceId) {
    const units = hordeFor(state, nationId);
    return { force: normalizeForce({ units }), arriveDay: n.arriveDay };
  }
  return null;
}
/** Nation visée par une invasion en cours ou annoncée (sinon null). */
export const invasionTargetOf = state => hasBarbarians(state) ? (state.barbarians.invasion?.phase !== 'return' ? state.barbarians.invasion?.targetId : null) || state.barbarians.notice?.targetId || null : null;
/** Province menacée par la horde (en marche, au siège, ou annoncée) ; null sinon. */
export const invasionFrontOf = state => hasBarbarians(state) ? (state.barbarians.invasion && state.barbarians.invasion.phase !== 'return' ? state.barbarians.invasion.toId : state.barbarians.notice?.toId) || null : null;
