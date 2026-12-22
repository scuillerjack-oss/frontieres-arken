// V17.18 — Rediriger des troupes en déplacement (demande de Jack du 01/12/2026, 7 h 44) : « quand des troupes sont en
// déplacement, peu importe qu'elles soient en train d'attaquer, en train de revenir, etc., le joueur doit pouvoir les
// déplacer à n'importe quel moment […] les autres dirigeants (IA) doivent pouvoir le faire également ». Module pur, sans DOM.
// Règles : docs/V17-cahier-des-charges.md, section « V17.18 — rediriger les troupes en déplacement ».
//
//  - Toute armée en mouvement qui appartient à la nation : marche (aller, retour, rappel, itinéraire, renvoi après une
//    attaque annulée ou une alliance rompue) ou convoi en mer (aller ou retour). Nouvelle destination : n'importe quelle
//    province qu'un ordre normal pourrait atteindre depuis l'endroit où se trouve l'armée.
//  - Sur terre, une armée est sur la route entre deux provinces : elle repart de l'une des deux, au plus juste (la plus
//    rapide) — demi-tour vers la province d'où elle vient (le temps déjà parcouru) ou suite jusqu'à celle vers laquelle elle
//    va (le temps restant). On ne traverse que ses provinces et celles d'un allié (règle des itinéraires) ; la dernière peut
//    être n'importe laquelle (attaque, renfort, stationnement).
//  - En mer, le convoi change de cap là où il est (pas de téléportation) : il continue vers son port d'arrivée (temps
//    restant), ou file droit vers un autre port. Durée vers un autre port = distance restante sur la carte ÷ vitesse de la
//    route normale vers ce port, et jamais moins que (durée normale de cette route − jours déjà passés en mer) : on n'arrive
//    jamais plus tôt que si l'on était parti directement (pas de raccourci gratuit). Revenir au port de départ prend le
//    temps déjà passé en mer (comme le rappel).
//  - Les règles existantes restent vraies : entrer chez un neutre = guerre, chez un allié = stationnement, trêve, rencontres,
//    escales d'itinéraire. Une armée redirigée n'est plus une aide ni une attaque commune. Des troupes d'aide bloquées
//    (V17.16.1) qui marchent à l'intérieur de l'allié n'en sortent pas par une redirection (même règle que lockRefusal).
//  - L'ordre passe par la file d'ordres ({ kind:'redirect' }) et s'applique au début de executePendingOrders (le jour même).

import { COMBAT_TYPES, legacyForce, toLegacy } from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { addStationed, hasPassage } from '../passage.js';
import { addToProvince, unitCount } from '../engine/battles.js';
import { queuedOrder } from '../engine/orders.js';
import { isPortPoint, seaDestinations } from '../engine/sea-routes.js';
import { trucesOf } from '../engine/convoys.js';
import { departureDiplomacy, nationName, provinceDef } from '../engine/shared.js';
import { aidCountAt, homeDanger, lockDaysLeft, missionOf } from './help-missions.js';
import { friendlyStop, itineraryTree, planItinerary, queueRouteOrder, routeFields } from './itinerary.js';
import { isRealtime } from './clock.js';

const landUnits = x => Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.max(0, Math.floor(Number(x?.units?.[k]) || 0))]));
const landCount = x => LAND_UNIT_TYPES.reduce((n, k) => n + (Number(x?.units?.[k]) || 0), 0);
const shipsOf = x => Math.max(0, Math.floor(Number(x?.warships) || 0));
const seaDaysOf = turns => Math.max(1, Number(turns) || 2) * RULES.realtime.durations.landPerSeaTurn;
const anchor = (map, id) => { const d = provinceDef(map, id); return d?.port?.anchor || d?.markerAnchor || null; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, f) => ({ x: Math.round((a.x + (b.x - a.x) * f) * 10) / 10, y: Math.round((a.y + (b.y - a.y) * f) * 10) / 10 });

/** L'armée en mouvement `armyId` (marche ou convoi) de `nationId`, ou null. `armyKind` : 'march' | 'convoy'. */
export function movingArmy(state, nationId, armyKind, armyId) {
  const list = armyKind === 'convoy' ? state.transports : armyKind === 'march' ? state.marches : null;
  const a = (list || []).find(x => x.id === armyId);
  return a && a.nationId === nationId ? a : null;
}
/** Destination actuelle de l'armée (destination finale d'un itinéraire, sinon la province vers laquelle elle va). */
export const currentGoal = a => (a.returning ? a.toId : a.finalId || a.toId);

