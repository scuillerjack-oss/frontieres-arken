// V17.13 — Attaques communes avec un allié et point de rassemblement (bêta de Jack du 30/11/2026). Module pur, sans DOM.
//
// Constat : « quand je veux attaquer l'île mystérieuse avec un allié, j'y vais tout seul ; il me rejoint seulement quand il
// reste 80 troupes à tuer ». En temps réel, l'ordre du joueur part tout de suite, alors que l'allié IA ne décide qu'à son
// jour de décision (tous les 10 jours) : il arrivait des semaines après la bataille.
//
//  1. Départ commun : dès que le demandeur (joueur ou IA) lance son attaque vers la cible d'un engagement accepté
//     (« Prends l'île avec moi » → l'île ; « Attaque X avec moi » → une province de X), chaque allié IA qui tient sa promesse
//     part LE MÊME JOUR vers la même province. Les 10 routes vers l'île durent toutes 80 jours : ils débarquent ensemble.
//  2. Point de rassemblement (idée de Jack) : à l'accord, un port relié à la cible est choisi (au demandeur ou à l'allié, le
//     plus juste pour les deux : le plus court des « trajet le plus long des deux capitales »). Si les deux nations sont
//     opposées sur la carte, c'est le port de l'allié. L'allié y masse ses troupes ; le joueur peut y envoyer les siennes
//     (droit de passage) et lancer l'attaque de là. Au départ commun (une seule fois par engagement, avec au moins
//     JOINT_MIN_UNITS unités du demandeur), l'allié part en priorité du point de rassemblement.
//  3. Le Traître promet (engagement `fake`) : il annonce un point de rassemblement… et ne vient jamais (inchangé).
import { activeHelpPacts, helpPacts } from '../alliances.js';
import { combatValue, legacyForce, mergeForce, normalizeForce, provinceForce, resolveBattle, totalHp } from '../combat.js';
import { fortBonusFactor } from '../boosts.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { MYSTERY_ISLAND_ID } from '../mystery-island.js';
import { guestsAt, hasPassage, stationedForce } from '../passage.js';
import { fortBreach } from '../engine/bombard.js';
import { availableForces, queueMoveOrder } from '../engine/orders.js';
import { isPortPoint, legalDestinations } from '../engine/sea-routes.js';
import { pairTreaty } from '../engine/shared.js';
import { planItinerary, queueRouteOrder } from './itinerary.js';
import { currentGoal, movingArmy, planRedirect, queueRedirectOrder } from './redirect.js';

const JOINT_KINDS = new Set(['island', 'attack']);
/** Part des troupes disponibles qu'un allié engage : stationnées au point de rassemblement chez le demandeur (toutes), depuis une province à lui (70 %, rassemblement compris), envoi au rassemblement (50 %). */
export const JOINT_SHARE = Object.freeze({ rally: 1, home: .7, gather: .5 });
const unitsOf = (available, share) => Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * share)]));
const anyUnits = units => LAND_UNIT_TYPES.some(k => (units?.[k] || 0) > 0);
/** Le demandeur doit engager au moins ce nombre d'unités pour entraîner son allié (pas de « vague » d'un seul soldat). */
export const JOINT_MIN_UNITS = 20;
const pactKey = p => `${p.requester}>${p.ally}:${p.kind}:${p.against || ''}`;

/** La province `toId` est-elle la cible de l'engagement `pact` ? (île : l'île ; attaque : une province de la nation visée). */
export function pactTargets(state, pact, toId) {
  if (!JOINT_KINDS.has(pact?.kind)) return false;
  if (pact.kind === 'island') return toId === MYSTERY_ISLAND_ID;
  return Boolean(pact.against) && state.provinces?.[toId]?.ownerId === pact.against;
}
/** Alliés IA qui tiendront leur promesse pour une attaque de `nationId` sur `toId` : [{ ally, pact }]. */
export function jointAllies(state, nationId, toId) {
  const owner = state.provinces?.[toId]?.ownerId ?? null;
  return Object.keys(state.nations || {}).sort().filter(a => a !== nationId && state.controllers?.[a] === 'ai' && !state.nations[a].eliminated)
    .flatMap(a => activeHelpPacts(state, a).filter(p => p.requester === nationId && pactTargets(state, p, toId)).map(pact => ({ ally: a, pact })))
    .filter(({ ally }) => owner !== ally && !(owner && pairTreaty(state, ally, owner, 'alliance')));
}
const enRoute = (state, nationId, toId) => (state.transports || []).some(t => t.nationId === nationId && t.toId === toId && !t.returning)
  || (state.marches || []).some(m => m.nationId === nationId && m.toId === toId && !m.returning)
  || (state.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === nationId && (o.toId === toId || o.finalId === toId) && !o.rallyGather);

