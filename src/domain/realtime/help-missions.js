// V17.16.1 — Aide alliée bloquée (« mission d'aide »). Retour de bêta du 30/11/2026 : « un allié m'a envoyé des troupes par
// la mer ; elles sont arrivées puis reparties instantanément ». Décision de Jack (21 h 02) : verrou SYMÉTRIQUE — toute aide
// envoyée chez un allié (IA → joueur, joueur → IA, IA → IA) y reste bloquée RULES.realtime.helpMission.days jours.
// Module pur (sans DOM, sans hasard). Règles : docs/V17-cahier-des-charges.md, section « V17.16.1 — aide alliée ».
//
// `state.helpMissions = [{ nationId, host, start, until, locked, against:[…], extensions }]` : une mission par paire
// (nation qui aide, allié aidé) ; `locked` = nombre de ses unités chez cet allié réellement arrivées EN AIDE (les seules
// retenues : une armée de passage, une escale ou un surplus restent libres). Champ facultatif : absent des
// anciennes sauvegardes (les troupes d'une IA déjà stationnées reçoivent une mission au premier jour ; celles du joueur restent
// libres).
//  - Création / relance : une arrivée de troupes chez l'allié par droit de passage (marche ou convoi, hors escale d'itinéraire,
//    point de rassemblement d'une attaque commune et île mystérieuse) → `until = max(until, jour + days)`.
//  - Pendant le verrou : aucun ordre ne fait sortir ces troupes des terres de l'allié (queueMoveOrder → lockRefusal), sauf
//    grand danger chez soi (homeDanger : sa capitale, ou sa dernière province, attaquée ou visée par une armée qu'elle ne
//    tiendrait pas).
//  - Fin du verrou : l'IA rentre toute seule (engine/ai-help.js, aidMissionReturns), prolongée de `extendDays` tant que la
//    guerre contre l'agresseur dure (au plus `maxDays` depuis l'arrivée) ; la mission passe « sur le retour » (`leaving`,
//    `leftDay`) jusqu'au départ de la dernière troupe ; le joueur redevient libre (journal).
//  - Alliance rompue, guerre entre les deux, province de l'allié conquise, nation éliminée : règles existantes de
//    settleStationed (les troupes rentrent) ; la mission sans troupes disparaît (syncHelpMissions).

import { RULES } from '../constants.js';
import { legacyForce, mergeForce, normalizeForce, resolveCombat, COMBAT_TYPES } from '../combat.js';
import { aliveNations, atWar, recentAggressions } from '../leaders.js';
import { garrisonForce, hasPassage } from '../passage.js';
import { helpPacts } from '../alliances.js';
import { isMysteryIsland } from '../mystery-island.js';
import { isRealtime } from './clock.js';

const H = () => RULES.realtime.helpMission;
const unitCount = f => COMBAT_TYPES.filter(k => k !== 'warship').reduce((n, k) => n + (f.units[k] || 0), 0);

export const helpMissions = state => (Array.isArray(state?.helpMissions) ? state.helpMissions : []);
export const missionOf = (state, nationId, host) => helpMissions(state).find(m => m.nationId === nationId && m.host === host) || null;
/** Jours de verrou restants pour les troupes de `nationId` chez `host` (0 = libres). */
export function lockDaysLeft(state, nationId, host) {
  if (!isRealtime(state)) return 0;
  const m = missionOf(state, nationId, host);
  return m ? Math.max(0, m.until - state.day) : 0;
}
/** Troupes de `nationId` stationnées chez `host` (toutes provinces) : nombre d'unités terrestres. */
export function stationedCountAt(state, nationId, host) {
  return (state.stationed || []).filter(e => e.nationId === nationId && state.provinces[e.provinceId]?.ownerId === host)
    .reduce((n, e) => n + unitCount(legacyForce(e)), 0);
}
/** Troupes de `nationId` chez `host` : stationnées, plus en marche (ou en mer) d'une province de `host` à une autre. */
export function aidCountAt(state, nationId, host) {
  const inside = id => state.provinces[id]?.ownerId === host;
  return stationedCountAt(state, nationId, host) + [...(state.marches || []), ...(state.transports || [])]
    .filter(x => x.nationId === nationId && !x.returning && inside(x.fromId) && inside(x.toId)).reduce((n, x) => n + unitCount(legacyForce(x)), 0);
}
/** Nations qui menacent `host` (en guerre contre lui, ou qui l'ont attaqué récemment), hors `helper`. */
export const threatsTo = (state, host, helper) => aliveNations(state)
  .filter(n => n !== host && n !== helper && (atWar(state, host, n) || recentAggressions(state, 3).some(a => a.attacker === n && a.victim === host)));
