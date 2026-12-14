// Moteur — convois, étapes en mer, interceptions, débarquements (docs/V10-marine.md).

import { navalBonusFactor } from '../boosts.js';
import { fireFactorFor } from '../realtime/food.js';
import {
  COMBAT_TYPES, legacyForce, mergeForce, provinceForce, resolveBattle, splitForce, toLegacy, writeProvinceForce
} from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { addStationed, hasPassage } from '../passage.js';
import { addToProvince, emptyForceLocal, fight, lossCount, unitCount } from './battles.js';
import { isPortPoint, laneOf, routeTurns, seaDestinations, seaRoutesFrom } from './sea-routes.js';
import { ensureWar, recentTruce } from './diplomacy.js';
import { departureDiplomacy, pairTreaty, pairWar, provinceDef } from './shared.js';
import { continueRoute, routeFields } from '../realtime/itinerary.js';
import { archetypeOf, chance } from '../leaders.js';
import { levelOf } from '../difficulty.js';
import { warmonger } from '../realtime/personalities.js';

// --- V10 marine : convois, étapes en mer, interceptions, débarquements (docs/V10-marine.md) -----------------
/** Convoi : { id, nationId, fromId, toId, via, stage, turns, units, warships, wounds }.
 *  stage = étapes déjà parcourues (0 au départ) ; arrivée quand stage = turns. Position sur la route : stage / turns. */
/**
 * V17.1 : en temps réel, `stage` et `turns` d'un convoi comptent des JOURS (stage = jours écoulés, turns = durée) : le même
 * code fait avancer les convois d'un jour par appel. Une durée « en tours » de la carte (2, 4 pour l'île) vaut 30 jours
 * le tour (60 / 120 jours, RULES.realtime.durations). Au tour par tour : inchangé.
 */
export const seaDuration = (state, turns) => state?.mode === 'realtime' ? turns * RULES.realtime.durations.landPerSeaTurn : turns;
/** V17.1 : date de départ et d'arrivée d'un convoi temps réel (affichage, sauvegarde). */
export function stampConvoy(state, t, day = state.day) {
  if (state.mode !== 'realtime') return t;
  if (!Number.isFinite(t.departDay)) t.departDay = day;
  t.arriveDay = t.departDay + t.turns;
  return t;
}
export function embark(state, map, o, force) {
  const route = seaDestinations(map, o.fromId).find(x => x.id === o.toId)
    || { via: o.via || o.toId, turns: o.turns || routeTurns(o.fromId, o.via || o.toId, laneOf(map, o.fromId, o.via || o.toId)?.length, map) }; // V17.12 : durée par type de route (jamais la longueur dessinée sur la carte Leonardo)
  state.transportSequence = Math.max(1, Number(state.transportSequence) || 1);
  const id = `c${state.transportSequence++}`, turns = seaDuration(state, route.turns);
  state.transports.push({ id, nationId: o.nationId, fromId: o.fromId, toId: o.toId, via: route.via, lane: [o.fromId, route.via].sort().join('|'), stage: 0, turns, departed: state.turn,
    truces: trucesOf(state, o.nationId), ...(state.mode === 'realtime' ? departureDiplomacy(state, o.nationId, state.provinces[o.toId]?.ownerId) : {}), ...(o.navalStrike ? { strike: true } : {}), ...(o.passage ? { passage: true } : {}), ...(allyPortOf(state, o) ? { allyPort: allyPortOf(state, o) } : {}
    ), ...(state.mode === 'realtime' ? { departDay: state.day, arriveDay: state.day + turns } : {}), ...routeFields(o), ...(o.joint ? { joint: o.joint } : {}), ...toLegacy(force) });
  state.events.push({ turn: state.turn, type: 'convoy-departed', nationId: o.nationId, fromId: o.fromId, toId: o.toId, convoyId: id, turns, escort: force.units.warship, amount: unitCount(force) });
}
// V14.0 : convoi parti du port d'un allié (troupes stationnées qui rembarquent) : on retient l'allié, pour ne pas perdre
// le convoi si l'alliance est rompue pendant la traversée (voir rescueConvoy).
// V14.1 : trêves en cours au moment où le convoi lève l'ancre (pour reconnaître une trêve signée dans le même inter-tour,
// après son départ : le convoi fait alors demi-tour au lieu de débarquer).
export const trucesOf = (state, nationId) => (state.diplomacy?.treaties || []).filter(t => t.active !== false && t.type === 'ceasefire' && t.parties?.includes(nationId)).map(t => t.parties.find(x => x !== nationId)).filter(Boolean).sort();
/** V14.1 : la trêve `truce` avec `owner` a-t-elle été signée après le départ du convoi `t` ? (ancien convoi sans `truces` : règle V13). */
function truceAfterDeparture(t, truce, owner) {
  const departed = Number.isFinite(t.departed) ? t.departed : -Infinity, started = truce.started ?? 0;
  if (departed < started) return true;
  return departed === started && Array.isArray(t.truces) && !t.truces.includes(owner);
}
const allyPortOf = (state, o) => { const owner = state.provinces[o.fromId]?.ownerId; return owner && owner !== o.nationId ? owner : null; };
const laneKey = t => t.lane || [t.fromId, t.via].sort().join('|');
const convoyAlive = t => COMBAT_TYPES.some(k => (k === 'warship' ? t.warships : t.units?.[k]) > 0);
const writeConvoy = (t, force) => Object.assign(t, toLegacy(force));
/** Combat naval : `attacker` (flotte ou convoi) contre le convoi `t`. Les navires tirent ; la cargaison encaisse ×1,5.
 *  V19.0.1 (règle de Jack du 14/12/2026) : entre deux CONVOIS (kind 'sea'), les troupes embarquées se battent aussi entre
 *  elles (troopsAtSea), avec ou sans navire de guerre. Tirs simultanés, mêmes règles des deux côtés : « l'attaquant » n'est
 *  qu'une étiquette du journal, il n'a aucun avantage. Interception par un port (kind 'port') : inchangée. */
