// V13.4 — Droit de passage entre alliés (retour de bêta de Jack, 20/10/2026 : « Passage dans territoire allié
// nécessaire pour aider si guerre. Et automatiquement affecté lors de la signature de l'alliance. »).
// Module PUR : aucun DOM, aucun hasard. Règles : docs/V13-cahier-des-charges.md, section V13.4.
//
// - Le droit de passage n'est PAS un accord séparé : il fait partie de l'alliance (signée → passage libre réciproque,
//   rompue → plus de passage). Il n'existe aucun autre accord de passage dans le jeu.
// - Avec le passage, une nation peut envoyer ses troupes dans une province de son allié (par la terre, ou par la mer
//   jusqu'au point de port allié), les y STATIONNER, les en faire repartir, et elles DÉFENDENT cette province.
// - Troupes stationnées : `state.stationed = [{ nationId, provinceId, units:{…}, warships, wounds:{…} }]`
//   (une entrée par nation et par province ; champ facultatif, absent des anciennes sauvegardes).
// - Alliance rompue, nation éliminée, province passée à une nation non alliée : les troupes stationnées sont
//   rapatriées dans la province la plus proche de leur nation (`settleStationed`), sinon perdues. V17.16.1 (temps réel) :
//   GUERRE entre l'invité et l'hôte → les troupes attaquent la province où elles sont (realtime/day.js, stationedBetrayals).
// - V17.19 (temps réel, Jack 01/12/2026) : alliance rompue SANS guerre → renvoi DIFFÉRÉ. Les troupes restent
//   RULES.realtime.breakGrace.seconds secondes réelles (10 jours en ×1, 20 jours en ×2 : `state.rt.speed`, écrit par
//   l'interface) avant de rentrer, pour laisser à chacun le temps de déclarer la guerre (elles attaquent alors sur place).
//   `state.stationGrace = [{ nationId, host, since, until, days }]` (champ créé à la première rupture concernée).
import { COMBAT_TYPES, normalizeForce, mergeForce, splitForce, provinceForce, writeProvinceForce, legacyForce, toLegacy, emptyForce } from './combat.js';
import { RULES } from './constants.js';

export const PASSAGE_TEXT = 'Alliance : passage libre dans vos territoires';

const allied = (state, a, b) => (state.diplomacy?.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties?.includes(a) && t.parties?.includes(b));
const hasUnits = force => COMBAT_TYPES.some(k => force.units[k] > 0);

/** `nationId` peut-il entrer dans les provinces de `owner` ? Oui seulement s'ils sont alliés (l'alliance inclut le passage). */
export const hasPassage = (state, nationId, owner) => Boolean(owner && nationId) && owner !== nationId && allied(state, nationId, owner);

/** Entrée de troupes stationnées de `nationId` dans `provinceId`, ou null. */
export function stationedAt(state, provinceId, nationId) {
  return (state.stationed || []).find(e => e.provinceId === provinceId && e.nationId === nationId && hasUnits(legacyForce(e))) || null;
}
/** Force stationnée (format combat), vide si aucune. */
export const stationedForce = (state, provinceId, nationId) => { const e = stationedAt(state, provinceId, nationId); return e ? legacyForce(e) : emptyForce(); };
/** Toutes les troupes stationnées dans une province (alliés de son propriétaire). */
export const guestsAt = (state, provinceId) => (state.stationed || []).filter(e => e.provinceId === provinceId && hasUnits(legacyForce(e)));
/** Toutes les troupes stationnées d'une nation. */
export const stationedOf = (state, nationId) => (state.stationed || []).filter(e => e.nationId === nationId && hasUnits(legacyForce(e)));

/** Remplace la force stationnée de `nationId` dans `provinceId` (entrée retirée si vide). */
export function setStationedForce(state, nationId, provinceId, force) {
  state.stationed ||= [];
  const f = normalizeForce(force), i = state.stationed.findIndex(e => e.provinceId === provinceId && e.nationId === nationId);
  if (!hasUnits(f)) { if (i >= 0) state.stationed.splice(i, 1); return; }
  const entry = { nationId, provinceId, ...toLegacy(f) };
  if (i >= 0) state.stationed[i] = entry; else state.stationed.push(entry);
}
/** Ajoute des troupes stationnées (renfort). */
export function addStationed(state, nationId, provinceId, force) {
  setStationedForce(state, nationId, provinceId, mergeForce(stationedForce(state, provinceId, nationId), force));
}
/** Prélève `counts` unités ({ infantry, …, warship }) parmi les troupes stationnées ; renvoie la force prélevée. */
export function takeStationed(state, nationId, provinceId, counts) {
  const { taken, rest } = splitForce(stationedForce(state, provinceId, nationId), counts);
  setStationedForce(state, nationId, provinceId, rest);
  return taken;
}
/** Garnison complète d'une province : troupes du propriétaire + troupes alliées stationnées. */
export function garrisonForce(state, provinceId) {
  let f = provinceForce(state.provinces[provinceId]);
  for (const g of guestsAt(state, provinceId)) f = mergeForce(f, legacyForce(g));
  return f;
}