/**
 * Ce que l'allié `ally` enverrait vers `toId` : depuis le point de rassemblement s'il y a des troupes (toutes), sinon depuis
 * sa province la mieux garnie qui a une route directe vers la cible (70 % de ses troupes disponibles). null : rien à envoyer.
 * { fromId, units, warships, routeType }.
 */
export function allyContribution(state, map, ally, toId, pact) {
  const candidates = [];
  const rally = pact?.rally;
  if (rally && state.provinces[rally]) {
    const route = legalDestinations(map, state, rally).find(r => r.id === toId);
    const mine = state.provinces[rally].ownerId === ally;
    const avail = mine ? availableForces(state, rally) : availableForces(state, rally, ally);
    if (route && (mine || hasPassage(state, ally, state.provinces[rally].ownerId))) candidates.push({ fromId: rally, route, units: unitsOf(avail, mine ? JOINT_SHARE.home : JOINT_SHARE.rally), ships: avail.warships || 0 });
  }
  if (!candidates.some(c => anyUnits(c.units))) {
    const own = map.provinces.filter(d => state.provinces[d.id]?.ownerId === ally && d.id !== toId)
      .map(d => ({ d, route: legalDestinations(map, state, d.id).find(r => r.id === toId), avail: availableForces(state, d.id) }))
      .filter(x => x.route).sort((a, b) => combatValue({ units: b.avail }) - combatValue({ units: a.avail }) || a.d.id.localeCompare(b.d.id));
    for (const x of own) candidates.push({ fromId: x.d.id, route: x.route, units: unitsOf(x.avail, JOINT_SHARE.home), ships: x.avail.warships || 0 });
  }
  const c = candidates.find(x => anyUnits(x.units));
  if (!c) return null;
  return { fromId: c.fromId, units: c.units, warships: c.route.type === 'sea' ? c.ships : 0, routeType: c.route.type };
}

/**
 * Départ commun (appelé juste après les départs du jour, executePendingOrders) : pour chaque attaque qui vient de partir vers
 * la cible d'un engagement, l'allié part aussi, aujourd'hui. Renvoie les ordres créés (retirés de la file : l'appelant les
 * fait partir tout de suite).
 */
export function jointDepartures(state, map, departed) {
  const created = [];
  for (const o of departed.filter(x => x.kind === 'move' && !x.passage && !x.joint && !x.rallyGather && LAND_UNIT_TYPES.reduce((n, k) => n + (x.units?.[k] || 0), 0) >= JOINT_MIN_UNITS)) {
    const owner = state.provinces[o.toId]?.ownerId ?? null;
    if (owner === o.nationId) continue;
    for (const { ally, pact } of jointAllies(state, o.nationId, o.toId)) {
      if (pact.launched || enRoute(state, ally, o.toId)) continue; // une seule fois par engagement
      const c = allyContribution(state, map, ally, o.toId, pact);
      if (!c) continue;
      const r = queueMoveOrder(state, map, { nationId: ally, fromId: c.fromId, toId: o.toId, units: c.units, warships: c.warships });
      if (!r.ok) continue;
      const order = state.orders.find(x => x.id === r.orderId);
      order.help = true; order.joint = pactKey(pact); pact.launched = state.day ?? state.turn;
      created.push(order);
      state.events.push({ turn: state.turn, type: 'joint-launch', nationId: ally, target: o.nationId, provinceId: o.toId, fromId: c.fromId, help: pact.kind, against: pact.against ?? null,
        amount: LAND_UNIT_TYPES.reduce((n, k) => n + (c.units[k] || 0), 0) });
    }
  }
  const ids = new Set(created.map(o => o.id));
  if (ids.size) state.orders = state.orders.filter(o => !ids.has(o.id));
  return created.map(o => ({ ...o, units: { ...o.units } }));
}