function navalClash(state, { attackerId, attackerForce, t, kind, provinceId }) {
  const shipsBefore = Number(t.warships) || 0, attackerShips = Number(attackerForce.units?.warship) || 0;
  const res = resolveBattle({ defender: legacyForce(t), attackers: [{ id: attackerId, force: attackerForce, warshipFactor: navalBonusFactor(state, attackerId), fireFactor: fireFactorFor(state, attackerId) }], naval: true, defenderWarshipFactor: navalBonusFactor(state, t.nationId), defenderFireFactor: fireFactorFor(state, t.nationId), troopsAtSea: kind === 'sea' && state.mode === 'realtime' }); // le tour par tour (ancien mode) garde ses règles
  const a = res.attackers[0];
  writeConvoy(t, res.defender);
  const destroyed = !convoyAlive(t), attackerAlive = COMBAT_TYPES.some(k => a.force.units[k] > 0);
  state.events.push({
    turn: state.turn, type: 'interception', kind, nationId: attackerId, attacker: attackerId, defender: t.nationId, target: t.nationId,
    provinceId, fromId: t.fromId, toId: t.toId, convoyId: t.id, escorted: legacyForce({ ...t, warships: t.warships + res.defenderLossesByType.warship }).units.warship > 0,
    attackerLosses: lossCount(a.lossesByType), defenderLosses: lossCount(res.defenderLossesByType),
    lossesByNation: { [attackerId]: a.lossesByType, [t.nationId]: res.defenderLossesByType }, convoyDestroyed: destroyed,
    ...(kind === 'sea' && state.mode === 'realtime' ? { attackerDestroyed: !attackerAlive, ...(!shipsBefore && !attackerShips ? { boarding: true } : {}) } : {}),
    ...(t.strike ? { strike: true, attackerLeft: a.force.units.warship } : {})
  });
  return a.force;
}
/**
 * Rencontres en mer, après l'avancée d'une étape :
 *  1. deux convois de nations en guerre sur la même route (dans un sens ou dans l'autre) se battent toujours (V19.0.1 :
 *     même sans navire de guerre, les troupes embarquées se battent) ; ordre déterministe (identifiants de convoi) ;
 *  2. interception depuis le port d'arrivée : à sa dernière étape en mer (stage = turns − 1), un convoi est attaqué
 *     par les navires de guerre à quai dans la province au bout de la route (`via`) si elle a un port construit et
 *     appartient à une nation en guerre contre lui. Les navires du convoi (escorte) ripostent.
 */
