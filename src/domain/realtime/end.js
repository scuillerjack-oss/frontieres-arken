// V17.8 — Fins de partie du temps réel (docs/V17-cahier-des-charges.md §9.1), vérifiées chaque jour par advanceDay.
// Module pur, déterministe, sans DOM.
//
// 1. Conquête du monde → victoire immédiate : une nation tient les 5 capitales (règle V10) — 'capitals' — ou elle est la
//    seule nation non éliminée — 'last-nation'. L'île mystérieuse n'est pas exigée (cahier : capitales ou dernière nation).
// 2. Défaite : le joueur est éliminé — 'player-eliminated'.
// 3. Fin du temps : le dernier jour (31 décembre 2041 ; partie courte : 31 décembre 2033) — 'turn-limit' (nom gardé :
//    palmarès et titres le lisent) → le classement à points désigne le vainqueur.
// 4. Paix générale, proposée AU JOUEUR SEUL : toutes les nations restantes alliées deux à deux et aucun combat entre elles
//    depuis 90 jours → offre (state.endOffer.offerDay). Accepter → 'peace', le classement désigne le vainqueur. Refuser →
//    reproposée tous les 180 jours tant que la condition dure. Une alliance rompue (ou un combat) remet le compteur à zéro.
//    L'IA ne termine jamais une partie par la paix (aucune offre sans joueur humain vivant).
// 5. V17.20 — Victoire en alliance, proposée AU JOUEUR SEUL (cahier V17.20 §2) : il ne reste en jeu que le joueur et ses
//    alliés (un ou plusieurs), sans aucune guerre ni combat entre survivants depuis 15 jours (une guerre ou un combat remet le
//    compteur à zéro) → offre (state.endOffer.allianceOfferDay), le jeu en pause. Terminer → 'alliance', le joueur gagne.
//    Continuer → l'offre ne revient pas tant que le même groupe tient (allianceDeclined = les alliés, triés) ; elle revient
//    si la situation change puis se reforme (un allié éliminé, une alliance rompue puis renouée…). Jamais pour une IA.
//    Elle remplace la paix générale pour le joueur : toutes les nations restantes alliées deux à deux, joueur vivant, c'est
//    déjà « le joueur et ses alliés » — et la victoire en alliance lui donne la victoire au lieu du classement.
//    Champs écrits seulement quand la situation existe (une partie sans elle garde une sauvegarde identique à la V17.19).
// 6. V19.1 (Jack, 14/12/2026 : « on ne peut pas gagner tant qu'il reste des Barbares sur la carte ») : sur une carte qui a des
//    Barbares, aucune victoire par conquête (5 capitales, dernière nation, victoire en alliance) tant qu'une province est
//    encore barbare (terres sauvages ET provinces reprises par une invasion), pour le joueur comme pour les IA. La nation (ou
//    le groupe du joueur et de ses alliés) qui remplit la condition reçoit « Il reste N terres barbares à soumettre pour
//    gagner » (événement 'barbarian-remaining', à chaque changement du nombre). La fin au chrono et la paix ne changent pas.
// L'interface arrête le temps sur la fenêtre d'offre et sur l'écran de fin (§1.1).

import { RULES } from '../constants.js';
import { barbarianProvinces, barbariansLeft, hasBarbarians } from '../barbarians.js';
import { pairTreaty, pairWar } from '../engine/shared.js';
import { capitalsVictor } from '../engine/turn.js';
import { gameDaysOf, isRealtime } from './clock.js';
import { countFamineDay, isRankingDay, refreshRanking } from './ranking.js';

const E = () => RULES.realtime.end;
// Événements qui sont un combat entre nations (batailles, assauts, rencontres, interceptions, bombardements).
const COMBAT_EVENTS = new Set(['battle', 'conquest', 'assault', 'field-battle', 'interception', 'bombardment', 'naval-battle', 'convoy-battle']);
const NATION_KEYS = /nation|owner|defender|attacker|winner|from$|^to$|target/i;