/** Convoi : port d'où il est parti (avant tout changement de cap) et jour où il a pris la mer. */
const seaFromOf = t => t.seaFrom || t.fromId;
const seaSinceOf = (state, t) => Number.isFinite(t.seaSince) ? t.seaSince : Number.isFinite(t.departDay) ? t.departDay : state.day - Math.floor(Number(t.stage) || 0);
/** Position d'un convoi sur la carte aujourd'hui (début du segment → port visé, au prorata des jours passés). */
export function convoyPoint(state, map, t) {
  const start = t.seaStart || anchor(map, t.fromId), end = anchor(map, t.toId);
  if (!start || !end) return null;
  const T = Math.max(1, Number(t.turns) || 1), s = Math.max(0, Math.min(T, Math.floor(Number(t.stage) || 0)));
  return lerp(start, end, s / T);
}

/**
 * Points de départ possibles d'une redirection : [{ at, days, how }] — l'armée est à `at` dans `days` jours.
 *  - marche : 'back' (province d'où elle vient : temps déjà parcouru) et 'on' (province vers laquelle elle va : temps restant) ;
 *  - convoi : 'on' (son port d'arrivée : temps restant) et 'course' vers tout autre port relié à son port de départ (règle de
 *    la mer ci-dessus), dont le port de départ lui-même (temps déjà passé en mer).
 */
export function redirectStarts(state, map, armyKind, a) {
  if (armyKind === 'march') {
    const elapsed = Math.max(0, state.day - a.startDay), remaining = Math.max(1, a.arriveDay - state.day);
    return [{ at: a.toId, days: remaining, how: 'on' }, { at: a.fromId, days: elapsed, how: 'back' }];
  }
  const T = Math.max(1, Number(a.turns) || 1), s = Math.max(0, Math.min(T, Math.floor(Number(a.stage) || 0)));
  const out = [{ at: a.toId, days: Math.max(1, T - s), how: 'on' }];
  const home = seaFromOf(a), P = convoyPoint(state, map, a), atSea = Math.max(0, state.day - seaSinceOf(state, a));
  const segStart = a.seaStart || anchor(map, a.fromId), segEnd = anchor(map, a.toId), segLen = segStart && segEnd ? dist(segStart, segEnd) : 0;
  const routes = new Map(seaDestinations(map, home).map(r => [r.id, seaDaysOf(r.turns)]));
  const ports = new Set([home, ...routes.keys()]);
  if (isPortPoint(map, a.fromId)) ports.add(a.fromId);
  for (const q of [...ports].sort()) {
    if (q === a.toId || !state.provinces[q]) continue;
    const qa = anchor(map, q);
    if (!qa || !P) continue;
    let days;
    if (!a.seaStart && q === a.fromId) days = s; // demi-tour sur sa route : le temps déjà passé en mer (comme le rappel)
    else if (routes.has(q) && q !== home) {
      const D = routes.get(q), base = dist(anchor(map, home), qa);
      const geo = base > 0 ? Math.ceil(dist(P, qa) * D / base) : D;
      days = Math.max(1, geo, D - atSea); // jamais plus tôt que par la route normale depuis le port de départ
    } else if (segLen > 0) days = Math.max(1, Math.ceil(dist(P, qa) * T / segLen)); // retour au port de départ : vitesse du trajet en cours
    else continue;
    out.push({ at: q, days, how: 'course' });
  }
  return out;
}

/**
 * Meilleur trajet de redirection de l'armée vers `toId` : { start, days, plan } (plan = itinéraire depuis le point de
 * départ, null si la destination EST ce point), ou null. Égalité : 'on', puis 'back', puis le changement de cap.
 */