/**
 * V17.1 (temps réel, cahier V17 §5.4) : deux convois ennemis se rencontrent UNE fois, le jour où leurs positions se croisent
 * (sens opposés : somme des avancées ≥ trajet) ou se trouvent à moins d'un jour l'une de l'autre (même sens).
 */
function convoysMeet(state, x, y) {
  if (state.mode !== 'realtime') return true;
  if ((x.met || []).includes(y.id) || (y.met || []).includes(x.id)) return false;
  const opposite = x.fromId !== y.fromId;
  const met = opposite ? x.stage * y.turns + y.stage * x.turns >= x.turns * y.turns
    : Math.abs(x.stage / x.turns - y.stage / y.turns) * Math.max(x.turns, y.turns) <= RULES.realtime.battle.meetSameDirectionDays;
  if (met) { (x.met ||= []).push(y.id); (y.met ||= []).push(x.id); }
  return met;
}
// --- V17.16 : rencontres en mer (demande de Jack, docs/V17-cahier-des-charges.md « V17.16 — rencontres en mer ») ------------
// Ennemis : combat naval automatique (ci-dessus). Alliés : rien. Neutres (ni guerre ni alliance) dont l'un des convois est au
// joueur humain : « rencontre à décider » (state.pendingSeaContacts, sauvegardée) ; l'interface met le jeu en pause et pose
// la question « Engager le combat ? ». Neutres entre deux IA : l'IA laisse passer (rien). Une seule question par paire.
const humanPlayer = state => {
  const me = state.playerNationId;
  return me && state.controllers?.[me] !== 'ai' && !state.nations?.[me]?.eliminated ? me : null;
};
/** Effectif annoncé d'un convoi croisé : arrondi (« ≈ N unités »). */
export const roughAmount = n => n >= 10 ? Math.max(10, Math.round(n / 10) * 10) : n;
function neutralContact(state, x, y) {
  if (state.mode !== 'realtime' || state.tutorialMode) return; // V17.16 : jamais de question dans le tutoriel
  const me = humanPlayer(state);
  if (!me || (x.nationId !== me && y.nationId !== me)) return; // deux IA neutres : elles laissent passer
  if (pairTreaty(state, x.nationId, y.nationId, 'alliance')) return; // alliés : rien
  if (!convoysMeet(state, x, y)) return;
  const [mine, other] = x.nationId === me ? [x, y] : [y, x];
  state.seaContactSequence = Math.max(1, Number(state.seaContactSequence) || 1);
  const contact = { id: `sc${state.seaContactSequence++}`, day: state.day, nationId: other.nationId, convoyId: mine.id, otherId: other.id,
    amount: roughAmount(unitCount(legacyForce(other))), warships: Number(other.warships) || 0, myWarships: Number(mine.warships) || 0,
    fromId: mine.fromId, toId: mine.toId, truce: pairTreaty(state, me, other.nationId, 'ceasefire') };
  (state.pendingSeaContacts ||= []).push(contact);
  state.events.push({ turn: state.turn, type: 'sea-contact', nationId: me, target: other.nationId, contactId: contact.id, convoyId: mine.id, otherConvoyId: other.id,
    fromId: mine.fromId, toId: mine.toId, amount: contact.amount, warships: contact.warships });
}
/** Rencontres à décider encore valables (les deux convois toujours en mer) ; les autres sont oubliées. */
export function pendingSeaContacts(state) {
  if (!Array.isArray(state.pendingSeaContacts) || !state.pendingSeaContacts.length) return [];
  const alive = id => (state.transports || []).some(t => t.id === id && convoyAlive(t));
  state.pendingSeaContacts = state.pendingSeaContacts.filter(c => alive(c.convoyId) && alive(c.otherId) && !pairWar(state, state.playerNationId, c.nationId));
  return state.pendingSeaContacts;
}
/** Une question « Engager le combat ? » attend-elle le joueur ? (le temps ne doit pas avancer) */
export const seaContactPending = state => pendingSeaContacts(state).length > 0;
/** Combat naval immédiat entre deux convois (le premier attaque). Convois coulés retirés. */
function convoyBattle(state, atk, def) {
  const survivors = navalClash(state, { attackerId: atk.nationId, attackerForce: legacyForce(atk), t: def, kind: 'sea', provinceId: def.via });
  writeConvoy(atk, survivors);
  state.transports = state.transports.filter(convoyAlive);
}
/**
 * V17.17 — Rencontre en mer, le joueur a répondu « Laisser passer » : le dirigeant IA de l'autre convoi attaque-t-il quand
 * même ? Seulement avec des navires de guerre (seuls les navires tirent), et selon son caractère :
 *  - Conquérant : dès qu'il a commencé à faire la guerre (même délai que sur terre, Facile compris) et que sa flotte vaut au
 *    moins `margin` fois celle du joueur (marge du niveau de difficulté comprise) ; il ne rompt pas une trêve récente ;
 *  - Traître : opportuniste — un avantage net (2 fois la flotte du joueur, ou un convoi sans escorte), une fois sur deux,
 *    jamais en Facile ; il n'hésite pas à rompre une trêve (c'est une trahison) ;
 *  - Héros : seulement si le joueur est une nation belliqueuse (en guerre contre au moins 2 nations qu'il a attaquées) ;
 *  - Bâtisseur : jamais.
 * Déterministe (graine de la partie). Renvoie la raison ('conquest' | 'opportunity' | 'menace') ou null.
 */
