// V17.1 — Armées en marche par la terre (docs/V17-cahier-des-charges.md §6) : départ immédiat, trajet de 30 jours (20 pour une
// armée de cavalerie seule), rencontre en chemin, arrivée, rappel. Les convois (mer) restent dans engine/convoys.js (jours).
// Module pur. Une marche : { id, nationId, fromId, toId, units, warships, wounds, startDay, arriveDay, kind:'land',
// hostile, targetOwner, truces, passage?, returning?, recalled?, met? }.
// Convention des jours : `state.day` est le jour en cours ; advanceDay le traite puis passe au suivant. Une armée partie le
// jour D arrive pendant le traitement du jour arriveDay − 1 : elle est sur place le jour arriveDay (D + 30).

import { COMBAT_TYPES, legacyForce, mergeForce, normalizeForce, resolveCombat, toLegacy } from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { addStationed, hasPassage } from '../passage.js';
import { addToProvince, lossCount, takeOrderForces, unitCount } from '../engine/battles.js';
import { besieged, joinBattle } from './battles.js';
import { embark, stampConvoy, trucesOf } from '../engine/convoys.js';
import { ensureWar } from '../engine/diplomacy.js';
import { departureDiplomacy, pairTreaty, pairWar } from '../engine/shared.js';
import { fireFactorFor } from './food.js';
import { continueRoute, routeFields } from './itinerary.js';

const D = RULES.realtime.durations;
const hasUnits = f => COMBAT_TYPES.some(k => f.units[k] > 0);
const marchForce = m => legacyForce(m);

/**
 * V17.5b : facteur de distance d'un trajet terrestre (« plus c'est loin, plus c'est long ») : distance entre les repères des
 * deux provinces ÷ RULES.realtime.durations.landDistance.reference, borné à [min, max]. Sans carte : 1.
 */
export function landDistanceFactor(map, fromId, toId) {
  const L = D.landDistance, a = map?.provinces?.find(p => p.id === fromId)?.markerAnchor, b = map?.provinces?.find(p => p.id === toId)?.markerAnchor;
  if (!L || !a || !b) return 1;
  // V18 : une carte peut fixer sa propre distance de référence (super-continent : landDistanceReference).
  return Math.max(L.min, Math.min(L.max, Math.hypot(a.x - b.x, a.y - b.y) / (Number(map.landDistanceReference) || L.reference)));
}
/**
 * Durée d'un trajet terrestre : RULES.realtime.durations.land jours (cavalerie seule : cavalryLand), × le facteur de
 * distance quand la carte est donnée (V17.5b). Même durée pour l'attaquant et le défenseur.
 */
export function landTravelDays(units = {}, map = null, fromId = null, toId = null) {
  const others = LAND_UNIT_TYPES.filter(k => k !== 'cavalry').some(k => (units[k] || 0) > 0);
  const base = (units.cavalry || 0) > 0 && !others ? D.cavalryLand : D.land;
  return Math.max(1, Math.round(base * landDistanceFactor(map, fromId, toId)));
}
function nextMarchId(state) {
  state.marchSequence = Math.max(1, Number(state.marchSequence) || 1);
  return `m${state.marchSequence++}`;
}
/** Une armée prend la route : elle quitte sa province maintenant (elle ne la défend plus). */
export function createMarch(state, { nationId, fromId, toId, force, startDay = state.day, returning = false, passage = false, guest = false, map = null, days: fixed = null, carry = null }) {
  const owner = state.provinces[toId]?.ownerId ?? null;
  const legacy = toLegacy(force), days = fixed ?? landTravelDays(legacy.units, map, fromId, toId);
  const m = {
    id: nextMarchId(state), kind: 'land', nationId, fromId, toId, ...legacy, startDay, arriveDay: startDay + days,
    targetOwner: owner, hostile: !returning && owner !== nationId && !hasPassage(state, nationId, owner), truces: trucesOf(state, nationId),
    ...(returning ? {} : departureDiplomacy(state, nationId, owner)),
    ...(returning ? { returning: true } : {}), ...(passage ? { passage: true } : {}), ...(guest ? { guest: true } : {}),
    ...(returning ? {} : routeFields(carry)), ...(!returning && carry?.joint ? { joint: carry.joint } : {}) // V17.13 : suite de l'itinéraire, attaque commune
  };
  (state.marches ||= []).push(m);
  return m;
}
/**
 * Départ des ordres de déplacement du jour (joueur et IA), dans un ordre fixe. Par la terre : une marche ; par la mer :
 * un convoi (embark). Mêmes refus qu'au tour par tour : passage perdu, origine perdue.
 */
