// V22 — Les IA et les terres muettes par la mer (super-carte : îles barbares et île mystérieuse des Gardiens).
// docs/V22-super-carte-cahier-des-charges.md. Mêmes ordres que le joueur (convois, débarquement au point de port au bout de
// la route). Module PUR.
//  - Attaque : depuis un point de port à elle (son île, une île prise…), contre une province sans propriétaire au bout d'une
//    route (île barbare, province des Gardiens), seulement avec une armée qui la prend contre margin × sa garnison (la même
//    règle que les Barbares à terre : RULES.realtime.barbarians.ai.margin, simulation du vrai combat aiAttackSlice), escorte
//    de ses navires si une flotte ennemie peut frapper, jamais pendant une guerre dangereuse ni en famine.
//  - Rassemblement (quand elle n'a pas de guerre à mener) : le port du continent envoie des troupes sur l'île de la nation,
//    et une province voisine du port lui envoie les siennes — au plus un convoi et une marche par décision, la capitale garde sa garde.
import { combatValue, provinceForce } from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { barbarianProvinces, hasBarbarians } from '../barbarians.js';
import { noteAttack } from '../realtime/ai-schedule.js';
import { aiAttackSlice, marchShare } from './ai.js';
import { dangerousWar } from './ai-barbarians.js';
import { landThreat, navalThreat } from './ai-naval.js';
import { availableForces, queueMoveOrder } from './orders.js';
import { seaDestinations } from './sea-routes.js';

const A = () => RULES.realtime.barbarians.ai;
const MIN_STACK = { infantry: 60 };
const pendingTo = (state, nationId, toId) => (state.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === nationId && o.toId === toId);
const sailingTo = (state, nationId, toId) => (state.transports || []).some(t => t.nationId === nationId && t.toId === toId && !t.returning);
const owns = (state, nationId, id) => state.provinces[id]?.ownerId === nationId;
const garrisonValue = (state, id) => combatValue(provinceForce(state.provinces[id]));

/**
 * Routes « point de port à soi → terre muette » : [{ from, to, via }], la moins gardée d'abord. `isTarget` (facultatif) : autre
 * choix de cibles (le joueur simulé de la batterie y ajoute les provinces de la nation qu'il vise).
 */
export function seaWildOptions(state, map, nationId, isTarget = null) {
  if (!isTarget && !hasBarbarians(state)) return [];
  const mute = new Set(hasBarbarians(state) ? barbarianProvinces(state) : []);
  const ok = isTarget || (id => mute.has(id));
  if (!isTarget && !mute.size) return [];
  return map.provinces.filter(d => owns(state, nationId, d.id) && d.port)
    .flatMap(d => seaDestinations(map, d.id).filter(x => ok(x.id)).map(x => ({ from: d.id, to: x.id, via: x.via })))
    .sort((a, b) => garrisonValue(state, a.to) - garrisonValue(state, b.to) || a.to.localeCompare(b.to) || a.from.localeCompare(b.from));
}
/** Escorte : les navires disponibles si une flotte ennemie peut frapper sur la route ; null si dangereux et sans navire. */
function escortFor(state, map, nationId, from, via) {
  if (!navalThreat(state, nationId, from, via, map)) return 0;
  const ships = availableForces(state, from).warships;
  return ships > 0 ? ships : null;
}
/** Attaques par la mer de la décision du jour (au plus une). Renvoie 1 si un débarquement est lancé. */
export function aiSeaWildAttacks(state, map, nationId, { launched = 0, quota = 1, finishing = false, isTarget = null, margin: m = null } = {}) {
  if ((!isTarget && !hasBarbarians(state)) || state.tutorialMode || (!finishing && launched >= quota)) return 0;
  // (le joueur simulé, `isTarget`, décide seul : ni prudence de guerre ni famine)
  if (!isTarget && (dangerousWar(state, map, nationId) || state.nations[nationId]?.food?.famine)) return 0;
  const margin = m ?? A().margin;
  for (const x of seaWildOptions(state, map, nationId, isTarget)) {
    if (pendingTo(state, nationId, x.to) || sailingTo(state, nationId, x.to)) continue;
    const warships = escortFor(state, map, nationId, x.from, x.via);
    if (warships === null) continue;
    const units = aiAttackSlice(state, map, nationId, x.from, x.to, margin, 'landing', warships, x.via);
    if (!units || combatValue({ units }) < margin * garrisonValue(state, x.to)) continue;
    if (queueMoveOrder(state, map, { nationId, fromId: x.from, toId: x.to, units, warships }).ok) { noteAttack(state, nationId); return 1; }
  }
  return 0;
}
/**
 * Rassemblement vers la mer (pas de guerre à mener) : vers le point de port d'où part la cible la moins gardée. Ses
 * troupes y arrivent par la mer depuis le port du continent (convoi de 40 jours), et le port reçoit celles d'une voisine.
 * Au plus un convoi et une marche par décision. Renvoie true si un ordre est donné.
 */