export function seaAmbushReason(state, theirs, mine) {
  const ai = theirs.nationId, me = mine.nationId;
  if (state.mode !== 'realtime' || state.controllers?.[ai] !== 'ai' || state.nations?.[ai]?.eliminated || pairTreaty(state, ai, me, 'alliance')) return null;
  const ships = Number(theirs.warships) || 0, mineShips = Number(mine.warships) || 0;
  if (!ships) return null;
  const lvl = levelOf(state), ratio = mineShips ? ships / mineShips : Infinity;
  const C = RULES.realtime.ai.personality.conquerant;
  switch (archetypeOf(state, ai)) {
    case 'conquerant': {
      const start = C.startPeriods[0] + (lvl.warDelay || 0);
      if (state.turn < start || recentTruce(state, ai, me)) return null;
      return ratio >= C.margin + (lvl.marginAdd || 0) ? 'conquest' : null;
    }
    case 'traitre':
      if (lvl.oneAttack) return null; // Facile
      return (ratio >= 2 || !mineShips) && chance(state, 'sea-ambush', ai, mine.id, theirs.id) < .5 ? 'opportunity' : null;
    case 'heros':
      return warmonger(state, ai) === me && ratio >= 1 + (lvl.marginAdd || 0) ? 'menace' : null;
    default: return null;
  }
}
/**
 * Réponse du joueur à une rencontre en mer. `engage` : guerre déclarée à cette nation (règles de guerre existantes :
 * ensureWar — trahison si une trêve récente est rompue) et bataille navale tout de suite ; les autres rencontres
 * en attente avec la même nation deviennent aussi des combats (nations désormais ennemies). Sinon : rien, les deux continuent.
 */