export function planRedirect(state, map, nationId, armyKind, a, toId) {
  if (!a || !state.provinces?.[toId] || toId === currentGoal(a)) return null;
  const units = landCount(a) ? landUnits(a) : { infantry: 1 }, seaOnly = shipsOf(a) > 0;
  let best = null;
  for (const start of redirectStarts(state, map, armyKind, a)) {
    let days = null, plan = null;
    if (start.at === toId) days = start.days;
    else {
      if (!friendlyStop(state, nationId, start.at)) continue;
      plan = planItinerary(map, state, nationId, start.at, toId, { units, seaOnly });
      if (!plan) continue;
      // Durée réelle : l'armée repart le jour même de son arrivée à une étape (comme les itinéraires, escales comprises).
      days = start.days + plan.legs.reduce((n, l) => n + l.days, 0);
    }
    if (start.days === 0 && !friendlyStop(state, nationId, start.at)) continue; // déposer les troupes : chez soi ou chez un allié seulement
    if (!best || days < best.days) best = { start, days, plan };
  }
  return best;
}

/** Toutes les destinations possibles d'une redirection : Map id → jours (environ). */
export function redirectDestinations(state, map, nationId, armyKind, armyId) {
  const a = movingArmy(state, nationId, armyKind, armyId), out = new Map();
  if (!a || !isRealtime(state)) return out;
  const units = landCount(a) ? landUnits(a) : { infantry: 1 }, seaOnly = shipsOf(a) > 0, candidates = new Set();
  for (const start of redirectStarts(state, map, armyKind, a)) {
    candidates.add(start.at);
    if (friendlyStop(state, nationId, start.at)) for (const id of itineraryTree(map, state, nationId, start.at, { units, seaOnly }).keys()) candidates.add(id);
  }
  for (const id of [...candidates].sort()) {
    const p = planRedirect(state, map, nationId, armyKind, a, id);
    if (p) out.set(id, p.days);
  }
  return out;
}

/**
 * Verrou d'aide (V17.16.1) : des troupes d'aide qui marchent (ou naviguent) d'une province de l'allié à une autre restent
 * comptées dans la mission ; les rediriger hors de ses terres est refusé tant que l'allié garderait moins que le nombre promis,
 * sauf grand danger chez soi (retour anticipé, comme lockRefusal). null = permis.
 */
export function redirectLockRefusal(state, map, nationId, a, toId) {
  const host = state.provinces[a.fromId]?.ownerId;
  if (!host || host === nationId || state.provinces[a.toId]?.ownerId !== host || state.provinces[toId]?.ownerId === host) return null;
  const left = lockDaysLeft(state, nationId, host);
  if (!left) return null;
  const promised = Math.max(0, Math.floor(Number(missionOf(state, nationId, host)?.locked) || 0));
  if (aidCountAt(state, nationId, host) - landCount(a) >= promised) return null; // troupes en surplus : libres
  const danger = homeDanger(state, nationId);
  if (danger) return { early: true, danger: danger.provinceId, host };
  return { error: `🔒 Aide bloquée : ces troupes restent chez ${nationName(map, host)} encore ${left} jour${left > 1 ? 's' : ''} (aide promise : ${RULES.realtime.helpMission.days} jours). Vous pouvez les déplacer d’une province de votre allié à une autre ; retour anticipé seulement si votre capitale (ou votre dernière province) est en grand danger.` };
}

/** Vérifie une redirection sans rien changer : { ok, plan?, error? }. */
export function checkRedirect(state, map, { nationId, armyKind, armyId, toId }) {
  if (!isRealtime(state)) return { ok: false, error: 'Redirection : seulement dans une partie en temps réel' };
  const a = movingArmy(state, nationId, armyKind, armyId);
  if (!a) return { ok: false, error: armyKind === 'convoy' ? 'Convoi introuvable (déjà arrivé ?)' : 'Armée introuvable (déjà arrivée ?)' };
  if (!state.provinces[toId]) return { ok: false, error: 'Destination inconnue' };
  if (toId === currentGoal(a)) return { ok: false, error: `Ces troupes vont déjà à ${provinceDef(map, toId)?.name || toId}` };
  if (!COMBAT_TYPES.some(k => (k === 'warship' ? a.warships : a.units?.[k]) > 0)) return { ok: false, error: 'Aucune troupe dans cette armée' };
  const lock = redirectLockRefusal(state, map, nationId, a, toId);
  if (lock?.error) return { ok: false, error: lock.error, locked: true };
  const plan = planRedirect(state, map, nationId, armyKind, a, toId);
  if (!plan) return { ok: false, error: shipsOf(a) > 0 && !landCount(a)
    ? 'Aucun trajet par la mer seule jusque-là : les navires de guerre ne se déplacent que par mer'
    : 'Aucun trajet possible depuis l’endroit où sont ces troupes : une armée ne traverse que vos provinces et celles de vos alliés' };
  return { ok: true, plan, lock };
}