export function departMoves(state, map, orders) {
  const departed = []; // V17.13 : ordres réellement partis (pour le départ commun de l'allié)
  const moves = orders.filter(x => x.kind === 'move').sort((a, b) => a.fromId.localeCompare(b.fromId) || a.toId.localeCompare(b.toId) || a.nationId.localeCompare(b.nationId) || String(a.id).localeCompare(String(b.id)));
  for (const o of moves) {
    const owner = state.provinces[o.toId]?.ownerId, from = state.provinces[o.fromId];
    if (o.passage && o.routeType !== 'sea' && owner !== o.nationId && !hasPassage(state, o.nationId, owner)) {
      state.events.push({ turn: state.turn, type: 'attack-cancelled', nationId: o.nationId, fromId: o.fromId, provinceId: o.toId, reason: 'passage-lost' });
      continue;
    }
    // V17.2 : le défenseur ne peut pas quitter une province assiégée tant que la bataille dure (ses alliés stationnés non plus).
    if (besieged(state, o.fromId, o.nationId)) {
      state.events.push({ turn: state.turn, type: 'attack-cancelled', nationId: o.nationId, fromId: o.fromId, provinceId: o.toId, reason: 'besieged', naval: o.routeType === 'sea' });
      continue;
    }
    const guestOk = o.guest && from && from.ownerId !== o.nationId && hasPassage(state, o.nationId, from.ownerId);
    if (!from || (from.ownerId !== o.nationId && !guestOk)) {
      state.events.push({ turn: state.turn, type: 'attack-cancelled', nationId: o.nationId, fromId: o.fromId, provinceId: o.toId, reason: o.guest ? 'passage-lost' : 'origin-lost' });
      continue;
    }
    const force = takeOrderForces(state, o);
    if (!force || !hasUnits(force)) continue;
    departed.push(o);
    if (o.routeType === 'sea') embark(state, map, o, force);
    else {
      const m = createMarch(state, { nationId: o.nationId, fromId: o.fromId, toId: o.toId, force, passage: Boolean(o.passage), guest: Boolean(o.guest), map, carry: o });
      state.events.push({ turn: state.turn, type: 'march-departed', nationId: o.nationId, fromId: o.fromId, toId: o.toId, provinceId: o.toId, marchId: m.id, amount: unitCount(force), arriveDay: m.arriveDay, hostile: m.hostile });
    }
    state.ai?.replay?.push({ turn: state.turn, nationId: o.nationId, action: 'move', target: o.toId });
  }
  return departed;
}
/** Jours déjà parcourus par une marche à la fin du jour `day`. */
const progressed = (m, day) => Math.max(0, day + 1 - m.startDay);
const duration = m => Math.max(1, m.arriveDay - m.startDay);
const MEET = () => RULES.realtime.battle.meet;
/**
 * V18.2 — Où se trouve l'icône d'une marche (même tracé que l'interface : droite entre les repères des deux provinces,
 * extrémités raccourcies de `trim`, au plus 30 % du trajet) à l'avancement `f` (0 au départ, 1 à l'arrivée). null sans carte.
 */
export function marchPoint(map, m, f) {
  const a = map?.provinces?.find(p => p.id === m.fromId)?.markerAnchor, b = map?.provinces?.find(p => p.id === m.toId)?.markerAnchor;
  if (!a || !b) return null;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!len) return { x: a.x, y: a.y };
  const t = Math.min(MEET().trim, len * .3) / len, g = t + (1 - 2 * t) * Math.max(0, Math.min(1, f));
  return { x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g };
}
/**
 * V18.2 — Contact de deux marches pendant le jour `day` : leurs icônes avancent en ligne droite du début à la fin du jour ;
 * contact si elles passent à moins de RULES.realtime.battle.meet.radius l'une de l'autre. Renvoie le point de contact
 * (milieu des deux icônes au plus près) ou null. Sans carte : null (seule la règle des sens opposés s'applique).
 */