/** Mémoire de l'offre de paix (créée à la volée pour une sauvegarde V17.1 à V17.7). */
export function endOfferOf(state) {
  const o = state.endOffer && typeof state.endOffer === 'object' ? state.endOffer : (state.endOffer = {});
  for (const k of ['peaceSince', 'nextOfferDay', 'offerDay']) if (!Number.isFinite(o[k])) o[k] = null;
  return o;
}
export const aliveNations = state => Object.keys(state.nations).filter(id => !state.nations[id].eliminated);
const humanPlayer = state => {
  const me = state.playerNationId;
  return me && state.controllers?.[me] === 'human' && state.nations[me] && !state.nations[me].eliminated ? me : null;
};
/** Toutes les nations restantes (au moins deux) alliées deux à deux ? */
export function allAllied(state) {
  const alive = aliveNations(state);
  if (alive.length < 2) return false;
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) if (!pairTreaty(state, alive[i], alive[j], 'alliance')) return false;
  return true;
}
/** Nations nommées par un événement (tous les champs qui désignent une nation, tableaux compris). */
function nationsOf(state, e) {
  const out = new Set();
  const add = v => { if (typeof v === 'string' && state.nations[v]) out.add(v); else if (Array.isArray(v)) v.forEach(add); else if (v && typeof v === 'object' && typeof v.id === 'string') add(v.id); };
  for (const [k, v] of Object.entries(e || {})) if (NATION_KEYS.test(k)) add(v);
  return out;
}
/** Un combat entre deux nations vivantes, aujourd'hui (événements) ou en cours (batailles) ? */
export function combatBetweenAlive(state, events = []) {
  const alive = new Set(aliveNations(state));
  for (const b of state.battles || []) if (alive.has(b.defenderId) && (b.attackers || []).some(a => alive.has(a.nationId) && a.nationId !== b.defenderId)) return true;
  for (const e of events) {
    if (!COMBAT_EVENTS.has(e.type)) continue;
    if ([...nationsOf(state, e)].filter(id => alive.has(id)).length >= 2) return true;
  }
  return false;
}
/** Une offre de paix générale attend la réponse du joueur ? */
export const peaceOfferPending = state => isRealtime(state) && !state.gameOver && Number.isFinite(state.endOffer?.offerDay);
/** Jours de paix générale déjà comptés (0 si la condition ne tient pas). */
export const peaceDays = state => Number.isFinite(state.endOffer?.peaceSince) ? Math.max(0, state.day - state.endOffer.peaceSince) : 0; // jours déjà joués

// --- V17.20 : victoire en alliance ---------------------------------------------------------------------------
const ALLIANCE_KEYS = ['allianceSince', 'allianceOfferDay', 'allianceDeclined'];
/**
 * Alliés du joueur humain (triés) quand il ne reste en jeu que lui et eux (au moins un), sinon null. Ne regarde pas les
 * guerres : voir allianceVictoryCalm.
 */