// --- V17.19 : renvoi différé après une rupture d'alliance sans guerre -----------------------------------------------
/** Vitesse du temps choisie par le joueur (1 = 1 jour par seconde, 2 = ×2 Premium), écrite par l'interface dans `state.rt.speed`. */
export const clockSpeedOf = state => state?.rt?.speed === 2 ? 2 : 1;
/** Jours de jeu qui font `RULES.realtime.breakGrace.seconds` secondes réelles à la vitesse actuelle (10 en ×1, 20 en ×2). */
export const graceDaysOf = state => Math.max(1, Math.ceil(RULES.realtime.breakGrace.seconds * clockSpeedOf(state)));
/** Renvoi différé en cours des troupes de `nationId` chez `host`, ou null. */
export function stationGraceOf(state, nationId, host) {
  if (state?.mode !== 'realtime') return null;
  return (Array.isArray(state.stationGrace) ? state.stationGrace : []).find(g => g.nationId === nationId && g.host === host && state.day < g.until) || null;
}
/** Jours avant le renvoi des troupes de `nationId` chez `host` (0 = aucun renvoi différé). */
export const graceDaysLeft = (state, nationId, host) => { const g = stationGraceOf(state, nationId, host); return g ? g.until - state.day : 0; };
/** Secondes réelles avant le renvoi, à la vitesse `speed` (1 ou 2) : ce que montre le compte à rebours. */
export const graceSecondsLeft = (state, nationId, host, speed = clockSpeedOf(state)) => Math.ceil(graceDaysLeft(state, nationId, host) / (speed === 2 ? 2 : 1));
/** Troupes terrestres et navires de `nationId` stationnés chez `host` (toutes provinces). */
const guestEntries = (state, nationId, host) => (state.stationed || []).filter(e => e.nationId === nationId && state.provinces[e.provinceId]?.ownerId === host && hasUnits(legacyForce(e)));
/**
 * Rupture SANS guerre entre `a` et `b` (temps réel) : les troupes de chacun stationnées chez l'autre restent graceDaysOf jours,
 * puis rentrent (settleStationed). Événement « station-grace » (journal, compte à rebours). Renvoie les renvois créés.
 */
export function startStationGrace(state, a, b) {
  if (state?.mode !== 'realtime') return [];
  const out = [], days = graceDaysOf(state);
  for (const [nationId, host] of [[a, b], [b, a]]) {
    const entries = guestEntries(state, nationId, host);
    if (!entries.length) continue;
    state.stationGrace = (Array.isArray(state.stationGrace) ? state.stationGrace : []).filter(g => !(g.nationId === nationId && g.host === host));
    const g = { nationId, host, since: state.day, until: state.day + days, days };
    state.stationGrace.push(g); out.push(g);
    const amount = entries.reduce((n, e) => n + COMBAT_TYPES.reduce((m, k) => m + (legacyForce(e).units[k] || 0), 0), 0);
    state.events?.push({ turn: state.turn, day: state.day, type: 'station-grace', nationId, target: host, provinceIds: entries.map(e => e.provinceId).sort(), amount, until: g.until, days, seconds: RULES.realtime.breakGrace.seconds });
  }
  return out;
}
/**
 * V17.19 : renvois différés en cours qui concernent `nationId` (ses troupes chez un ex-allié, ou celles d'un ex-allié chez lui) :
 * [{ nationId, host, other, mine, amount, provinceIds, daysLeft }] — pour le compte à rebours de l'interface.
 */
export function stationGraces(state, nationId) {
  if (state?.mode !== 'realtime' || !Array.isArray(state.stationGrace)) return [];
  return state.stationGrace.filter(g => (g.nationId === nationId || g.host === nationId) && state.day <= g.until).map(g => {
    const entries = guestEntries(state, g.nationId, g.host);
    const amount = entries.reduce((n, e) => n + COMBAT_TYPES.reduce((m, k) => m + (legacyForce(e).units[k] || 0), 0), 0);
    return { nationId: g.nationId, host: g.host, other: g.nationId === nationId ? g.host : g.nationId, mine: g.nationId === nationId, amount,
      provinceIds: entries.map(e => e.provinceId).sort(), daysLeft: Math.max(0, g.until - state.day) };
  }).filter(g => g.amount > 0).sort((a, b) => a.daysLeft - b.daysLeft || a.other.localeCompare(b.other));
}
const pendingWar = (state, a, b) => (state.orders || []).some(o => o.kind === 'diplomacy' && o.action === 'war' && o.status === 'pending' && [o.nationId, o.target].includes(a) && [o.nationId, o.target].includes(b));