export function marchContact(map, a, b, day) {
  const fa0 = Math.max(0, day - a.startDay) / duration(a), fa1 = progressed(a, day) / duration(a);
  const fb0 = Math.max(0, day - b.startDay) / duration(b), fb1 = progressed(b, day) / duration(b);
  if (fa0 >= 1 || fb0 >= 1) return null; // déjà arrivée la veille
  const a0 = marchPoint(map, a, fa0), a1 = marchPoint(map, a, fa1), b0 = marchPoint(map, b, fb0), b1 = marchPoint(map, b, fb1);
  if (!a0 || !a1 || !b0 || !b1) return null;
  // Écart relatif d(t) = (a0 − b0) + t × ((a1 − a0) − (b1 − b0)), t dans [0, 1] : plus petit écart en t*.
  const rx = a0.x - b0.x, ry = a0.y - b0.y, vx = (a1.x - a0.x) - (b1.x - b0.x), vy = (a1.y - a0.y) - (b1.y - b0.y);
  const vv = vx * vx + vy * vy, t = vv ? Math.max(0, Math.min(1, -(rx * vx + ry * vy) / vv)) : 0;
  if (Math.hypot(rx + t * vx, ry + t * vy) > MEET().radius) return null;
  const pa = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t }, pb = { x: b0.x + (b1.x - b0.x) * t, y: b0.y + (b1.y - b0.y) * t };
  return { x: Math.round((pa.x + pb.x) / 2), y: Math.round((pa.y + pb.y) / 2) };
}
/** V18.2 : `a` part envahir une province de la nation de `b` (marche hostile, pas un retour) : entrer chez quelqu'un = guerre. */
const invades = (a, b) => a.hostile && !a.returning && a.targetOwner === b.nationId;
/**
 * Rencontre en chemin (§5.6) : deux armées ennemies qui se croisent se battent en rase campagne (3 passes, sans forteresse,
 * sans prise), une seule fois par paire.
 * V17.16 (Jack : « des troupes ennemies qui se croisent entrent en guerre automatiquement ») : deux nations DÉJÀ en guerre
 * se battent aussi quand l'une des armées rentre chez elle ou n'est pas en route pour attaquer ; deux armées qui partent
 * chacune envahir l'autre se battent (entrer chez quelqu'un = guerre). Alliés : jamais. Neutres en transit (droit de
 * passage chez un tiers) : rien.
 * V18.2 (bêta de Jack du 11/12/2026 : « des troupes ennemies se sont croisées et il n'y a eu aucun combat », règle du
 * 30/11 : troupes ennemies qui se croisent sur terre → combat automatique) : avant, seules deux armées sur la MÊME frontière
 * en sens opposés pouvaient se rencontrer. Désormais, avec la carte, toute paire d'armées dont les icônes se croisent sur
 * la carte (même route en sens opposés, armée rattrapée sur la même route — rappel, cavalerie plus rapide —, routes qui se
 * coupent ou qui se rejoignent devant une ville, armée redirigée ou rappelée en chemin, étape d'un long itinéraire) : même
 * calcul que l'affichage (marchPoint). Et une armée qui part envahir une nation se bat contre toute armée de cette nation
 * qu'elle croise, même quand celle-ci ne va pas attaquer (avant : seulement si les deux attaquaient).
 */