/** Province point de rassemblement (attaque commune, V17.13) d'un engagement encore à lancer qui concerne `nationId`. */
export const rallyFor = (state, nationId, provinceId) => helpPacts(state).some(p => p.rally === provinceId && !p.launched && (p.ally === nationId || p.requester === nationId));
const lockable = (state, nationId, provinceId) => !isMysteryIsland(provinceId) && !rallyFor(state, nationId, provinceId);

/**
 * Grand danger chez soi : la CAPITALE de `nationId` (ou sa dernière province) attaquée (bataille en cours) ou visée par une armée hostile en route
 * (marche ou convoi) que sa garnison (alliés stationnés et renforts en route compris) ne tiendrait pas. Renvoie { provinceId } ou null.
 */
export function homeDanger(state, nationId) {
  const all = Object.keys(state.provinces || {}).filter(id => state.provinces[id]?.ownerId === nationId).sort();
  const capital = state.nations?.[nationId]?.capitalId;
  // Seulement sa capitale ou sa dernière province (nation presque éliminée) : une autre province menacée ne suffit pas.
  const ids = all.length === 1 ? all : all.filter(id => id === capital);
  const foe = n => n && n !== nationId && !hasPassage(state, n, nationId);
  for (const id of ids) {
    const parts = [
      ...(state.marches || []).filter(m => m.toId === id && foe(m.nationId) && !m.returning && m.hostile),
      ...(state.transports || []).filter(t => t.toId === id && foe(t.nationId) && !t.returning && !t.passage),
      ...(state.battles || []).filter(b => b.provinceId === id).flatMap(b => b.attackers || []).filter(e => foe(e.nationId))
    ];
    if (!parts.length) continue;
    const threat = parts.reduce((f, x) => mergeForce(f, legacyForce(x)), normalizeForce({}));
    threat.units.warship = 0; threat.wounds.warship = 0;
    if (!unitCount(threat)) continue;
    // Défense : garnison (alliés stationnés compris) + ses propres renforts déjà en route vers la province.
    const coming = [...(state.marches || []), ...(state.transports || [])].filter(x => x.nationId === nationId && x.toId === id && !x.hostile);
    const defense = coming.reduce((f, x) => mergeForce(f, legacyForce(x)), garrisonForce(state, id));
    const r = resolveCombat({ attacker: threat, defender: defense, fortLevel: state.provinces[id].buildings?.fort || 0 });
    if (r.captured) return { provinceId: id };
  }
  return null;
}

/**
 * Arrivée de troupes d'aide chez un allié : la mission commence, ou son compte repart (plafonné à maxDays depuis la PREMIÈRE
 * arrivée) ; `amount` unités de plus sont bloquées (`locked`). Seules ces unités sont retenues : d'autres troupes de la même
 * nation chez cet allié (de passage, venues avant ou en surplus) restent libres. Renvoie la mission.
 */
export function startMission(state, nationId, host, provinceId, amount, { silent = false } = {}) {
  state.helpMissions = helpMissions(state);
  let m = missionOf(state, nationId, host);
  const add = Math.max(0, Math.floor(Number(amount) || 0));
  // Mission sur le retour : une étape du retour (marche vers un port de l'allié) ne relance rien ; une NOUVELLE aide (après le
  // délai de cooldownDays) repart de zéro.
  if (m?.leaving) {
    if (state.day - (m.leftDay ?? state.day) < H().cooldownDays) return m;
    state.helpMissions = state.helpMissions.filter(x => x !== m); m = null;
  }
  if (!m) { m = { nationId, host, start: state.day, until: state.day + H().days, against: threatsTo(state, host, nationId), extensions: 0, locked: 0 }; state.helpMissions.push(m); }
  else { m.until = Math.max(m.until, Math.min(state.day + H().days, m.start + H().maxDays)); for (const n of threatsTo(state, host, nationId)) if (!m.against.includes(n)) m.against.push(n); m.against.sort(); }
  m.locked = Math.min((Number(m.locked) || 0) + add, aidCountAt(state, nationId, host));
  if (!silent) state.events.push({ turn: state.turn, day: state.day, type: 'aid-lock', nationId, target: host, provinceId, amount, days: m.until - state.day, until: m.until });
  return m;
}