export function answerSeaContact(state, { contactId, engage }) {
  const list = pendingSeaContacts(state), c = list.find(x => x.id === contactId);
  if (!c) return { ok: false, error: 'Ces convois se sont éloignés' };
  const me = state.playerNationId;
  if (!engage) {
    state.pendingSeaContacts = list.filter(x => x !== c);
    state.events.push({ turn: state.turn, type: 'sea-contact-pass', nationId: me, target: c.nationId, contactId: c.id, convoyId: c.convoyId, fromId: c.fromId, toId: c.toId, day: state.day });
    // V17.17 (Jack) : le joueur laisse passer, mais l'autre dirigeant peut décider d'attaquer quand même (son caractère, la
    // situation) : guerre (règles existantes : ensureWar, trahison si trêve récente) et bataille navale tout de suite.
    const mine = state.transports.find(t => t.id === c.convoyId), other = state.transports.find(t => t.id === c.otherId);
    const why = mine && other ? seaAmbushReason(state, other, mine) : null;
    if (!why) return { ok: true, engaged: false };
    const from = state.events.length;
    ensureWar(state, c.nationId, me);
    state.events.push({ turn: state.turn, type: 'sea-ambush', nationId: c.nationId, target: me, reason: why, contactId: c.id, convoyId: mine.id, otherConvoyId: other.id, fromId: c.fromId, toId: c.toId });
    convoyBattle(state, other, mine);
    // Les autres rencontres en attente avec cette nation : la guerre est déclarée, elles deviennent des combats ordinaires.
    state.pendingSeaContacts = (state.pendingSeaContacts || []).filter(x => x.nationId !== c.nationId);
    for (let i = from; i < state.events.length; i++) if (!Number.isFinite(state.events[i].day)) state.events[i].day = state.day;
    return { ok: true, engaged: false, ambushed: true, reason: why };
  }
  if (pairTreaty(state, me, c.nationId, 'alliance')) { state.pendingSeaContacts = list.filter(x => x !== c); return { ok: false, error: 'Vous êtes alliés : pas de combat' }; }
  const from = state.events.length;
  ensureWar(state, me, c.nationId);
  const fights = list.filter(x => x.nationId === c.nationId);
  state.pendingSeaContacts = list.filter(x => x.nationId !== c.nationId);
  let battles = 0;
  for (const f of [c, ...fights.filter(x => x !== c)]) {
    const mine = state.transports.find(t => t.id === f.convoyId), other = state.transports.find(t => t.id === f.otherId);
    if (!mine || !other || !convoyAlive(mine) || !convoyAlive(other)) continue;
    // V19.0.1 : même sans navire de guerre, les troupes embarquées se battent (plus de « croisement sans combat »).
    convoyBattle(state, mine, other); battles++;
  }
  for (let i = from; i < state.events.length; i++) if (!Number.isFinite(state.events[i].day)) state.events[i].day = state.day;
  return { ok: true, engaged: true, battles };
}
/** V17.1 : jours de traversée restants au moment de l'interception par le port d'arrivée (1 étape au tour par tour). */
const interceptAt = state => state.mode === 'realtime' ? RULES.realtime.durations.interceptDaysLeft : 1;
function navalEncounters(state) {
  const atSea = state.transports.filter(t => t.stage < t.turns).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const lanes = [...new Set(atSea.map(laneKey))].sort();
  for (const lane of lanes) {
    const here = atSea.filter(t => laneKey(t) === lane);
    for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      const x = here[i], y = here[j];
      if (x.nationId === y.nationId || !convoyAlive(x) || !convoyAlive(y)) continue;
      if (!pairWar(state, x.nationId, y.nationId)) { neutralContact(state, x, y); continue; } // V17.16
      // V19.0.1 (règle de Jack du 14/12/2026) : plus d'exception « aucun navire, personne ne tire » — les troupes embarquées
      // se battent entre elles (navalClash, troopsAtSea).
      if (state.mode !== 'realtime' && !x.warships && !y.warships) continue; // tour par tour (ancien mode) : inchangé
      if (!convoysMeet(state, x, y)) continue;
      // Le convoi le mieux armé est nommé « agresseur » au journal (égalité : identifiant le plus petit) ; ce n'est qu'une
      // étiquette : tout le monde tire en même temps, mêmes règles des deux côtés (test de symétrie V19.0.1).
      const [atk, def] = (y.warships > x.warships) ? [y, x] : [x, y];
      const survivors = navalClash(state, { attackerId: atk.nationId, attackerForce: legacyForce(atk), t: def, kind: 'sea', provinceId: def.via });
      writeConvoy(atk, survivors);
    }
  }
  for (const t of atSea) {
    if (t.stage !== t.turns - interceptAt(state) || !convoyAlive(t)) continue;
    const harbor = state.provinces[t.via];
    if (!harbor || !harbor.buildings?.port || !(harbor.warships > 0) || harbor.ownerId === t.nationId || !pairWar(state, harbor.ownerId, t.nationId)) continue;
    const { taken: fleet, rest } = splitForce(provinceForce(harbor), { warship: harbor.warships });
    const survivors = navalClash(state, { attackerId: harbor.ownerId, attackerForce: fleet, t, kind: 'port', provinceId: t.via });
    writeProvinceForce(harbor, mergeForce(rest, survivors));
  }
  state.transports = state.transports.filter(convoyAlive);
}
/**
 * Tour par tour : escorte arrivée dans une province SANS port construit : les navires ne peuvent pas y mouiller ; ils
 * repartent aussitôt en convoi vers leur port de départ (même route, même durée). Avec un port construit, ils restent.
 * Temps réel (V17.18.1) : ils restent toujours.
 */