export function marchEncounters(state, day = state.day, map = null) {
  const list = [...(state.marches || [])].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.nationId === b.nationId) continue;
    if (!pairWar(state, a.nationId, b.nationId) && !invades(a, b) && !invades(b, a)) continue;
    if ((a.met || []).includes(b.id) || pairTreaty(state, a.nationId, b.nationId, 'alliance')) continue;
    if (!hasUnits(marchForce(a)) || !hasUnits(marchForce(b))) continue;
    const opposite = a.fromId === b.toId && a.toId === b.fromId, da = duration(a), db = duration(b);
    const crossedOpposite = opposite && progressed(a, day) * db + progressed(b, day) * da >= da * db;
    // Même route en sens opposés : la règle exacte d'avant (rencontre quand les avancées couvrent tout le trajet) ; sinon le
    // contact des icônes sur la carte.
    const at = map && !opposite ? marchContact(map, a, b, day) : null;
    if (!crossedOpposite && !at) continue;
    (a.met ||= []).push(b.id); (b.met ||= []).push(a.id);
    const [first, second] = [a, b].sort((x, y) => x.fromId.localeCompare(y.fromId) || String(x.id).localeCompare(String(y.id)));
    ensureWar(state, first.nationId, second.nationId);
    const r = resolveCombat({ attacker: marchForce(first), defender: marchForce(second), mode: 'land', fireFactor: fireFactorFor(state, first.nationId), defenderFireFactor: fireFactorFor(state, second.nationId) });
    Object.assign(first, toLegacy(r.attacker)); Object.assign(second, toLegacy(r.defender));
    const how = opposite ? 'opposite' : a.fromId === b.fromId && a.toId === b.toId ? 'chase' : 'cross';
    const point = at || (map ? marchPoint(map, first, Math.min(1, progressed(first, day) / duration(first))) : null);
    state.events.push({ turn: state.turn, type: 'field-battle', attacker: first.nationId, defender: second.nationId, provinceId: first.toId, fromId: first.fromId,
      otherFromId: second.fromId, otherToId: second.toId, crossing: how, ...(point ? { at: { x: Math.round(point.x), y: Math.round(point.y) } } : {}),
      originIds: [first.fromId, second.fromId], attackerLosses: lossCount(r.attackerLossesByType), defenderLosses: lossCount(r.defenderLossesByType),
      lossesByNation: { [first.nationId]: r.attackerLossesByType, [second.nationId]: r.defenderLossesByType } });
  }
  state.marches = (state.marches || []).filter(m => hasUnits(marchForce(m)));
}
/** Demi-tour d'une armée arrivée au bout de sa route sans pouvoir entrer : elle rentre par le même trajet. */
function sendBack(state, m, force, day) {
  createMarch(state, { nationId: m.nationId, fromId: m.toId, toId: m.fromId, force, startDay: day + 1, returning: true, days: Math.max(1, m.arriveDay - m.startDay) }); // même trajet, même durée
}
/** Arrivée chez soi (retour ou repli) : province d'origine encore à soi, sinon chez l'allié, sinon perdue (règles actuelles). */
function arriveHome(state, m, force) {
  const p = state.provinces[m.toId];
  if (p?.ownerId === m.nationId) { addToProvince(p, force); state.events.push({ turn: state.turn, type: 'march-returned', nationId: m.nationId, fromId: m.fromId, toId: m.toId, provinceId: m.toId, amount: unitCount(force) }); return; }
  if (p && hasPassage(state, m.nationId, p.ownerId)) { addStationed(state, m.nationId, m.toId, force); return; }
  state.events.push({ turn: state.turn, type: 'retreat-lost', nationId: m.nationId, provinceId: m.toId, amount: unitCount(force) });
}
/**
 * Arrivées du jour : renfort chez soi, stationnement chez un allié, retour, ou bataille (V17.2 : realtime/battles.js,
 * 3 assauts sur 6 jours ; les survivants d'une attaque repoussée rentrent par la route). La cible est revérifiée à l'arrivée : passage perdu, trêve signée après le départ, province passée à
 * une nation avec qui l'on n'est pas en guerre → demi-tour. Toutes les nations qui arrivent le même jour sur une province
 * combattent ensemble (B2). Les survivants d'une attaque repoussée rentrent par la route (30 jours).
 */