/**
 * Point de rassemblement d'un engagement : un point de port du demandeur ou de l'allié, avec une route directe vers la cible
 * (île : vers l'île ; attaque : vers une province de la nation visée). Le plus juste pour les deux : le plus petit « plus long
 * trajet » depuis les deux capitales ; égalité : chez l'allié si les deux nations sont loin l'une de l'autre, puis l'identifiant.
 */
export function rallyPointFor(state, map, pact) {
  const targets = pact.kind === 'island' ? [MYSTERY_ISLAND_ID] : Object.keys(state.provinces).filter(id => state.provinces[id].ownerId === pact.against);
  const sides = [pact.requester, pact.ally];
  // V18 (super-continent, sans mer) : le point de rassemblement est une province frontalière de la cible, chez le demandeur
  // ou chez l'allié (même règle de choix ensuite : le trajet le plus juste depuis les deux capitales).
  const ports = map.provinces.filter(d => sides.includes(state.provinces[d.id]?.ownerId) && (map.landOnly
    ? (d.landConnections || []).some(id => targets.includes(id))
    : isPortPoint(map, d.id) && legalDestinations(map, state, d.id).some(r => targets.includes(r.id)))).map(d => d.id);
  if (!ports.length) return null;
  const capitalDays = (nationId, id) => {
    const cap = state.nations[nationId]?.capitalId;
    if (!cap || !state.provinces[cap]) return Infinity;
    if (cap === id) return 0;
    return planItinerary(map, state, nationId, cap, id)?.days ?? Infinity;
  };
  const scored = ports.map(id => ({ id, worst: Math.max(...sides.map(n => capitalDays(n, id))), ally: state.provinces[id].ownerId === pact.ally }))
    .sort((a, b) => a.worst - b.worst || Number(b.ally) - Number(a.ally) || a.id.localeCompare(b.id));
  return scored[0].id;
}

/**
 * Après les réponses aux demandes d'aide : chaque nouvel engagement « île » ou « attaque » reçoit son point de rassemblement
 * (annoncé au journal) ; l'allié qui tient parole y envoie une partie de ses troupes (une fois). Le Traître annonce un point…
 * et n'envoie rien.
 */
export function organizeRallies(state, map) {
  for (const p of helpPacts(state)) {
    if (!JOINT_KINDS.has(p.kind) || p.until < state.turn) continue;
    if (p.rally === undefined) {
      p.rally = rallyPointFor(state, map, p);
      if (p.rally) state.events.push({ turn: state.turn, type: 'rally-set', nationId: p.ally, target: p.requester, provinceId: p.rally, help: p.kind, against: p.against ?? null });
    }
    if (!p.rally || p.fake || p.gathered || state.controllers?.[p.ally] !== 'ai' || state.nations[p.ally]?.eliminated) continue;
    if (!activeHelpPacts(state, p.ally).includes(p)) continue;
    p.gathered = state.day ?? state.turn;
    const rallyOwner = state.provinces[p.rally].ownerId;
    if (rallyOwner !== p.ally && !hasPassage(state, p.ally, rallyOwner)) continue;
    // Les deux provinces les mieux garnies de l'allié (hors point de rassemblement) envoient la moitié de leurs troupes.
    const sources = map.provinces.filter(d => state.provinces[d.id]?.ownerId === p.ally && d.id !== p.rally)
      .map(d => ({ id: d.id, avail: availableForces(state, d.id) })).filter(x => anyUnits(unitsOf(x.avail, JOINT_SHARE.gather)))
      .sort((a, b) => combatValue({ units: b.avail }) - combatValue({ units: a.avail }) || a.id.localeCompare(b.id)).slice(0, 2);
    for (const s of sources) {
      const r = queueRouteOrder(state, map, { nationId: p.ally, fromId: s.id, toId: p.rally, units: unitsOf(s.avail, JOINT_SHARE.gather) });
      if (r.ok) { const o = state.orders.find(x => x.id === r.orderId); o.help = true; o.rallyGather = pactKey(p); }
    }
  }
}
/** Points de rassemblement qui concernent `nationId` (comme demandeur ou comme allié) : [{ provinceId, pact, allyHere }]. */
export function ralliesOf(state, nationId) {
  return helpPacts(state).filter(p => p.rally && !p.launched && p.until >= state.turn && (p.requester === nationId || p.ally === nationId) && pairTreaty(state, p.requester, p.ally, 'alliance') && !state.nations?.[p.ally]?.eliminated && !state.nations?.[p.requester]?.eliminated)
    .map(p => {
      const here = state.provinces[p.rally];
      const ally = here?.ownerId === p.ally ? provinceForce(here) : stationedForce(state, p.rally, p.ally);
      return { provinceId: p.rally, pact: p, allyUnits: LAND_UNIT_TYPES.reduce((n, k) => n + (ally.units[k] || 0), 0) };
    });
}

