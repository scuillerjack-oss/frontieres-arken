// V17.13 — Itinéraires : envoyer une armée n'importe où en UN seul ordre (bêta de Jack du 26 et du 30/11/2026 : « quand je
// veux me déplacer de deux provinces d'un coup, je dois faire la manipulation deux fois ; il faut que je puisse aller même à
// l'autre bout de la carte avec une seule action, même si le trajet prend un an »). Module pur, déterministe, sans DOM.
//
//  - Le chemin le plus rapide (en jours) suit les routes du jeu : frontières terrestres et routes maritimes (mêmes règles
//    qu'un ordre simple : legalDestinations). On ne traverse que ses provinces et celles d'un allié (droit de passage) ; la
//    DERNIÈRE province peut être n'importe laquelle (attaque, débarquement, renfort, passage).
//  - L'ordre part comme un ordre simple vers la première étape ; il emporte la suite du chemin (`route`, `finalId`). À chaque
//    étape atteinte (chez soi ou chez un allié), l'armée repart le lendemain vers l'étape suivante (escale d'un jour), avec
//    les mêmes troupes. Les navires de guerre ne prennent que la mer.
//  - Si une étape intermédiaire n'est plus amie (conquise, alliance rompue), l'armée s'arrête là où elle est (journal) :
//    jamais de guerre involontaire en chemin.
import { RULES } from '../constants.js';
import { hasPassage } from '../passage.js';
import { legalDestinations } from '../engine/sea-routes.js';
import { queueMoveOrder } from '../engine/orders.js';
import { landTravelDays } from './marches.js';

/** Jours d'escale à chaque étape (l'armée repart le lendemain de son arrivée). */
export const STOPOVER_DAYS = 1;
const seaDays = turns => Math.max(1, Number(turns) || 2) * RULES.realtime.durations.landPerSeaTurn;
const anyUnits = units => Object.values(units || {}).some(n => n > 0);
/** Province où `nationId` peut faire escale : la sienne, ou celle d'un allié (droit de passage). */
export const friendlyStop = (state, nationId, id) => { const o = state.provinces?.[id]?.ownerId; return Boolean(o) && (o === nationId || hasPassage(state, nationId, o)); };

/**
 * Plus courts chemins depuis `fromId` (Dijkstra, égalités départagées par identifiant) : Map id → { days, prev, leg }.
 * `seaOnly` : uniquement les routes maritimes (flotte de guerre). Les provinces non amies sont des terminus.
 */
function shortestTree(map, state, nationId, fromId, units, seaOnly) {
  const best = new Map([[fromId, { days: 0, prev: null, leg: null }]]), done = new Set();
  for (;;) {
    let cur = null;
    for (const [id, x] of best) if (!done.has(id) && (cur === null || x.days < best.get(cur).days || (x.days === best.get(cur).days && id < cur))) cur = id;
    if (cur === null) return best;
    done.add(cur);
    if (cur !== fromId && !friendlyStop(state, nationId, cur)) continue;
    for (const r of legalDestinations(map, state, cur)) {
      if (seaOnly && r.type !== 'sea') continue;
      const days = r.type === 'sea' ? seaDays(r.turns) : landTravelDays(units, map, cur, r.id);
      const total = best.get(cur).days + days + (cur === fromId ? 0 : STOPOVER_DAYS);
      const old = best.get(r.id);
      if (!old || total < old.days) best.set(r.id, { days: total, prev: cur, leg: { fromId: cur, toId: r.id, type: r.type, days, ...(r.type === 'sea' ? { via: r.via, turns: r.turns } : {}) } });
    }
  }
}
/**
 * Itinéraire de `fromId` à `toId` pour `nationId` : { path:[ids], legs:[{ fromId, toId, type, days }], days } (escales
 * comprises), ou null. Une destination voisine (ordre simple possible) donne un trajet d'une seule étape.
 */
export function planItinerary(map, state, nationId, fromId, toId, { units = { infantry: 1 }, seaOnly = false } = {}) {
  if (!state.provinces?.[fromId] || !state.provinces?.[toId] || fromId === toId) return null;
  const direct = legalDestinations(map, state, fromId).find(r => r.id === toId && (!seaOnly || r.type === 'sea'));
  if (direct) {
    const days = direct.type === 'sea' ? seaDays(direct.turns) : landTravelDays(units, map, fromId, toId);
    return { path: [fromId, toId], legs: [{ fromId, toId, type: direct.type, days, ...(direct.type === 'sea' ? { via: direct.via, turns: direct.turns } : {}) }], days };
  }
  const tree = shortestTree(map, state, nationId, fromId, units, seaOnly);
  if (!tree.has(toId)) return null;
  const legs = [];
  for (let id = toId; id !== fromId; id = tree.get(id).prev) legs.unshift(tree.get(id).leg);
  return { path: [fromId, ...legs.map(l => l.toId)], legs, days: tree.get(toId).days };
}
/** V17.18 : arbre des plus courts chemins depuis `fromId` (Map id → { days, prev, leg }), pour la redirection. */
export const itineraryTree = (map, state, nationId, fromId, { units = { infantry: 1 }, seaOnly = false } = {}) =>
  state.provinces?.[fromId] ? shortestTree(map, state, nationId, fromId, units, seaOnly) : new Map();