export function allianceGroup(state) {
  const me = humanPlayer(state);
  if (!me) return null;
  const others = aliveNations(state).filter(id => id !== me).sort();
  return others.length && others.every(id => pairTreaty(state, me, id, 'alliance')) ? others : null;
}
/** Aucune guerre en cours entre deux nations encore en jeu ? */
export function noWarBetweenAlive(state) {
  const alive = aliveNations(state);
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) if (pairWar(state, alive[i], alive[j])) return false;
  return true;
}
const playerOf = state => state.playerNationId;
/** V19.1 : il ne reste que la nation du joueur et ses alliés (quel que soit son contrôleur) : mémoire du message gardée. */
const onlyPlayerAndAllies = state => {
  const me = state.playerNationId, others = aliveNations(state).filter(id => id !== me);
  return Boolean(me && state.nations[me] && !state.nations[me].eliminated && others.length && others.every(id => pairTreaty(state, me, id, 'alliance')));
};
const clearAlliance = (o, keys = ALLIANCE_KEYS) => { for (const k of keys) delete o[k]; };
/** Une victoire en alliance attend la réponse du joueur ? */
export const allianceVictoryPending = state => isRealtime(state) && !state.gameOver && Number.isFinite(state.endOffer?.allianceOfferDay);
/** Jours déjà comptés vers la victoire en alliance (0 si la situation ne tient pas). */
export const allianceDays = state => Number.isFinite(state.endOffer?.allianceSince) ? Math.max(0, state.day - state.endOffer.allianceSince) : 0; // jours déjà joués
/** Suivi quotidien : compteur de 15 jours, offre, mémoire du refus (même groupe d'alliés). */
function updateAlliance(state, events) {
  const group = allianceGroup(state), o = state.endOffer;
  if (!group) { if (o && typeof o === 'object') clearAlliance(o); return null; }
  const e = endOfferOf(state), key = group.join('+');
  // Le groupe a changé (un allié éliminé…) : la situation s'est reformée, la question pourra revenir après 15 jours calmes.
  if (e.allianceDeclined && e.allianceDeclined !== key) { delete e.allianceDeclined; delete e.allianceSince; }
  // V18.0.1 : une guerre (ou un combat) entre les survivants change la situation : le refus est oublié aussi (comme une
  // alliance rompue) — la question reviendra après 15 jours calmes (« revient si la situation change »).
  if (!noWarBetweenAlive(state) || combatBetweenAlive(state, events)) { clearAlliance(e, ['allianceSince', 'allianceOfferDay', 'allianceDeclined']); return group; }
  // V19.1 : pas de victoire en alliance tant qu'il reste des Barbares (rappel à chaque changement du nombre).
  if (barbariansLeft(state)) { clearAlliance(e, ['allianceSince', 'allianceOfferDay']); noteBarbariansLeft(state, playerOf(state), 'alliance', group); return group; }
  if (!Number.isFinite(e.allianceSince)) e.allianceSince = state.day;
  if (Number.isFinite(e.allianceOfferDay) || e.allianceDeclined === key) return group;
  if (state.day - e.allianceSince + 1 >= E().allianceDays) e.allianceOfferDay = state.day;
  return group;
}
/**
 * Réponse du joueur à la victoire en alliance. `accept` : fin 'alliance', le joueur est vainqueur (ses alliés dans
 * state.gameOver.allies). Refus : la partie continue, la question ne revient pas avec les mêmes alliés. { ok, ended }.
 */
export function answerAllianceVictory(state, accept) {
  if (!allianceVictoryPending(state)) return { ok: false, error: 'Aucune victoire en alliance en attente' };
  const o = endOfferOf(state), group = allianceGroup(state) || [];
  // V19.2 (relecture V19.1) : une offre gardée par une vieille sauvegarde alors qu'il reste des Barbares est caduque — refusée
  // et effacée (le compteur repartira quand les Barbares seront soumis).
  if (barbariansLeft(state)) { clearAlliance(o, ['allianceSince', 'allianceOfferDay']); return { ok: false, error: 'Il reste des Barbares : pas de victoire en alliance' }; }
  if (accept) {
    const go = endRealtimeGame(state, 'alliance', state.playerNationId);
    go.allies = group;
    clearAlliance(o);
    return { ok: true, ended: true };
  }
  delete o.allianceOfferDay;
  o.allianceDeclined = group.join('+');
  return { ok: true, ended: false };
}
/** Termine la partie (une seule fois) : classement à points du jour, vainqueur, événement « game-over ». */
export function endRealtimeGame(state, reason, winnerId = null) {
  if (state.gameOver) return state.gameOver;
  const ranking = refreshRanking(state).rows;
  const o = endOfferOf(state); o.offerDay = null;
  state.gameOver = { reason, turn: state.turn, day: state.day, winnerId: winnerId || ranking[0].nationId, ranking, scoring: 'points' };
  if (hasBarbarians(state) && ['capitals', 'last-nation', 'alliance'].includes(reason)) state.gameOver.barbariansSubdued = true; // V19.1
  state.events.push({ turn: state.turn, type: 'game-over', reason, winnerId: state.gameOver.winnerId, nationId: state.gameOver.winnerId, day: state.day });
  return state.gameOver;
}
/** Suivi de la paix générale (chaque jour) : compteur, offre au bout de 90 jours, relance tous les 180 jours. */
function updatePeace(state, events, allianceSituation = false) {
  const o = endOfferOf(state), day = state.day;
  if (!humanPlayer(state) || allianceSituation || !allAllied(state) || combatBetweenAlive(state, events)) {
    o.peaceSince = null; o.nextOfferDay = null; o.offerDay = null;
    return;
  }
  if (o.peaceSince === null) o.peaceSince = day;
  if (o.offerDay !== null) return; // déjà proposée : en attente de la réponse
  if (day - o.peaceSince + 1 < E().peaceDays) return;
  if (o.nextOfferDay !== null && day < o.nextOfferDay) return;
  o.offerDay = day;
}
/**
 * V19.1 : `nationId` remplit une condition de victoire par conquête (`why` : 'capitals', 'last-nation', 'alliance'), mais il
 * reste des Barbares. Événement « Il reste N terres barbares à soumettre pour gagner » (public : le Journal de tous), une fois
 * par changement de la nation ou du nombre (mémoire : state.barbarians.remaining).
 */