/**
 * Issue probable d'une attaque sur `toId` (3 assauts, sans renfort de part et d'autre), avec la garnison RÉELLE : à n'afficher
 * que si le joueur la voit (vision). `attackers` : [{ nationId, force, mode }]. { captured, attackerHp, attackerHpLeft,
 * defenderHp, defenderHpLeft, attackerUnitsLeft, defenderUnitsLeft }.
 */
export function attackForecast(state, toId, attackers) {
  const target = state.provinces[toId];
  if (!target || !attackers?.length) return null;
  const defender = guestsAt(state, toId).reduce((f, e) => mergeForce(f, legacyForce(e)), provinceForce(target));
  const list = attackers.map(a => ({ id: a.nationId, force: normalizeForce(a.force), mode: a.mode || 'land' }));
  const r = resolveBattle({ defender, attackers: list, fortLevel: target.buildings?.fort || 0, fortBonus: fortBonusFactor(state, target.ownerId), fortBreach: fortBreach(state, toId), passes: RULES.realtime.battle.assaults });
  const count = f => LAND_UNIT_TYPES.reduce((n, k) => n + (f.units[k] || 0), 0);
  return { captured: r.captured, winnerId: r.winnerId, attackerHp: list.reduce((n, a) => n + totalHp(a.force), 0), attackerHpLeft: r.attackers.reduce((n, a) => n + totalHp(a.force), 0),
    defenderHp: totalHp(defender), defenderHpLeft: totalHp(r.defender), attackerUnitsLeft: r.attackers.reduce((n, a) => n + count(a.force), 0), defenderUnitsLeft: count(r.defender), defenderUnits: count(defender) };
}

// --- V17.18 : point de rassemblement ⚑ SANS allié — « attaque groupée » (Jack, 01/12/2026, 8 h 06) -------------------------
// Variante retenue (la plus simple au téléphone) : le joueur choisit UNE province (ennemie, neutre, à lui ou à un allié : le
// point de rassemblement est la cible elle-même) et coche les provinces d'où partent ses armées. Le jeu calcule le trajet de
// chacune ; la plus lente part tout de suite, les autres partent plus tard (ordre en attente, `departDay`) pour que TOUTES
// arrivent le même jour. En attendant leur départ, les troupes restent dans leur province (elles la défendent) et sont
// réservées. Une seule bataille : les arrivants du même jour combattent ensemble (règles existantes). L'allié engagé par
// « Attaque avec moi » part toujours le même jour que l'ordre du demandeur (départ commun, inchangé).

/**
 * Durée RÉELLE d'un trajet (jours jusqu'à être sur place) : somme des étapes (l'armée repart le jour même de son arrivée à une
 * étape : l'escale d'itinéraire affichée « environ » compte 1 jour de prudence par étape). null si aucun trajet.
 */