export function dockEscort(state, map, provinceId, nationId, homeId, lane, turns) {
  // V17.18.1 (bêta de Jack : « lorsqu'on attaque une nation, les navires de guerre repartent d'où ils viennent, ce qui fait
  // perdre un temps considérable ; il faudrait qu'ils restent dans le port qu'ils viennent de prendre ») : en temps réel,
  // l'escorte reste TOUJOURS au point de port où elle arrive (port construit ou non), pour le joueur comme pour les IA.
  // Elle peut en repartir par mer quand on veut (embarquement depuis tout point de port possédé, V13). Défaite : les
  // survivants rembarquent et rentrent comme avant (turnBack). Le tour par tour garde la règle V10 / V13.
  if (state.mode === 'realtime') return;
  const p = state.provinces[provinceId];
  if (!p || p.ownerId !== nationId || p.buildings?.port || !(p.warships > 0)) return;
  if (state.provinces[homeId]?.ownerId !== nationId) return; // port de départ perdu : les navires restent à l'ancre
  const { taken, rest } = splitForce(provinceForce(p), { warship: p.warships });
  writeProvinceForce(p, rest);
  state.transportSequence = Math.max(1, Number(state.transportSequence) || 1);
  const id = `c${state.transportSequence++}`;
  state.transports.push({ id, nationId, fromId: provinceId, toId: homeId, via: homeId, lane, stage: 0, turns, returning: true, ...toLegacy(taken) });
  state.events.push({ turn: state.turn, type: 'convoy-departed', nationId, fromId: provinceId, toId: homeId, convoyId: id, turns, escort: taken.units.warship, amount: unitCount(taken), returning: true });
}
// V17.18 : convoi qui a changé de cap en pleine mer : son retour suit la route normale entre les deux ports (backTurns).
const backTurnsOf = t => Number(t.backTurns) > 0 ? Number(t.backTurns) : t.turns;
const hasLandTroops = force => LAND_UNIT_TYPES.some(k => force.units[k] > 0);
/** Demi-tour : le convoi (ou les survivants d'un débarquement repoussé) rentre à son port de départ par la même
 *  route, avec la même durée. Port de départ perdu : les unités sont perdues en mer. */
export function turnBack(state, t, force = legacyForce(t), reason = 'no-troops', map = null) {
  if (state.provinces[t.fromId]?.ownerId !== t.nationId && !hasPassage(state, t.nationId, state.provinces[t.fromId]?.ownerId)) {
    // V14.0 : parti de chez un ancien allié (alliance rompue pendant la traversée) : le convoi n'est plus perdu.
    if (t.allyPort && map) { rescueConvoy(state, map, t, force, t.toId, t.fromId); return; }
    state.events.push({ turn: state.turn, type: 'retreat-lost', nationId: t.nationId, provinceId: t.fromId, amount: unitCount(force), naval: true }); return;
  }
  state.transportSequence = Math.max(1, Number(state.transportSequence) || 1);
  const id = `c${state.transportSequence++}`;
  state.transports.push({ id, nationId: t.nationId, fromId: t.toId, toId: t.fromId, via: t.fromId, lane: laneKey(t), stage: 0, turns: backTurnsOf(t), returning: true, ...(t.allyPort ? { allyPort: t.allyPort } : {}), ...toLegacy(force) });
  state.events.push({ turn: state.turn, type: 'convoy-returning', reason, nationId: t.nationId, fromId: t.toId, toId: t.fromId, provinceId: t.toId, convoyId: id, amount: unitCount(force), turns: backTurnsOf(t) });
}
/**
 * V14.0 : convoi parti du port d'un allié, dont l'alliance a été rompue pendant la traversée (il n'a plus le droit d'y
 * accoster). Il n'est plus perdu : depuis l'endroit où il se trouve (`atId`), il met le cap sur le point de port AMI
 * (à soi, ou d'un allié) le plus proche par les routes de la carte (routes maritimes : leur durée ; côte à côte sur une
 * même île : 1 tour) ; la traversée dure ce chemin, au moins RULES.naval.minTurns. À défaut de port ami, il revient à son
 * point de départ (`departureId`) et y débarque : ses troupes sont alors rapatriées comme des troupes stationnées
 * (settleStationed). Toujours une ligne au journal.
 */