/** Copie des troupes stationnées (nation|province → unités) avant les arrivées du jour. */
export const stationSnapshot = state => Object.fromEntries((state.stationed || []).map(e => [`${e.nationId}|${e.provinceId}`, unitCount(legacyForce(e))]));

/**
 * Après les arrivées du jour (day.js) : chaque arrivée par droit de passage (`movement` / `convoy-arrived` avec `passage`)
 * qui reste (pas d'escale d'itinéraire) ouvre ou relance la mission. `fromEvent` : index des événements du jour.
 */
export function noteAidArrivals(state, fromEvent) {
  if (!isRealtime(state)) return;
  const done = new Set();
  for (const e of state.events.slice(fromEvent)) {
    if (!e.passage || (e.type !== 'movement' && e.type !== 'convoy-arrived')) continue;
    const provinceId = e.toId, host = state.provinces[provinceId]?.ownerId, key = `${e.nationId}|${provinceId}`;
    if (done.has(key) || !host || host === e.nationId || !hasPassage(state, e.nationId, host)) continue;
    if (!(state.stationed || []).some(x => x.nationId === e.nationId && x.provinceId === provinceId)) continue;
    // Déplacement d'une province de l'allié à une autre (avance vers la province menacée, étape d'un retour) : ce n'est pas une
    // nouvelle aide — rien n'est relancé ni bloqué en plus.
    if (state.provinces[e.fromId]?.ownerId === host) continue;
    // Escale d'un itinéraire : l'armée repart le lendemain, elle n'est pas « en aide » ici.
    if ((state.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.stopover && o.nationId === e.nationId && o.fromId === provinceId)) continue;
    if (!lockable(state, e.nationId, provinceId)) continue;
    done.add(key);
    const amount = (state.events.slice(fromEvent).filter(x => x.passage && x.nationId === e.nationId && x.toId === provinceId && (x.type === 'movement' || x.type === 'convoy-arrived') && state.provinces[x.fromId]?.ownerId !== host)).reduce((n, x) => n + (Number(x.amount) || 0), 0);
    startMission(state, e.nationId, host, provinceId, amount);
  }
}

/**
 * Tous les jours : missions sans troupes retirées ; troupes d'une IA chez un allié sans mission (repli chez l'allié, ancienne
 * sauvegarde) → mission silencieuse (elles finiront par rentrer) ; verrou du joueur échu → ses troupes redeviennent libres
 * (journal). Les fins de mission des IA sont traitées par engine/ai-help.js (aidMissionReturns).
 */
export function syncHelpMissions(state) {
  if (!isRealtime(state)) return;
  // Champ créé à la première mission seulement (empreinte des parties sans aide intacte, comme pendingSeaContacts en V17.16).
  // Une mission sur le retour reste cooldownDays jours même sans troupes chez l'allié (étape du retour en marche vers un port).
  // Une mission sur le retour reste tant que ses troupes sont chez l'allié ou en route sur ses terres (jamais re-verrouillées).
  const enRoute = m => [...(state.marches || []), ...(state.transports || [])].some(x => x.nationId === m.nationId && state.provinces[x.toId]?.ownerId === m.host);
  const keep = m => m && typeof m === 'object' && hasPassage(state, m.nationId, m.host)
    && (m.leaving ? stationedCountAt(state, m.nationId, m.host) > 0 || enRoute(m) || state.day - (m.leftDay ?? 0) < H().cooldownDays
      : (m.locked = Math.min(Number(m.locked) || 0, aidCountAt(state, m.nationId, m.host))) > 0);
  if ('helpMissions' in state) state.helpMissions = helpMissions(state).filter(keep);
  for (const e of state.stationed || []) {
    const host = state.provinces[e.provinceId]?.ownerId;
    if (!host || host === e.nationId || state.controllers?.[e.nationId] !== 'ai') continue;
    if (missionOf(state, e.nationId, host) || !lockable(state, e.nationId, e.provinceId) || !hasPassage(state, e.nationId, host)) continue;
    if ((state.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === e.nationId && o.fromId === e.provinceId)) continue;
    startMission(state, e.nationId, host, e.provinceId, stationedCountAt(state, e.nationId, host), { silent: true });
  }
  for (const m of [...helpMissions(state)]) if (state.controllers?.[m.nationId] !== 'ai' && state.day >= m.until) {
    state.events.push({ turn: state.turn, day: state.day, type: 'aid-unlock', nationId: m.nationId, target: m.host, amount: stationedCountAt(state, m.nationId, m.host) });
    state.helpMissions = state.helpMissions.filter(x => x !== m);
  }
}