export function exactTravelDays(map, state, nationId, fromId, toId, units, warships = 0) {
  const plan = planItinerary(map, state, nationId, fromId, toId, { units: anyUnits(units) ? units : { infantry: 1 }, seaOnly: warships > 0 });
  return plan ? { days: plan.legs.reduce((n, l) => n + l.days, 0), plan } : null;
}
/** Attaque groupée depuis des provinces seulement (`sources` = [{ fromId, units, warships }]) : raccourci de planGroup / queueGroup ('rally'). */
const asMembers = sources => (sources || []).map(x => ({ type: 'province', fromId: x.fromId, units: x.units, warships: x.warships || 0 }));
export const planGroupedAttack = (state, map, { nationId, toId, sources }) => planGroup(state, map, { nationId, toId, members: asMembers(sources), mode: 'rally' });
export const queueGroupedAttack = (state, map, { nationId, toId, sources }) => queueGroup(state, map, { nationId, toId, members: asMembers(sources), mode: 'rally' });
/** Ordre en attente d'un départ différé (attaque groupée) : il ne part pas encore aujourd'hui. */
export const waitingDeparture = (state, o) => Number.isFinite(o?.departDay) && o.departDay > state.day;
/** Un ordre en attente doit-il partir maintenant ? (les ordres d'un groupe qui attendent leur jour de départ, non). */
export const hasDueOrders = state => (state?.orders || []).some(o => o.status === 'pending' && !waitingDeparture(state, o));