function friendlyPortRoute(state, map, nationId, atId) {
  const friendly = id => state.provinces[id]?.ownerId === nationId || hasPassage(state, nationId, state.provinces[id]?.ownerId);
  const dist = new Map([[atId, 0]]), done = new Set();
  for (;;) {
    let cur = null;
    for (const [id, d] of dist) if (!done.has(id) && (cur === null || d < dist.get(cur) || (d === dist.get(cur) && id < cur))) cur = id;
    if (cur === null) return null;
    done.add(cur);
    if (cur !== atId && isPortPoint(map, cur) && friendly(cur)) return { id: cur, turns: seaDuration(state, Math.max(RULES.naval.minTurns, dist.get(cur))) };
    const edges = [...(provinceDef(map, cur)?.landConnections || []).map(id => [id, 1]), ...seaRoutesFrom(map, cur).map(r => [r.via, r.turns])];
    for (const [id, w] of edges) if (state.provinces[id] && !done.has(id) && (!dist.has(id) || dist.get(cur) + w < dist.get(id))) dist.set(id, dist.get(cur) + w);
  }
}
function rescueConvoy(state, map, t, force, atId, departureId) {
  const amount = unitCount(force), port = friendlyPortRoute(state, map, t.nationId, atId);
  state.transportSequence = Math.max(1, Number(state.transportSequence) || 1);
  if (port) {
    const id = `c${state.transportSequence++}`, owner = state.provinces[port.id].ownerId;
    state.transports.push({ id, nationId: t.nationId, fromId: atId, toId: port.id, via: port.id, lane: [atId, port.id].sort().join('|'), stage: 0, turns: port.turns, returning: true, ...(owner !== t.nationId ? { allyPort: owner } : {}), ...toLegacy(force) });
    state.events.push({ turn: state.turn, type: 'convoy-rerouted', nationId: t.nationId, target: t.allyPort, fromId: atId, toId: port.id, provinceId: atId, convoyId: id, amount, turns: port.turns });
    return;
  }
  if (atId !== departureId) {
    // Aucun port ami : retour au point de départ, où il débarquera (branche d'arrivée ci-dessous).
    const id = `c${state.transportSequence++}`;
    state.transports.push({ id, nationId: t.nationId, fromId: atId, toId: departureId, via: departureId, lane: laneKey(t), stage: 0, turns: t.turns, returning: true, allyPort: t.allyPort, ...toLegacy(force) });
    state.events.push({ turn: state.turn, type: 'convoy-rerouted', nationId: t.nationId, target: t.allyPort, fromId: atId, toId: departureId, provinceId: atId, convoyId: id, amount, turns: t.turns, toDeparture: true });
    return;
  }
  addStationed(state, t.nationId, departureId, force); // rapatriées juste après (settleStationed)
  state.events.push({ turn: state.turn, type: 'convoy-rerouted', nationId: t.nationId, target: t.allyPort, fromId: atId, toId: departureId, provinceId: departureId, amount, landed: true });
}
/** Avancée des convois (1 étape par tour), rencontres en mer, puis arrivées : renfort, retour (allié) ou débarquement.
 *  V17.2 : `onLanding(toId, groups)` (temps réel) reçoit les débarquements au lieu du combat immédiat : ils ouvrent ou
 *  rejoignent une bataille en 3 assauts (src/domain/realtime/battles.js), qui fait rentrer les convois repoussés. */