/**
 * Refus d'un ordre qui ferait sortir des troupes bloquées des terres de l'allié (null = permis). Toujours permis : vers une
 * autre province du même allié, depuis un point de rassemblement (attaque commune), au tour par tour, et en grand danger chez
 * soi (`early: true` : retour anticipé, à annoncer au journal).
 */
export function lockRefusal(state, { nationId, fromId, toId, amount = 0, hostName = null }) {
  const host = state.provinces[fromId]?.ownerId;
  if (!host || host === nationId) return null;
  const left = lockDaysLeft(state, nationId, host);
  if (!left) return null;
  if (state.provinces[toId]?.ownerId === host) return null;
  if (rallyFor(state, nationId, fromId)) return null;
  const { locked, free } = lockedAt(state, nationId, host);
  if (amount <= free) return null; // troupes de passage ou en surplus : libres
  const danger = homeDanger(state, nationId);
  if (danger) return { early: true, danger: danger.provinceId };
  return { error: `🔒 Aide bloquée : ${locked} troupes restent chez ${hostName || 'votre allié'} encore ${left} jour${left > 1 ? 's' : ''} (aide promise : ${H().days} jours)${free > 0 ? ` ; ${free} seulement sont libres` : ''}. Retour anticipé seulement si votre capitale (ou votre dernière province) est en grand danger.` };
}
/**
 * Troupes bloquées de `nationId` chez `host` et troupes encore libres de partir (stationnées chez l'allié − déjà en partance
 * hors de ses terres − bloquées). { locked: 0, free: tout } sans verrou.
 */
export function lockedAt(state, nationId, host) {
  const total = stationedCountAt(state, nationId, host);
  const leaving = (state.orders || []).filter(o => o.kind === 'move' && o.status === 'pending' && o.nationId === nationId && state.provinces[o.fromId]?.ownerId === host && state.provinces[o.toId]?.ownerId !== host)
    .reduce((n, o) => n + COMBAT_TYPES.filter(k => k !== 'warship').reduce((a, k) => a + (o.units?.[k] || 0), 0), 0);
  if (!lockDaysLeft(state, nationId, host)) return { locked: 0, free: Math.max(0, total - leaving) };
  // Le verrou porte sur un NOMBRE d'unités : l'allié garde toujours au moins le nombre promis, en comptant les troupes en
  // marche d'une de ses provinces à une autre (aidCountAt). Les stationnées en plus de ce nombre sont libres.
  const promised = Math.max(0, Math.floor(Number(missionOf(state, nationId, host)?.locked ?? total)));
  const free = Math.min(Math.max(0, aidCountAt(state, nationId, host) - leaving - promised), Math.max(0, total - leaving));
  return { locked: Math.max(0, total - leaving - free), free };
}
/** Assainit le champ à la lecture d'une sauvegarde. */
export function sanitizeHelpMissions(copy) {
  // (les champs facultatifs `leaving` / `leftDay` d'une mission d'IA sur le retour sont gardés tels quels)
  if (!('helpMissions' in copy)) return;
  copy.helpMissions = Array.isArray(copy.helpMissions) ? copy.helpMissions.filter(m => m && typeof m === 'object' && typeof m.nationId === 'string' && typeof m.host === 'string' && Number.isFinite(m.until))
    .map(m => ({ ...m, locked: Number.isFinite(m.locked) ? Math.max(0, Math.floor(m.locked)) : 1e9, start: Number.isFinite(m.start) ? m.start : m.until - H().days, against: Array.isArray(m.against) ? m.against.filter(x => typeof x === 'string') : [], extensions: Math.max(0, Math.floor(Number(m.extensions) || 0)) })) : [];
}