export function marchArrivals(state, map, fought, day = state.day) {
  const arriving = (state.marches || []).filter(m => day + 1 >= m.arriveDay).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  if (!arriving.length) return;
  state.marches = state.marches.filter(m => !arriving.includes(m));
  for (const toId of [...new Set(arriving.map(m => m.toId))].sort()) {
    const target = state.provinces[toId], groups = new Map();
    for (const m of arriving.filter(x => x.toId === toId)) {
      const force = marchForce(m), owner = target?.ownerId;
      if (m.returning) { arriveHome(state, m, force); continue; }
      if (owner === m.nationId) { addToProvince(target, force); state.events.push({ turn: state.turn, type: 'movement', nationId: m.nationId, fromId: m.fromId, toId, amount: unitCount(force) }); continueRoute(state, map, m, toId, force); continue; }
      if (hasPassage(state, m.nationId, owner)) {
        addStationed(state, m.nationId, toId, force);
        state.events.push({ turn: state.turn, type: 'movement', nationId: m.nationId, fromId: m.fromId, toId, amount: unitCount(force), passage: true, target: owner });
        continueRoute(state, map, m, toId, force); // V17.13 : escale chez l'allié, l'armée repart le lendemain
        continue;
      }
      if (m.passage) { state.events.push({ turn: state.turn, type: 'attack-cancelled', nationId: m.nationId, fromId: m.fromId, provinceId: toId, reason: 'passage-lost' }); sendBack(state, m, force, day); continue; }
      // V19 : la province visée est passée aux Barbares pendant la marche (renfort chez soi, aide, ou attaque contre une
      // nation) : demi-tour, l'armée ne se jette pas sur une garnison barbare qu'elle n'a pas choisie.
      if (owner !== m.targetOwner && (owner ? !pairWar(state, m.nationId, owner) : !m.hostile || m.targetOwner != null)) {
        state.events.push({ turn: state.turn, type: 'attack-cancelled', nationId: m.nationId, fromId: m.fromId, provinceId: toId, reason: 'target-changed' }); sendBack(state, m, force, day); continue;
      }
      const truce = owner && (state.diplomacy.treaties || []).find(t => t.active !== false && t.type === 'ceasefire' && t.parties.includes(m.nationId) && t.parties.includes(owner));
      if (truce && !(m.truces || []).includes(owner)) {
        // Trêve conclue après le départ : pas d'attaque, l'armée rentre (une armée partie malgré la trêve la viole : combat).
        state.events.push({ turn: state.turn, type: 'attack-cancelled', reason: 'ceasefire', nationId: m.nationId, fromId: m.fromId, provinceId: toId }); sendBack(state, m, force, day); continue;
      }
      const g = groups.get(m.nationId) || { nationId: m.nationId, force: normalizeForce({}), originIds: [], retreatTo: [], mode: 'land', marches: [] };
      g.force = mergeForce(g.force, force); g.marches.push(m);
      if (!g.originIds.includes(m.fromId)) { g.originIds.push(m.fromId); g.retreatTo.push(m.fromId); }
      groups.set(m.nationId, g);
    }
    // V17.2 : une bataille en 3 assauts commence (ou les arrivants rejoignent celle en cours, au prochain assaut).
    if (groups.size) joinBattle(state, toId, [...groups.values()], day);
  }
}
/**
 * Rappel d'une armée en route (§6) : demi-tour sur place, le retour dure le temps déjà parcouru. Rappelée le jour même de
 * son départ : elle rentre aussitôt. { ok, error?, arriveDay? }
 */