/**
 * Ordre « rediriger » (joueur et IA) : vérifié tout de suite, appliqué au début de executePendingOrders (le jour même).
 * Un seul ordre de redirection en attente par armée (le dernier remplace le précédent). { ok, orderId?, days?, error? }.
 */
export function queueRedirectOrder(state, map, { nationId, armyKind, armyId, toId }) {
  const c = checkRedirect(state, map, { nationId, armyKind, armyId, toId });
  if (!c.ok) return c;
  state.orders = (state.orders || []).filter(o => !(o.kind === 'redirect' && o.status === 'pending' && o.nationId === nationId && o.armyKind === armyKind && o.armyId === armyId));
  const r = queuedOrder(state, { kind: 'redirect', nationId, armyKind, armyId, toId });
  return { ...r, days: c.plan.days, via: c.plan.start.at, how: c.plan.start.how };
}

// --- Application ------------------------------------------------------------------------------------------------
const DROP = ['returning', 'recalled', 'help', 'joint', 'rally', 'rallyGather', 'defend', 'staging', 'route', 'finalId', 'passage', 'hostile', 'targetOwner',
  'truces', 'warAtDeparture', 'treatiesAtDeparture', 'guest', 'redirected',
  'crossings']; // V23.0.1 : une redirection (sans allowWar) ne garde jamais les traversées en guerre de l'ancien ordre
const carryOf = (plan, toId) => plan ? { route: plan.path.slice(1), finalId: toId } : null;
/** Champs « départ » d'une armée vers `toId` (comme createMarch / embark), recalculés au moment de la redirection. */
function departureFields(state, nationId, toId) {
  const owner = state.provinces[toId]?.ownerId ?? null, passage = Boolean(owner && owner !== nationId && hasPassage(state, nationId, owner));
  return { owner, passage, fields: { truces: trucesOf(state, nationId), ...departureDiplomacy(state, nationId, owner), ...(passage ? { passage: true } : {}) } };
}
function rebuildMarch(state, m, { fromId, toId, startDay, arriveDay, carry }) {
  const d = departureFields(state, m.nationId, toId);
  const kept = Object.fromEntries(Object.entries(m).filter(([k]) => !DROP.includes(k)));
  Object.keys(m).forEach(k => delete m[k]);
  Object.assign(m, kept, { fromId, toId, startDay, arriveDay, targetOwner: d.owner, hostile: d.owner !== kept.nationId && !d.passage, ...d.fields, ...routeFields(carry), redirected: true });
}
function rebuildConvoy(state, t, { fromId, toId, lane, stage, turns, departDay, seaStart = null, backTurns = null, carry }) {
  const d = departureFields(state, t.nationId, toId);
  const kept = Object.fromEntries(Object.entries(t).filter(([k]) => !DROP.includes(k) && !['seaStart', 'backTurns'].includes(k)));
  const seaFrom = seaFromOf(t), seaSince = seaSinceOf(state, t);
  Object.keys(t).forEach(k => delete t[k]);
  Object.assign(t, kept, { fromId, toId, via: toId, lane, stage, turns, departed: state.turn, departDay, arriveDay: departDay + turns, seaFrom, seaSince,
    ...(seaStart ? { seaStart } : {}), ...(backTurns ? { backTurns } : {}), ...d.fields, ...routeFields(carry), redirected: true });
}

/**
 * Applique une redirection (après checkRedirect) : { ok, arriveDay?, error? }. L'armée garde son identifiant.
 */
