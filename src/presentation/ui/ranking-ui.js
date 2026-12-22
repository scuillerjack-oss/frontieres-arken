// Interface — V17.8 : écran 🏆 « Classement » (consultable à tout moment depuis la carte, le temps continue de tourner) et
// fenêtre de paix générale (proposée au joueur seul ; elle arrête le temps : c'est une décision de fin, cahier V17 §9.1).
// Textes : presentation/ranking-view.js (pur). Règles : domain/realtime/ranking.js et end.js.

import {
  allianceGroup, allianceVictoryPending, answerAllianceVictory, answerPeaceOffer, formatDate, nextRankingDay, peaceOfferPending, rankingSnapshot, realtimeRanking
} from '../../domain/game-engine.js';
import { gameDaysOf } from '../../domain/realtime/clock.js';
import { pairTreaty } from '../../domain/engine/shared.js';
import { map } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { allianceVictoryHtml, allianceVictoryTitle, conquestProgressText, peaceOfferHtml, peaceRankingHtml, rankingHtml } from '../ranking-view.js';
import { playSfx } from './audio.js';
import { $, toast } from './base.js';
import { save, state } from './session.js';
import { tip, tuto } from './tutorials.js';
import { showEndScreen } from './turn-flow.js';

let shownDay = null;
const me = () => state.playerNationId;
/** Détail des points : pour soi et ses alliés seulement (cahier §9.2). */
const detailFor = id => id === me() || pairTreaty(state, me(), id, 'alliance');

function drawRanking() {
  const snap = rankingSnapshot(state);
  shownDay = snap.day;
  // V22.0.1 : progression vers la conquête totale (toutes les provinces, île mystérieuse des îles exceptée), au-dessus du classement.
  const ids = Object.keys(state.provinces).filter(id => id !== 'p21'), held = ids.filter(id => state.provinces[id].ownerId === me()).length;
  const progress = state.nations[me()]?.eliminated ? '' : `<p class="rank-progress">${conquestProgressText({ held, total: ids.length, mute: ids.filter(id => state.provinces[id].ownerId == null).length })}</p>`;
  $('#rankBody').innerHTML = progress + rankingHtml(snap, { me: me(), nations: map.nations, detailFor, nextDay: nextRankingDay(snap.day), gameDays: gameDaysOf(state) });
}
/** 🏆 : classement à points (le temps continue de tourner pendant qu'on le lit). */
export function openRanking() {
  if (!state || state.mode !== 'realtime') return;
  drawRanking();
  $('#rankDialog').showModal();
  tuto('ranking'); // V17.9 : tutoriel
  tip('classement') || tip('fin'); // V18.3 : classement à la 1re ouverture, fin de partie à la suivante
}
/** Fenêtre de paix générale (s'ouvre d'elle-même quand l'offre arrive ; le temps s'arrête tant qu'elle est ouverte). */
export function offerPeaceIfDue() {
  const d = $('#peaceDialog');
  if (!d || d.open || !state || !peaceOfferPending(state)) return false;
  // Classement du jour même (pas la photo des 10 jours) : c'est celui qui désignera le vainqueur si le joueur accepte.
  const now = { day: state.day, rows: realtimeRanking(state) };
  $('#peaceBody').innerHTML = peaceOfferHtml(now, { me: me(), nations: map.nations });
  $('#peaceRanking').innerHTML = peaceRankingHtml(now, { me: me(), nations: map.nations });
  d.showModal();
  return true;
}
/**
 * V17.20 : fenêtre de victoire en alliance (s'ouvre d'elle-même ; le temps s'arrête tant qu'elle est ouverte ; pas de fermeture
 * par « retour » : c'est une décision). « 🏆 Terminer » → écran de fin ; « ⚔️ Continuer » → la partie reprend.
 */
export function offerAllianceIfDue() {
  const d = $('#allianceWinDialog');
  if (!d || d.open || !state || !allianceVictoryPending(state)) return false;
  const allies = allianceGroup(state) || [], name = id => map.nations.find(n => n.id === id)?.name || id;
  $('#allianceWinTitle').textContent = allianceVictoryTitle(allies);
  $('#allianceWinBody').innerHTML = allianceVictoryHtml(allies, { name });
  d.showModal();
  return true;
}
function answerAlliance(accept) {
  const r = answerAllianceVictory(state, accept);
  $('#allianceWinDialog').close();
  if (!r.ok) { save(); toast(r.error); return; } // V19.2 : l'offre caduque (Barbares restants) vient d'être effacée : on l'enregistre
  save();
  if (r.ended) { playSfx('victory'); showEndScreen(); return; }
  toast('La partie continue : à vous la victoire totale !');
}
function answer(accept) {
  const r = answerPeaceOffer(state, accept);
  $('#peaceDialog').close();
  if (!r.ok) { save(); toast(r.error); return; } // V19.2 : l'offre caduque (Barbares restants) vient d'être effacée : on l'enregistre
  save();
  if (r.ended) { showEndScreen(); return; }
  toast(`La partie continue. La question reviendra le ${formatDate(r.nextOfferDay)} si la paix dure.`);
}
/** Battement de l'interface temps réel : l'écran 🏆 ouvert suit la photo des 10 jours ; offre de paix due. */
export function syncRanking() {
  if (!state || state.mode !== 'realtime') return;
  if ($('#rankDialog')?.open && rankingSnapshot(state).day !== shownDay) drawRanking();
  if (!state.gameOver && !offerAllianceIfDue()) offerPeaceIfDue();
}
export function installRanking() {
  $('#rankBtn')?.addEventListener('click', openRanking);
  $('#peaceEnd')?.addEventListener('click', () => answer(true));
  $('#peaceContinue')?.addEventListener('click', () => answer(false));
  // Pas de fermeture par « retour » : c'est une décision (Terminer ou Continuer).
  $('#peaceDialog')?.addEventListener('cancel', event => event.preventDefault());
  // V17.20 : victoire en alliance.
  $('#allianceWinEnd')?.addEventListener('click', () => answerAlliance(true));
  $('#allianceWinContinue')?.addEventListener('click', () => answerAlliance(false));
  $('#allianceWinDialog')?.addEventListener('cancel', event => event.preventDefault());
}