/** Toutes les provinces qu'un seul ordre peut atteindre depuis `fromId` (voisines comprises). */
export function reachableProvinces(map, state, nationId, fromId, { seaOnly = false } = {}) {
  if (!state.provinces?.[fromId]) return new Set();
  const out = new Set(shortestTree(map, state, nationId, fromId, { infantry: 1 }, seaOnly).keys());
  out.delete(fromId);
  return out;
}

/**
 * Ordre « aller jusqu'à `toId` » : un ordre simple si la destination est voisine, sinon la première étape de l'itinéraire,
 * qui emporte la suite du chemin. Mêmes refus qu'un ordre simple. { ok, orderId?, plan?, error? }.
 */
export function queueRouteOrder(state, map, { nationId, fromId, toId, units = {}, warships = 0 }) {
  const ships = Math.max(0, Math.floor(Number(warships) || 0));
  if (legalDestinations(map, state, fromId).some(r => r.id === toId)) {
    const r = queueMoveOrder(state, map, { nationId, fromId, toId, units, warships: ships });
    return r.ok ? { ...r, plan: planItinerary(map, state, nationId, fromId, toId, { units }) } : r;
  }
  const plan = planItinerary(map, state, nationId, fromId, toId, { units: anyUnits(units) ? units : { infantry: 1 }, seaOnly: ships > 0 });
  if (!plan) return { ok: false, error: ships > 0
    ? 'Aucun trajet par la mer seule jusque-là : les navires de guerre ne se déplacent que par mer (laissez-les au port pour un trajet par la terre)'
    : 'Aucun trajet possible : une armée ne traverse que vos provinces et celles de vos alliés' };
  const r = queueMoveOrder(state, map, { nationId, fromId, toId: plan.path[1], units, warships: ships });
  if (!r.ok) return r;
  const o = state.orders.find(x => x.id === r.orderId);
  o.route = plan.path.slice(2); o.finalId = toId;
  return { ...r, plan };
}

/**
 * Arrivée d'une armée à une étape amie (marche ou convoi qui emporte `route`) : elle repart le lendemain vers l'étape
 * suivante (ordre en attente, parti au prochain jour). Étape suivante devenue hostile alors qu'elle n'est pas la dernière :
 * l'armée reste où elle est. `force` : force de l'armée arrivée (normalizeForce : navires dans units.warship) (déjà déposée dans la province).
 */
export function continueRoute(state, map, carrier, provinceId, force) {
  const route = Array.isArray(carrier?.route) ? carrier.route.filter(id => state.provinces?.[id]) : [];
  if (!route.length) return null;
  const next = route[0], rest = route.slice(1), finalId = carrier.finalId || route.at(-1);
  const stop = reason => { state.events.push({ turn: state.turn, type: 'route-stopped', nationId: carrier.nationId, provinceId, toId: next, finalId, reason }); return null; };
  if (rest.length && !friendlyStop(state, carrier.nationId, next)) return stop('blocked');
  const units = Object.fromEntries(Object.entries(force?.units || {}).filter(([k]) => k !== 'warship').map(([k, n]) => [k, Math.max(0, Math.floor(n || 0))]));
  const r = queueMoveOrder(state, map, { nationId: carrier.nationId, fromId: provinceId, toId: next, units, warships: Math.max(0, Math.floor(force?.units?.warship ?? force?.warships ?? 0)) });
  if (!r.ok) return stop(r.error);
  const o = state.orders.find(x => x.id === r.orderId);
  o.stopover = true; o.finalId = finalId;
  if (rest.length) o.route = rest;
  for (const k of ['help', 'joint', 'rally']) if (carrier[k]) o[k] = carrier[k];
  state.events.push({ turn: state.turn, type: 'route-stopover', nationId: carrier.nationId, provinceId, toId: next, finalId });
  return o;
}
/** Ce qu'une marche ou un convoi emporte de son ordre (suite du chemin, destination finale). */
export const routeFields = o => (Array.isArray(o?.route) && o.route.length ? { route: [...o.route], finalId: o.finalId || o.route.at(-1) } : o?.finalId ? { finalId: o.finalId } : {});