export function stageToSea(state, map, nationId, isTarget = null) {
  const options = seaWildOptions(state, map, nationId, isTarget);
  if (!options.length || dangerousWar(state, map, nationId)) return false;
  const best = options[0], need = A().margin * garrisonValue(state, best.to) * 1.1;
  const at = best.from, have = combatValue({ units: availableForces(state, at) }) + incoming(state, nationId, at);
  if (have >= need) return false;
  // Seulement si la cible est à sa portée : ce qui est libre au port, chez ses voisines et déjà sur place suffit. Sinon rien
  // (des troupes bloquées sur une île sans cible prenable ne servent à personne).
  const feedersAll = map.provinces.filter(d => owns(state, nationId, d.id) && d.id !== at && seaDestinations(map, d.id).some(x => x.id === at)).map(d => d.id);
  const landPool = id => (map.provinces.find(d => d.id === id)?.landConnections || [])
    .filter(n => owns(state, nationId, n) && !(landThreat(map, state, nationId, n) > 0)).reduce((w, n) => w + .8 * combatValue({ units: availableForces(state, n) }), 0);
  // Point de départ sur le continent (un port pris) : ses voisines par la terre le nourrissent directement.
  const pool = feedersAll.reduce((v, f) => v + combatValue({ units: availableForces(state, f) }) + landPool(f), 0) + landPool(at);
  if (have + pool < need) return false;
  const ok = (from, to) => {
    if (landThreat(map, state, nationId, from) > 0 || pendingTo(state, nationId, to) || sailingTo(state, nationId, to)) return false;
    const available = availableForces(state, from);
    if (combatValue({ units: available }) < combatValue({ units: MIN_STACK })) return false;
    const share = Math.min(.8, marchShare(state, nationId, from, available));
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * share)]));
    return LAND_UNIT_TYPES.some(k => units[k]) && queueMoveOrder(state, map, { nationId, fromId: from, toId: to, units }).ok;
  };
  // 1. Un point de port du continent (à soi) relié par la mer au point de départ : convoi.
  const feeders = map.provinces.filter(d => owns(state, nationId, d.id) && d.id !== at && seaDestinations(map, d.id).some(x => x.id === at)).map(d => d.id).sort();
  let sent = false;
  for (const f of feeders) if (ok(f, at)) { sent = true; break; }
  // 2. Une province voisine de ce port (ou du point de départ, s'il est sur le continent) lui envoie ses troupes (par la terre).
  for (const f of [...feeders, at]) {
    const near = (map.provinces.find(d => d.id === f)?.landConnections || []).filter(id => owns(state, nationId, id)).sort();
    for (const n of near) if (ok(n, f)) return true;
  }
  return sent;
}
/** Troupes déjà en route vers `id` (convois et marches à soi), en valeur de combat. */
function incoming(state, nationId, id) {
  let v = 0;
  for (const t of state.transports || []) if (t.nationId === nationId && t.toId === id && !t.returning) v += combatValue({ units: t.units || {} });
  for (const m of state.marches || []) if (m.nationId === nationId && m.toId === id && !m.returning) v += combatValue({ units: m.units || {} });
  return v;
}