/**
 * Remet de l'ordre dans les troupes stationnées (après une rupture d'alliance, une conquête ou une élimination) :
 *  - province redevenue la sienne : les troupes rejoignent la garnison ;
 *  - province d'un allié : elles restent ;
 *  - sinon (plus de passage) : rapatriement vers une province voisine à elle, sinon sa capitale, sinon sa première
 *    province ; à défaut, elles sont perdues. Un événement le dit au journal.
 */
export function settleStationed(state, map) {
  if (!state.stationed?.length) return;
  const keep = [];
  for (const e of [...state.stationed].sort((a, b) => a.provinceId.localeCompare(b.provinceId) || a.nationId.localeCompare(b.nationId))) {
    const force = legacyForce(e);
    if (!hasUnits(force)) continue;
    if (state.nations?.[e.nationId]?.eliminated) { state.events?.push({ turn: state.turn, type: 'stationed-lost', nationId: e.nationId, target: state.provinces[e.provinceId]?.ownerId,
      provinceId: e.provinceId, amount: COMBAT_TYPES.reduce((n, k) => n + force.units[k], 0), eliminated: true }); continue; }
    const p = state.provinces[e.provinceId], owner = p?.ownerId;
    if (owner === e.nationId) { writeProvinceForce(p, mergeForce(provinceForce(p), force)); continue; }
    if (hasPassage(state, e.nationId, owner)) { keep.push(e); continue; }
    // V17.16.1 (Jack, 30/11/2026) : en temps réel, une GUERRE entre l'invité et l'hôte ne renvoie pas les troupes chez elles :
    // elles restent sur place et attaquent la garnison (realtime/day.js, stationedBetrayals, appelé juste avant).
    if (state.mode === 'realtime' && owner && !state.nations?.[owner]?.eliminated && COMBAT_TYPES.some(k => k !== 'warship' && force.units[k] > 0) && (state.diplomacy?.wars || []).some(w => w.active !== false && w.participants?.includes(e.nationId) && w.participants?.includes(owner))) { keep.push(e); continue; }
    // V17.19 : rupture sans guerre récente → les troupes restent jusqu'à la fin du compte à rebours (ou jusqu'à la déclaration de
    // guerre en attente du jour, qui les fera attaquer sur place).
    const grace = owner && !state.nations?.[owner]?.eliminated ? (Array.isArray(state.stationGrace) ? state.stationGrace : []).find(g => g.nationId === e.nationId && g.host === owner) : null;
    if (grace && (state.day < grace.until || pendingWar(state, e.nationId, owner))) { keep.push(e); continue; }
    const own = id => Boolean(id) && state.provinces[id]?.ownerId === e.nationId;
    const near = (map?.provinces?.find(d => d.id === e.provinceId)?.landConnections || []).filter(own).sort()[0];
    const capital = state.nations?.[e.nationId]?.capitalId;
    const home = near || (own(capital) ? capital : null) || Object.keys(state.provinces).sort().find(own) || null;
    const amount = COMBAT_TYPES.reduce((n, k) => n + force.units[k], 0);
    if (home) {
      writeProvinceForce(state.provinces[home], mergeForce(provinceForce(state.provinces[home]), force));
      state.events?.push({ turn: state.turn, type: 'stationed-recalled', nationId: e.nationId, target: owner, provinceId: e.provinceId, toId: home, amount, ...(grace ? { afterGrace: true } : {}) });
    } else state.events?.push({ turn: state.turn, type: 'stationed-lost', nationId: e.nationId, target: owner, provinceId: e.provinceId, amount });
  }
  state.stationed = keep;
  // V17.19 : renvois différés terminés, sans troupes, ou devenus sans objet (alliance renouée, guerre, nation éliminée).
  if (Array.isArray(state.stationGrace)) state.stationGrace = state.stationGrace.filter(g => (state.day < g.until || pendingWar(state, g.nationId, g.host)) && !state.nations?.[g.nationId]?.eliminated && !state.nations?.[g.host]?.eliminated
    && !hasPassage(state, g.nationId, g.host) && keep.some(e => e.nationId === g.nationId && state.provinces[e.provinceId]?.ownerId === g.host));
}