// --- V17.18 (Jack, 8 h 30) : SÉLECTION MULTIPLE — un groupe d'armées (dans leurs provinces ou déjà en route) vers une destination.
//  - mode 'rally' (⚑ point de rassemblement, chez soi ou chez l'adversaire) : toutes arrivent LE MÊME JOUR ; les armées dans
//    leur province partent plus tard (`departDay`), celles déjà en route sont redirigées (elles ne peuvent pas attendre : leur
//    arrivée est affichée). Chez soi / chez un allié : elles s'y réunissent (journal « ⚑ Vos armées sont réunies ») et le joueur
//    lance l'attaque de là ; chez l'adversaire : c'est l'attaque groupée.
//  - mode 'direct' : chaque armée part tout de suite de son côté ; elles arrivent à des moments différents (affichés).
//  members : [{ type:'province', fromId, units } | { type:'march'|'convoy', id }].
const memberKey = m => m.type === 'province' ? `p:${m.fromId}` : `${m.type}:${m.id}`;
// V18.4 (bêta de Jack du 12/12/2026 : « grouper, c'est pas intuitif, ça marche pas super bien ») : `partial: true` = une armée
// qui ne peut pas aller jusque-là (ou déjà sur place, ou vide) ne bloque plus tout le groupe : elle est mise de côté
// (`skipped`, avec la raison) et les autres partent. Un groupe d'UNE armée est accepté (ex. 50 % d'une seule province).
export const GROUP_MIN = 1;
export function planGroup(state, map, { nationId, toId, members = [], mode = 'rally', partial = false }) {
  if (state.mode !== 'realtime') return { ok: false, error: 'Seulement dans une partie en temps réel' };
  if (!state.provinces?.[toId]) return { ok: false, error: 'Province inconnue' };
  const legs = [], seen = new Set(), skipped = [];
  const skip = (m, reason, error) => { if (partial) { skipped.push({ member: m, reason }); return null; } return { ok: false, error, member: m }; };
  for (const m of members) {
    if (!m || seen.has(memberKey(m))) continue; seen.add(memberKey(m));
    if (m.type === 'province') {
      if (m.fromId === toId) { skipped.push({ member: m, reason: 'here' }); continue; }
      if (!(anyUnits(m.units) || m.warships > 0)) { skipped.push({ member: m, reason: 'empty' }); continue; }
      const t = exactTravelDays(map, state, nationId, m.fromId, toId, m.units, m.warships || 0);
      if (!t) { const r = skip(m, 'route', `Aucun trajet depuis ${map.provinces.find(d => d.id === m.fromId)?.name || m.fromId}`); if (r) return r; continue; }
      legs.push({ member: m, days: t.days });
    } else {
      const a = movingArmy(state, nationId, m.type, m.id);
      if (!a) { skipped.push({ member: m, reason: 'arrived' }); continue; }
      if (currentGoal(a) === toId) { legs.push({ member: m, days: Math.max(0, (a.arriveDay ?? state.day) - state.day) + (a.finalId && a.finalId !== a.toId ? exactTravelDays(map, state, nationId, a.toId, a.finalId, a.units, a.warships || 0)?.days || 0 : 0), already: true }); continue; }
      const p = planRedirect(state, map, nationId, m.type, a, toId);
      if (!p) { const r = skip(m, 'route', 'Une armée en route ne peut pas aller jusque-là'); if (r) return r; continue; }
      legs.push({ member: m, days: p.days });
    }
  }
  if (legs.length < GROUP_MIN) return { ok: false, error: partial && skipped.length ? 'Aucune armée du groupe ne peut aller jusque-là' : 'Le groupe est vide : ajoutez des troupes', skipped };
  const arriveDay = state.day + Math.max(...legs.map(l => l.days));
  for (const l of legs) {
    l.departDay = mode === 'rally' && l.member.type === 'province' ? arriveDay - l.days : state.day;
    l.arriveDay = l.departDay + l.days;
  }
  return { ok: true, mode, toId, arriveDay, days: arriveDay - state.day, legs, skipped };
}
/** Met le groupe en route (ordres de déplacement, départs différés, redirections). { ok, arriveDay, group, legs, error? }. */
export function queueGroup(state, map, { nationId, toId, members, mode = 'rally', partial = false }) {
  const plan = planGroup(state, map, { nationId, toId, members, mode, partial });
  if (!plan.ok) return plan;
  state.groupSequence = Math.max(1, Number(state.groupSequence) || 1);
  const group = `g${state.groupSequence++}`, made = [];
  const undo = error => { state.orders = state.orders.filter(o => !made.includes(o.id)); return { ok: false, error }; };
  for (const l of plan.legs) {
    const m = l.member;
    if (m.type === 'province') {
      const r = queueRouteOrder(state, map, { nationId, fromId: m.fromId, toId, units: m.units, warships: m.warships || 0 });
      if (!r.ok) return undo(r.error);
      const o = state.orders.find(x => x.id === r.orderId);
      o.group = group; o.groupArrive = plan.arriveDay; o.finalId ||= toId;
      if (l.departDay > state.day) o.departDay = l.departDay;
      made.push(o.id);
    } else if (!l.already) {
      const r = queueRedirectOrder(state, map, { nationId, armyKind: m.type, armyId: m.id, toId });
      if (!r.ok) return undo(r.error);
      made.push(r.orderId);
    }
  }
  if (mode === 'rally') (state.rallies ||= []).push({ group, nationId, provinceId: toId, arriveDay: plan.arriveDay, armies: plan.legs.length }); // V18.4 : nombre d'armées (journal au singulier)
  state.events.push({ turn: state.turn, day: state.day, type: 'group-planned', nationId, provinceId: toId, group, mode, arriveDay: plan.arriveDay, armies: plan.legs.length });
  return { ok: true, arriveDay: plan.arriveDay, days: plan.days, group, legs: plan.legs, orders: made, skipped: plan.skipped };
}
/** Points de rassemblement ⚑ en cours de `nationId` (drapeau sur la carte) : [{ group, provinceId, arriveDay }]. */
export const groupedAttacksOf = (state, nationId) => (Array.isArray(state.rallies) ? state.rallies : []).filter(r => r.nationId === nationId);
/**
 * Chaque jour (day.js, après les arrivées) : point de rassemblement atteint (dernier arrivé sur place) → « ⚑ Vos armées sont
 * réunies à X » si X est à soi ou à un allié (le joueur lance l'attaque de là) ; le drapeau disparaît.
 */
export function groupRallyCheck(state) {
  if (!Array.isArray(state.rallies) || !state.rallies.length) return;
  const keep = [];
  for (const r of state.rallies) {
    if (state.day < r.arriveDay - 1) { keep.push(r); continue; }
    const owner = state.provinces[r.provinceId]?.ownerId;
    const friendly = owner === r.nationId || (owner && pairTreaty(state, r.nationId, owner, 'alliance'));
    state.events.push({ turn: state.turn, day: state.day, type: 'group-gathered', nationId: r.nationId, provinceId: r.provinceId, group: r.group, friendly: Boolean(friendly), ...(Number.isFinite(r.armies) ? { armies: r.armies } : {}) });
  }
  state.rallies = keep;
}