export function redirectArmy(state, map, { nationId, armyKind, armyId, toId }) {
  const c = checkRedirect(state, map, { nationId, armyKind, armyId, toId });
  if (!c.ok) return c;
  const a = movingArmy(state, nationId, armyKind, armyId), { start, plan, days } = c.plan, carry = carryOf(plan, toId);
  const amount = unitCount(legacyForce(a)), wasGoal = currentGoal(a);
  if (c.lock?.early) state.events.push({ turn: state.turn, day: state.day, type: 'aid-leave', reason: 'danger', nationId, target: c.lock.host, provinceId: a.fromId, toId, dangerId: c.lock.danger, amount: landCount(a) });
  if (start.days === 0) {
    // L'armée est encore à son point de départ (partie aujourd'hui) : elle y revient et repart vers la nouvelle destination.
    const force = legacyForce(a), p = state.provinces[start.at];
    if (armyKind === 'convoy') state.transports = state.transports.filter(x => x !== a); else state.marches = state.marches.filter(x => x !== a);
    if (p.ownerId === nationId) addToProvince(p, force); else addStationed(state, nationId, start.at, force);
    if (start.at !== toId) {
      const r = queueRouteOrder(state, map, { nationId, fromId: start.at, toId, units: landUnits(a), warships: shipsOf(a) });
      if (r.ok) state.orders.find(o => o.id === r.orderId).redirected = true;
      else state.events.push({ turn: state.turn, type: 'route-stopped', nationId, provinceId: start.at, toId, finalId: toId, reason: r.error });
    }
  } else if (armyKind === 'march') {
    if (start.how === 'on') rebuildMarch(state, a, { fromId: a.fromId, toId: a.toId, startDay: a.startDay, arriveDay: a.arriveDay, carry });
    // Demi-tour : même route en sens inverse, à la même position (le retour dure le temps déjà parcouru).
    else rebuildMarch(state, a, { fromId: a.toId, toId: a.fromId, startDay: state.day - Math.max(1, a.arriveDay - state.day), arriveDay: state.day + start.days, carry });
  } else {
    const T = Math.max(1, Number(a.turns) || 1), s = Math.max(0, Math.min(T, Math.floor(Number(a.stage) || 0)));
    if (start.how === 'on') rebuildConvoy(state, a, { fromId: a.fromId, toId: a.toId, lane: a.lane || [a.fromId, a.via || a.toId].sort().join('|'), stage: a.stage, turns: a.turns,
      departDay: Number.isFinite(a.departDay) ? a.departDay : state.day - s, seaStart: a.seaStart || null, backTurns: a.backTurns || null, carry });
    else if (!a.seaStart && start.at === a.fromId) {
      // Demi-tour sur sa route : même route en sens inverse, même position (le retour dure le temps déjà passé en mer).
      rebuildConvoy(state, a, { fromId: a.toId, toId: a.fromId, lane: a.lane || [a.fromId, a.via || a.toId].sort().join('|'), stage: T - s, turns: T, departDay: state.day - (T - s), carry });
    } else {
      // Changement de cap en pleine mer : droit vers le port `start.at`, depuis la position du jour.
      const P = convoyPoint(state, map, a), home = seaFromOf(a), from = start.at === home ? a.toId : home;
      const normal = seaDestinations(map, home).find(r => r.id === start.at);
      rebuildConvoy(state, a, { fromId: from, toId: start.at, lane: [from, start.at].sort().join('|'), stage: 0, turns: start.days, departDay: state.day, seaStart: P,
        backTurns: normal ? seaDaysOf(normal.turns) : null, carry });
    }
  }
  const arriveDay = state.day + days;
  state.events.push({ turn: state.turn, day: state.day, type: 'army-redirected', nationId, armyKind, armyId, fromId: wasGoal, toId, provinceId: toId, via: start.at, how: start.how,
    days, arriveDay, amount, target: state.provinces[toId]?.ownerId ?? null });
  return { ok: true, arriveDay, days, via: start.at, how: start.how };
}

/** Début de executePendingOrders : redirections en attente appliquées (dans l'ordre de la file), puis retirées de la file. */
export function applyRedirects(state, map) {
  const list = (state.orders || []).filter(o => o.kind === 'redirect' && o.status === 'pending');
  if (!list.length) return [];
  state.orders = state.orders.filter(o => !list.includes(o));
  const done = [];
  for (const o of list) {
    const r = redirectArmy(state, map, o);
    if (r.ok) done.push(o);
    else state.events.push({ turn: state.turn, type: 'redirect-failed', nationId: o.nationId, armyKind: o.armyKind, armyId: o.armyId, provinceId: o.toId, reason: r.error });
  }
  return done;
}