export function recallMarch(state, { nationId, marchId }) {
  const m = (state.marches || []).find(x => x.id === marchId);
  if (!m || m.nationId !== nationId) return { ok: false, error: 'Armée introuvable' };
  if (m.returning) return { ok: false, error: 'Cette armée rentre déjà' };
  const elapsed = Math.max(0, state.day - m.startDay), force = marchForce(m);
  state.marches = state.marches.filter(x => x !== m);
  const back = { ...m, fromId: m.toId, toId: m.fromId };
  if (!elapsed) { arriveHome(state, back, force); return { ok: true, arriveDay: state.day }; }
  // V18.0.1 : vrai demi-tour EN PLACE — la marche de retour couvre la même route entière en sens inverse, déjà parcourue
  // à la même position (avant : une route de `elapsed` jours qui partait de la cible ; rediriger l'armée rappelée vers son
  // ancienne cible l'y « téléportait » plus tôt qu'en y allant tout droit, et l'icône repartait du bout de la route).
  const remaining = Math.max(1, m.arriveDay - state.day);
  const r = createMarch(state, { nationId, fromId: m.toId, toId: m.fromId, force, startDay: state.day - remaining, returning: true, days: remaining + elapsed });
  r.arriveDay = state.day + elapsed; r.recalled = true;
  state.events.push({ turn: state.turn, type: 'march-recalled', nationId, fromId: m.fromId, toId: m.toId, provinceId: m.fromId, marchId: r.id, amount: unitCount(force), arriveDay: r.arriveDay });
  return { ok: true, marchId: r.id, arriveDay: r.arriveDay };
}
/** Position sur la carte d'un convoi qui a changé de cap en pleine mer (seaStart → port visé), ou null sans carte. */
function seaPointOf(map, t) {
  const d = map?.provinces?.find(p => p.id === t.toId), end = d?.port?.anchor || d?.markerAnchor;
  if (!end || !t.seaStart) return null;
  const T = Math.max(1, Number(t.turns) || 1), f = Math.max(0, Math.min(T, Math.floor(Number(t.stage) || 0))) / T;
  return { x: Math.round((t.seaStart.x + (end.x - t.seaStart.x) * f) * 10) / 10, y: Math.round((t.seaStart.y + (end.y - t.seaStart.y) * f) * 10) / 10 };
}
/** Rappel d'un convoi en mer : il fait demi-tour sur place, le retour dure les jours déjà passés en mer. */
export function recallConvoy(state, { nationId, convoyId }, map = null) {
  const t = (state.transports || []).find(x => x.id === convoyId);
  if (!t || t.nationId !== nationId) return { ok: false, error: 'Convoi introuvable' };
  if (t.returning) return { ok: false, error: 'Ce convoi rentre déjà' };
  const elapsed = Math.max(0, Math.floor(Number(t.stage) || 0)), force = legacyForce(t);
  state.transports = state.transports.filter(x => x !== t);
  if (!elapsed) { arriveHome(state, { nationId, fromId: t.toId, toId: t.fromId }, force); return { ok: true, arriveDay: state.day }; }
  state.transportSequence = Math.max(1, Number(state.transportSequence) || 1);
  const id = `c${state.transportSequence++}`;
  // V18.0.1 : vrai demi-tour EN PLACE (comme la marche) : même route entière en sens inverse, à la même position ; le port de
  // départ et le jour de prise de la mer sont gardés (règle « jamais de raccourci » d'une redirection ensuite). Un convoi
  // qui avait déjà changé de cap en pleine mer (seaStart) change encore de cap là où il est (avec la carte ; durée inchangée :
  // le temps passé en mer depuis ce changement de cap).
  const T = Math.max(1, Math.floor(Number(t.turns) || 1)), s = Math.min(T, elapsed);
  const seaFrom = t.seaFrom || t.fromId, seaSince = Number.isFinite(t.seaSince) ? t.seaSince : Number.isFinite(t.departDay) ? t.departDay : state.day - elapsed;
  const keep = { seaFrom, seaSince, ...(t.allyPort ? { allyPort: t.allyPort } : {}), ...toLegacy(force) };
  const here = t.seaStart ? seaPointOf(map, t) : null;
  const back = stampConvoy(state, t.seaStart
    ? { id, nationId, fromId: t.toId, toId: t.fromId, via: t.fromId, lane: [t.toId, t.fromId].sort().join('|'), stage: 0, turns: elapsed, departDay: state.day, returning: true, recalled: true, ...(here ? { seaStart: here } : {}), ...keep }
    : { id, nationId, fromId: t.toId, toId: t.fromId, via: t.fromId, lane: t.lane || [t.fromId, t.via].sort().join('|'), stage: T - s, turns: T, departDay: state.day - (T - s), returning: true, recalled: true, ...keep });
  state.transports.push(back);
  state.events.push({ turn: state.turn, type: 'convoy-returning', reason: 'recalled', nationId, fromId: t.toId, toId: t.fromId, provinceId: t.toId, convoyId: id, amount: unitCount(force), turns: elapsed });
  return { ok: true, convoyId: id, arriveDay: back.arriveDay };
}
/** Toutes les unités d'une nation en marche (comptées dans son armée, et pour savoir si elle est éliminée). */
export const marchesOf = (state, nationId) => (state.marches || []).filter(m => m.nationId === nationId);