export function noteBarbariansLeft(state, nationId, why, allies = []) {
  if (!hasBarbarians(state) || !nationId) return;
  const ids = barbarianProvinces(state), r = state.barbarians.remaining;
  if (r && r.nationId === nationId && r.left === ids.length) return;
  state.barbarians.remaining = { nationId, left: ids.length, why, day: state.day };
  state.events.push({ turn: state.turn, type: 'barbarian-remaining', nationId, why, left: ids.length, provinceIds: ids, allies: [...allies], day: state.day, public: true });
}
/** V19.1 : provinces barbares qui empêchent encore `nationId` de gagner (vide si sa victoire n'attend pas les Barbares). */
export function barbariansBlockingVictory(state, nationId) {
  if (!hasBarbarians(state) || !nationId || state.gameOver) return [];
  const alive = aliveNations(state), ids = barbarianProvinces(state);
  const allianceOk = nationId === state.playerNationId && Boolean(allianceGroup(state));
  return ids.length && (capitalsVictor(state) === nationId || (alive.length === 1 && alive[0] === nationId) || allianceOk) ? ids : [];
}
/**
 * Fin de journée (advanceDay, étape 8) : jours de famine, jour d'élimination, fins 1 à 3, suivi de la paix générale,
 * photo du classement tous les 10 jours. `events` = événements du jour (combats). Renvoie state.gameOver ou null.
 */
export function dailyEnd(state, events = []) {
  if (!isRealtime(state)) return null;
  countFamineDay(state);
  for (const n of Object.values(state.nations)) if (n.eliminated && !Number.isFinite(n.eliminatedDay)) n.eliminatedDay = state.day;
  if (state.gameOver) return state.gameOver;
  const victor = capitalsVictor(state), alive = aliveNations(state), me = state.playerNationId;
  const playerOut = state.controllers?.[me] === 'human' && state.nations[me]?.eliminated;
  const left = barbariansLeft(state); // V19.1 : tant qu'il reste des Barbares, pas de victoire par conquête
  if (victor && !left) return endRealtimeGame(state, 'capitals', victor);
  if (playerOut) return endRealtimeGame(state, 'player-eliminated');
  if (alive.length === 1 && !left) return endRealtimeGame(state, 'last-nation', alive[0]);
  if (victor || alive.length === 1) noteBarbariansLeft(state, victor || alive[0], victor ? 'capitals' : 'last-nation');
  else if (hasBarbarians(state) && state.barbarians.remaining && !onlyPlayerAndAllies(state)) state.barbarians.remaining = null;
  if (state.day >= gameDaysOf(state)) return endRealtimeGame(state, 'turn-limit');
  // V17.20 : la victoire en alliance passe avant la paix générale (qui n'est plus proposée au joueur dans cette situation).
  const group = updateAlliance(state, events);
  updatePeace(state, events, Boolean(group));
  if (isRankingDay(state.day)) refreshRanking(state);
  return null;
}
/**
 * Réponse du joueur à l'offre de paix générale. `accept` : la partie se termine au classement actuel ('peace').
 * Refus : reproposée dans 180 jours si la paix dure. Renvoie { ok, ended, nextOfferDay }.
 */
export function answerPeaceOffer(state, accept) {
  if (!peaceOfferPending(state)) return { ok: false, error: 'Aucune offre de paix en attente' };
  const o = endOfferOf(state);
  if (accept) { endRealtimeGame(state, 'peace'); return { ok: true, ended: true }; }
  o.nextOfferDay = o.offerDay + E().reofferDays; // tous les 180 jours, comptés depuis l'offre
  o.offerDay = null;
  return { ok: true, ended: false, nextOfferDay: o.nextOfferDay };
}