export function resolveTransports(state, map, fought, { onLanding = null } = {}) {
  for (const t of state.transports) t.stage = (Number(t.stage) || 0) + 1;
  navalEncounters(state);
  const arriving = state.transports.filter(t => t.stage >= t.turns).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  state.transports = state.transports.filter(t => t.stage < t.turns);
  for (const toId of [...new Set(arriving.map(t => t.toId))].sort()) {
    const target = state.provinces[toId], here = arriving.filter(t => t.toId === toId), groups = new Map();
    for (const t of here) {
      const force = legacyForce(t);
      if (t.returning && target.ownerId !== t.nationId && hasPassage(state, t.nationId, target.ownerId)) { addStationed(state, t.nationId, toId, force); continue; }
      if (t.returning && target.ownerId !== t.nationId && t.allyPort) { rescueConvoy(state, map, t, force, toId, toId); continue; } // V14.0
      if (t.returning && target.ownerId !== t.nationId) {
        // Retour vers un port perdu entre-temps : plus de port où rentrer.
        state.events.push({ turn: state.turn, type: 'retreat-lost', nationId: t.nationId, provinceId: toId, amount: unitCount(force), naval: true });
        continue;
      }
      if (target.ownerId !== t.nationId && !hasLandTroops(force)) {
        // Navires seuls (patrouille, ou troupes perdues en mer) devant une côte étrangère : pas de débarquement,
        // demi-tour vers le port de départ par la même route.
        turnBack(state, t, legacyForce(t), t.strike ? 'strike' : 'no-troops', map);
        continue;
      }
      if (target.ownerId === t.nationId) {
        addToProvince(target, force);
        state.events.push({ turn: state.turn, type: 'convoy-arrived', nationId: t.nationId, fromId: t.fromId, toId, provinceId: toId, amount: unitCount(force), returning: Boolean(t.returning) });
        // V17.13 : escale d'un itinéraire — l'armée (escorte comprise) repart le lendemain vers l'étape suivante.
        if (!t.returning && t.route?.length && continueRoute(state, map, t, toId, force)) continue;
        if (!t.returning) dockEscort(state, map, toId, t.nationId, t.fromId, laneKey(t), backTurnsOf(t));
        continue;
      }
      if (hasPassage(state, t.nationId, target.ownerId)) {
        // V13.4 : chez un allié, le convoi débarque paisiblement : ses troupes stationnent (droit de passage).
        addStationed(state, t.nationId, toId, force);
        state.events.push({ turn: state.turn, type: 'convoy-arrived', nationId: t.nationId, fromId: t.fromId, toId, provinceId: toId, amount: unitCount(force), passage: true, target: target.ownerId });
        if (t.route?.length) continueRoute(state, map, t, toId, force); // V17.13 : escale chez l'allié
        continue;
      }
      if (t.passage) {
        // Parti pour stationner chez un allié qui ne l'est plus : pas de débarquement (jamais de guerre involontaire).
        state.events.push({ turn: state.turn, type: 'attack-cancelled', reason: 'passage-lost', nationId: t.nationId, fromId: t.fromId, provinceId: toId, naval: true });
        turnBack(state, t, force, 'ally', map);
        continue;
      }
      const truce = (state.diplomacy.treaties || []).find(x => x.active !== false && x.type === 'ceasefire' && x.parties.includes(t.nationId) && x.parties.includes(target.ownerId));
      if (truce && truceAfterDeparture(t, truce, target.ownerId)) {
        // V13 : cessez-le-feu conclu APRÈS le départ du convoi (ex. fenêtre Oui / Non) : pas de débarquement, le convoi
        // rentre. Un convoi parti alors que la trêve existait déjà est une violation délibérée : il débarque (guerre).
        // V14.1 : y compris une trêve signée dans le même inter-tour que le départ (avant : débarquement = trahison).
        state.events.push({ turn: state.turn, type: 'attack-cancelled', reason: 'ceasefire', nationId: t.nationId, fromId: t.fromId, provinceId: toId, naval: true });
        turnBack(state, t, force, 'ceasefire', map);
        continue;
      }
      const g = groups.get(t.nationId) || { nationId: t.nationId, force: emptyForceLocal(), originIds: [], retreatTo: [], mode: 'landing', convoys: [] };
      g.force = mergeForce(g.force, force); g.convoys.push(t);
      if (!g.originIds.includes(t.fromId)) { g.originIds.push(t.fromId); g.retreatTo.push(t.fromId); }
      groups.set(t.nationId, g);
    }
    if (!groups.size) continue;
    if (onLanding) { onLanding(toId, [...groups.values()]); continue; }
    // Débarquement repoussé : les survivants rembarquent et rentrent par la même route (pas de repli instantané).
    for (const r of fight(state, toId, [...groups.values()], fought, { naval: true })) turnBack(state, groups.get(r.nationId).convoys[0], r.force, 'repelled', map);
    const winner = groups.get(target.ownerId);
    if (winner) dockEscort(state, map, toId, winner.nationId, winner.convoys[0].fromId, laneKey(winner.convoys[0]), backTurnsOf(winner.convoys[0]));
  }
}
