// Interface — V17.3 : partie en TEMPS RÉEL, interface définitive façon AM 3 (cahier V17 §1, §6, §8, §11, §12 « V17.3 »).
// - En bas à droite : la date (« 12 mars 2027 ») et ▶ Play / ⏸ Pause / ⏩ ×2 (cadenas sans Premium → écran Premium,
//   V17.7 : ui/premium-ui.js). Toucher la date : les troupes en route, avec « Rappeler ».
// - V17.7 : pubs (ui/ad-ui.js) : icône 🎁 et pub imposée aux moments calmes (⏸, menu hors jeu, retour dans le jeu).
// - En haut au centre : le message d'événement (dernier fait connu ; le toucher ouvre le Journal).
// - Dessous : les alertes en bandeaux (attaque en approche, conquête, proposition, ballon, famine à venir). Elles
//   n'arrêtent JAMAIS le temps (décision de Jack, §1.1) : la fenêtre de décision s'ouvre en touchant le bandeau, ou plus tard
//   depuis le Journal (« À décider »).
// - Sur la carte : troupes, navires et ballons qui avancent chaque jour (ui/map-units-layer.js), touchables.
// - Plus de « Fin du tour », plus d'animation de fin de tour, plus de bandeau « tour en direct » en temps réel.
// Le temps ne s'arrête que hors du jeu : Réglages, Aide, Atouts, Palmarès, écran Premium, fin de partie, pub, appli en
// arrière-plan. Une partie reprise repart toujours en pause (§1.4). Sauvegarde : tous les 10 jours de jeu, à chaque pause,
// à chaque ordre et à la mise en arrière-plan (§11), au plus une fois par seconde (realtime-clock.js, pur).

import { LAND_UNIT_TYPES, RULES } from '../../domain/constants.js';
import { barbarianEventText } from '../../domain/barbarian-texts.js';
import {
  advanceDay, allianceVictoryPending, currentGoal, executePendingOrders, formatDate, incomeFor, peaceOfferPending, planRedirect, movingArmy, proposalsToAnswer, queueRedirectOrder, recallConvoy, recallMarch,
  redirectDestinations, seaContactPending, exactTravelDays, hasDueOrders
} from '../../domain/game-engine.js';
import { map } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { seaFatePopups } from '../alliances-view.js';
import {
  createDayClock, createSaveGate, daysPerSecond, dueDays, isClockRunning, setClockPaused, setClockSpeed, syncClockHolds, wantSave
} from '../realtime-clock.js';
import {
  arrivalText, compositionText, dateText, durationText, eventBanners, famineReminder, incomingBanners, monthlyIncomeText, proposalBanners, seaBanners,
  noteActionLabel, redirectSummary, refreshAllowed, tickerText, tokenSheet, visibleBanners, graceRows
} from '../realtime-view.js';
import { $, nation, province, toast } from './base.js';
import { openBalloon } from './balloon-ui.js';
import { showCapitalPopups, showProposalPopups, showSeaPopup } from './event-popups.js';
import { drawFoodHud, explainFood } from './food-ui.js';
import { currentTokens, setUnitOpener } from './map-units-layer.js';
import { battleNews, bombardRows, openBattle, setBattleRefresh, wireBombardRows } from './realtime-battles-ui.js';
import { focusProvince, render } from './map-view.js';
import { actionModal, cancelMove, confirmationModal, refreshActionDialog, selectProvince, setLiveUpdate, showProvinceSheet } from './province-sheet.js';
import { groupSel, profile, redirecting as redirectingNow, save, selected, setGroupHooks, setGroupSel, setMoveSource, setRedirectPick, setRedirecting, setSelected, state } from './session.js';
import { availableForces, planGroup, queueGroup, reachableProvinces, legalDestinations, stationedAt } from '../../domain/game-engine.js';
import { hasPassage, stationGraces } from '../../domain/passage.js';
import { openDiplomacy } from './diplomacy-screen.js';
import { MYSTERY_ISLAND_ID } from '../../domain/mystery-island.js';
import { calmMoment, isNewGame, syncAds } from './ad-ui.js';
import { openPremium, setPremiumFastHandler } from './premium-ui.js';
import { renderJournal, showEndScreen } from './turn-flow.js';
import { openTalk } from './talk-screen.js';
import { syncRanking } from './ranking-ui.js';
import { TUTO_SPEED, isTutorial, tutorialAllowsPlay } from '../tutorial.js';
import { tip, tuto, tutoStep } from './tutorials.js';
import { GROUP_SHARES, groupBannerText, groupSummary, halfPossible, shareLabel, shareUnits, skipReasonText, unitTotal } from '../group-view.js';
import { trackMissions } from './boosts-ui.js';
import { offerSeaContactIfDue } from './sea-contact-ui.js';

const SPEED_KEY = 'frontieres-arken-vitesse'; // réglage du téléphone (§11) : jamais dans la partie
// V17.8 : la fenêtre de paix générale (décision de fin) et le choix d'une nouvelle partie arrêtent aussi le temps.
// V17.20 : la victoire en alliance (« Terminer » ou « Continuer ») aussi.
const END_HOLDS = ['#peaceDialog', '#allianceWinDialog', '#nationDialog', '#replaceSaveDialog'];
// V17.16 : la question « troupes détectées » (rencontre en mer avec une nation neutre) arrête aussi le temps.
const SEA_HOLDS = ['#seaContactDialog'];
const OUT_OF_GAME = ['#settingsDialog', '#helpDialog', '#boostDialog', '#palmaresDialog', '#premiumDialog', '#endDialog'].concat(END_HOLDS).concat(SEA_HOLDS);
// V17.7 : menus hors jeu dont l'ouverture est un « moment calme » pour la pub imposée (jamais l'écran Premium ni la fin).
// V17.9 : l'écran Atouts n'en fait plus partie (boutique : jamais de pub imposée par-dessus, ad-ui.js ACTION_DIALOGS).
const CALM_MENUS = ['#settingsDialog', '#helpDialog', '#palmaresDialog'];
let menuWasOpen = false;
let tickerOpen = 'journal'; // V17.10.2 : ce que le toucher du bandeau du haut ouvre (« talk » = fil des messages, sinon le Journal)
let famineDay = null; // jour du dernier bandeau de famine (début ou rappel), pour au plus un rappel tous les 30 jours
let seaResume = false; // V17.16 : le temps tournait quand la question « troupes détectées » est arrivée → il repart après la réponse
let lastBeat = 0; // V17.8 : temps réellement joué (horloge qui tourne), state.rt.playMs, pour l'écran de fin
let clock = null, clockGame = null, timer = 0, gate = null, alerts = [], seen = new Set(), lastDock = '', lastTicker = '', lastAlerts = '';
const now = () => (globalThis.performance?.now?.() ?? Date.now());
const names = { nation: id => nation(id).short, province: id => province(id).name };
export const realtimeOn = () => Boolean(state) && state.mode === 'realtime';
const onScreen = () => realtimeOn() && !$('#gameScreen').hidden;
export const isPremium = () => profile?.premium === true; // V17.7 : achat Premium ou Pack débutant (profile.js)
const savedSpeed = () => { try { return isPremium() && localStorage.getItem(SPEED_KEY) === '2' ? 2 : 1; } catch { return 1; } };

// --- Sauvegarde espacée ------------------------------------------------------------------------------------------
function saveFor(reason) {
  if (!realtimeOn() || !gate) return;
  if (wantSave(gate, reason, state.day, now())) save();
}
/** V19.3 : une réponse Oui / Non donnée dans Échanges se sauvegarde comme un ordre (même règle que le bandeau). */
export const saveAfterOrder = () => saveFor('order');

// --- Icônes touchées et troupes en route ------------------------------------------------------------------------
function recall(kind, id) {
  const r = kind === 'convoy' ? recallConvoy(state, { nationId: state.playerNationId, convoyId: id }, map) : recallMarch(state, { nationId: state.playerNationId, marchId: id });
  toast(r.ok ? `${kind === 'convoy' ? 'Convoi rappelé' : 'Armée rappelée'} : retour le ${formatDate(r.arriveDay)}` : r.error);
  if (r.ok) { saveFor('order'); tuto('recall'); } // V17.9 : tutoriel
  refresh();
  return r;
}
/** Fiche d'une icône de la carte : qui, d'où vers où, arrivée prévue, composition (selon la vision), « Rappeler ». */
/**
 * V17.18 (Jack, 01/12/2026, 8 h 02) : jours restants avant la destination d'une armée en route (destination finale d'un
 * itinéraire comprise, pour les siennes) : { toId, days }. null si elle n'est plus en route.
 */
function etaOf(kind, id) {
  const tok = currentTokens().find(t => t.kind === kind && t.id === id);
  if (!tok) return null;
  const a = tok.own ? movingArmy(state, state.playerNationId, kind, id) : null;
  let days = Math.max(0, Math.round(tok.arriveDay - state.day)), toId = tok.toId;
  if (a && !a.returning && a.finalId && a.finalId !== a.toId) {
    const rest = exactTravelDays(map, state, state.playerNationId, a.toId, a.finalId, a.units, a.warships || 0);
    if (rest) { days += rest.days; toId = a.finalId; }
  }
  return { toId, days };
}
const etaLine = eta => eta ? `⏱ ${province(eta.toId).name} : ${arrivalText(eta.days, state.day).replace('Arrivée', 'arrivée')}` : '✅ Arrivées à destination';
let unitShown = null; // fiche d'armée ouverte (mise à jour chaque jour)
/** Chaque jour (refresh) : la fiche ouverte d'une armée et le bandeau « Rediriger » affichent les jours restants à jour. */
function liveEtas() {
  const box = $('#rtUnitEta');
  if (box && unitShown && $('#actionDialog').open) {
    box.textContent = etaLine(etaOf(unitShown.kind, unitShown.id));
    // V19.1.1 : composition du jour (un combat en chemin a pu coûter des troupes), plus celle du départ.
    const comp = $('#rtUnitComp'), tok = currentTokens().find(t => t.kind === unitShown.kind && t.id === unitShown.id);
    if (comp && tok) comp.textContent = `${tok.known ? '👁' : '❔'} ${tokenSheet(tok, state.day, names).composition}`;
  }
  else unitShown = null;
  if (redirectingNow && !$('#moveBanner').hidden) {
    const eta = etaOf(redirectingNow.kind, redirectingNow.id);
    if (!eta) { cancelMove(); toast('Ces troupes sont arrivées : plus rien à rediriger'); return; }
    $('#movePrompt').textContent = `🧭 Rediriger (${etaLine(eta)}) : touchez la nouvelle destination verte`;
  }
}
export function openUnit(token) {
  if (groupSel && groupSel.phase === 'pick') { if (token.own) toggleArmy({ type: token.kind, id: token.id }); else toast('Seules vos troupes peuvent rejoindre le groupe'); return; } // V17.18
  if (groupSel && groupSel.phase === 'dest') { openGroupDialog(token.toId); return; } // V18.4 : en choisissant la destination, toucher des troupes = leur province d'arrivée
  const s = tokenSheet(token, state.day, names);
  tuto('unit-open'); // V17.9 : tutoriel
  if (token.own) tip('armee-en-route'); // V18.3 : rappel, rediriger, itinéraire (anciennes étapes du tutoriel)
  unitShown = { kind: token.kind, id: token.id };
  actionModal(s.title, s.kicker.toUpperCase(), `<div class="order-detail unit-sheet"><b>${s.route}</b><span id="rtUnitEta" class="move-eta">${etaLine(etaOf(token.kind, token.id))}</span><span>📅 ${s.arrival}</span><span id="rtUnitComp">${token.known ? '👁' : '❔'} ${s.composition}</span></div>\
<div class="confirm-actions rt-unit-actions"><button class="cancel" id="rtUnitSee">Voir l’arrivée</button>${token.redirectable ? '<button class="primary" id="rtRedirect">🧭 Rediriger</button>' : ''}${token.recallable ? '<button class="primary" id="rtRecall">Rappeler</button>' : ''}${token.own ? '<button class="cancel" id="rtGroup">＋ Grouper</button>' : ''}</div>\
${token.redirectable ? `<p class="help-intro">${token.recallable ? 'Rappelées, les troupes font demi-tour sur place : le retour dure le temps déjà parcouru. ' : ''}Redirigées, elles partent vers une autre destination depuis l’endroit où elles sont${token.kind === 'convoy' ? ' (en mer : changement de cap)' : ''}.</p>` : ''}`);
  $('#rtUnitSee').onclick = () => { $('#actionDialog').close(); focusProvince(token.toId); };
  const b = $('#rtRecall');
  if (b) b.onclick = () => { $('#actionDialog').close(); recall(token.kind, token.id); };
  const r = $('#rtRedirect');
  if (r) r.onclick = () => { $('#actionDialog').close(); startRedirect(token); };
  const g = $('#rtGroup');
  if (g) g.onclick = () => { $('#actionDialog').close(); startGroup({ type: token.kind, id: token.id }); };
}
// --- V17.18 : SÉLECTION MULTIPLE — V18.4 : refaite (bêta de Jack du 12/12/2026, voir src/presentation/group-view.js) ------
// « ＋ Grouper » → toucher ses provinces : pour chacune, « Tout » ou « 50 % » (ou « Retirer ») ; une armée en route touchée
// rejoint le groupe en entier → « Destination › » → toucher N'IMPORTE QUELLE province → « Envoyer le groupe d'armées ici ? »
// Oui / Non. Par défaut, toutes arrivent le même jour (⚑). Une armée qui ne peut pas y aller est mise de côté (affichée),
// les autres partent. « Annuler » à tout moment (bandeau).
const sameMember = (a, b) => a.type === b.type && (a.type === 'province' ? a.fromId === b.fromId : a.id === b.id);
const memberLabel = m => {
  if (m.type === 'province') return `🏰 ${province(m.fromId).name}${m.share && m.share < 100 ? ` · ${shareLabel(m.share)}` : ''}`;
  const a = movingArmy(state, state.playerNationId, m.type, m.id);
  return a ? `${m.type === 'convoy' ? '⛵ Convoi' : '⚔ Armée'} → ${province(a.finalId || a.toId).name}` : '(arrivée)';
};
const availableAt = id => availableForces(state, id, state.playerNationId);
const provinceTroops = id => unitTotal(availableAt(id));
/** Troupes qu'un membre envoie (province : selon sa part ; armée en route : toute l'armée). */
const memberTroops = m => {
  if (m.type === 'province') return unitTotal(shareUnits(availableAt(m.fromId), m.share || 100));
  const a = movingArmy(state, state.playerNationId, m.type, m.id);
  return a ? unitTotal(a.units || a) : 0;
};
/** Membres tels que le moteur les attend (unités d'une province calculées selon la part, au moment de l'envoi). */
const engineMembers = () => groupSel.members.map(m => m.type === 'province' ? { type: 'province', fromId: m.fromId, units: shareUnits(availableAt(m.fromId), m.share || 100) } : { type: m.type, id: m.id });
function groupBanner() {
  const summary = groupSummary(groupSel.members, memberTroops), next = groupNextButton();
  $('#moveBanner').hidden = false; $('#moveBanner').classList.add('grouping'); // V18.4 : une ligne, boutons à droite
  $('#movePrompt').textContent = groupBannerText(groupSel.phase, summary);
  $('#moveBanner').dataset.groupPhase = groupSel.phase; // V20 : le tutoriel montre la bonne étape du groupe
  if (groupSel.phase === 'pick') { next.textContent = 'Destination ›'; next.hidden = false; next.disabled = !summary.count || !summary.troops; }
  else { next.textContent = '‹ Troupes'; next.hidden = false; next.disabled = false; }
}
function groupNextButton() {
  let b = $('#groupNext');
  if (!b) { b = document.createElement('button'); b.id = 'groupNext'; b.type = 'button'; $('#moveBanner').insertBefore(b, $('#cancelMove')); }
  b.onclick = () => {
    if (!groupSel) return;
    if (groupSel.phase === 'pick') { if (!groupSel.members.length) return toast('Touchez d’abord une de vos provinces qui a des troupes'); groupSel.phase = 'dest'; toast('⚑ Touchez maintenant la province où envoyer le groupe'); }
    else groupSel.phase = 'pick';
    groupBanner(); render();
  };
  return b;
}
/** Début du groupe : depuis une province (sa part est demandée tout de suite) ou depuis une armée en route. */
export function startGroup(member) {
  setMoveSource(null); setRedirecting(null); setSelected(null);
  setGroupSel({ phase: 'pick', members: [] });
  $('#provinceSheet').hidden = true;
  if (member?.type === 'province') askShare(member.fromId);
  else if (member) { groupSel.members.push({ type: member.type, id: member.id }); toast(`Ajoutée au groupe : ${memberLabel(member)}`); }
  groupBanner(); render();
}
/** Part d'une province : « Tout », « 50 % », et « Retirer » si elle est déjà dans le groupe. */
function askShare(id) {
  const avail = availableAt(id), total = unitTotal(avail), i = groupSel.members.findIndex(m => m.type === 'province' && m.fromId === id);
  const current = i >= 0 ? groupSel.members[i].share || 100 : null;
  actionModal(`⚑ Troupes de ${province(id).name}`, 'GROUPER', `<p class="help-intro">Combien de troupes de ${province(id).name} rejoignent le groupe ? (${total} disponibles)</p>\
<div class="force-presets group-share">${GROUP_SHARES.map(sh => `<button data-gshare="${sh}" class="${current === sh ? 'chosen' : ''}" ${sh < 100 && !halfPossible(avail) ? 'disabled' : ''}>${shareLabel(sh)} · ${unitTotal(shareUnits(avail, sh))}</button>`).join('')}</div>\
<div class="confirm-actions">${i >= 0 ? '<button class="cancel" id="gshareRemove">Retirer du groupe</button>' : '<button class="cancel" id="gshareCancel">Annuler</button>'}</div>`);
  document.querySelectorAll('[data-gshare]').forEach(b => b.onclick = () => {
    const share = Number(b.dataset.gshare), j = groupSel?.members.findIndex(m => m.type === 'province' && m.fromId === id) ?? -1;
    if (!groupSel) return;
    if (j >= 0) groupSel.members[j].share = share; else groupSel.members.push({ type: 'province', fromId: id, share });
    $('#actionDialog').close(); groupBanner(); render();
  });
  const rm = $('#gshareRemove');
  if (rm) rm.onclick = () => { groupSel.members = groupSel.members.filter(m => !(m.type === 'province' && m.fromId === id)); $('#actionDialog').close(); toast(`Retirée du groupe : ${province(id).name}`); groupBanner(); render(); };
  const c = $('#gshareCancel');
  if (c) c.onclick = () => $('#actionDialog').close();
  // V19.1.1 : le nombre de troupes disponibles suit le moteur chaque jour (pertes, départs, arrivées).
  setLiveUpdate(() => { if (groupSel && unitTotal(availableAt(id)) !== total) askShare(id); });
}
function toggleArmy(m) {
  const i = groupSel.members.findIndex(x => sameMember(x, m));
  if (i >= 0) { groupSel.members.splice(i, 1); toast(`Retirée du groupe : ${memberLabel(m)}`); }
  else { groupSel.members.push({ type: m.type, id: m.id }); toast(`Ajoutée au groupe : ${memberLabel(m)}`); }
  groupBanner(); render();
}
/** Provinces que l'on peut choisir comme destination : atteignables par AU MOINS une armée du groupe (avant : par toutes). */
function groupDestinations() {
  const all = new Set();
  for (const m of groupSel.members) {
    if (m.type === 'province') for (const id of [...legalDestinations(map, state, m.fromId).map(x => x.id), ...reachableProvinces(map, state, state.playerNationId, m.fromId)]) all.add(id);
    else { const a = movingArmy(state, state.playerNationId, m.type, m.id); if (a) { for (const id of redirectDestinations(state, map, state.playerNationId, m.type, m.id).keys()) all.add(id); all.add(currentGoal(a)); } }
  }
  return all;
}
/** Provinces qu'on peut ajouter au groupe (à soi ou troupes stationnées chez un allié, avec des troupes). */
const groupCandidates = () => new Set(Object.keys(state.provinces).filter(id => (state.provinces[id].ownerId === state.playerNationId || stationedAt(state, id, state.playerNationId)) && provinceTroops(id) > 0));
setGroupHooks({
  start: startGroup,
  highlight: () => groupSel.phase === 'pick' ? groupCandidates() : groupDestinations(),
  member: id => Boolean(groupSel?.phase === 'pick' && groupSel.members.some(m => m.type === 'province' && m.fromId === id)),
  pickProvince: id => {
    if (groupSel.phase === 'pick') {
      if (!groupCandidates().has(id)) { toast('Touchez une de vos provinces qui a des troupes (ou une de vos armées en route)'); return; }
      askShare(id); return;
    }
    openGroupDialog(id);
  }
});
/** « Envoyer le groupe d'armées ici ? » Oui / Non (+ « toutes en même temps » coché par défaut). */
function openGroupDialog(toId) {
  const me = state.playerNationId, owner = state.provinces[toId].ownerId, friendly = !owner ? false : owner === me || hasPassage(state, me, owner);
  let mode = 'rally';
  const draw = () => {
    const plan = planGroup(state, map, { nationId: me, toId, members: engineMembers(), mode, partial: true });
    if (!plan.ok) { if ($('#actionDialog').open) $('#actionDialog').close(); toast(plan.error); return; }
    const sent = plan.legs.reduce((n, l) => n + (l.member.type === 'province' ? unitTotal(l.member.units) : memberTroops(l.member)), 0);
    const rows = plan.legs.map(l => {
      const m = groupSel.members.find(x => sameMember(x, l.member)) || l.member;
      const when = `${l.departDay > state.day ? `départ le ${dateText(l.departDay)} · ` : ''}arrivée le ${dateText(l.arriveDay)}`;
      const early = mode === 'rally' && !friendly && l.arriveDay < plan.arriveDay ? ' <b class="sea-warn">⚠ déjà en route : arrivera avant</b>' : '';
      return `<div class="unit-row group-row"><span>${memberLabel(m)}<small>${l.member.type === 'province' ? unitTotal(l.member.units) : memberTroops(l.member)} troupes · ${when}${early}</small></span></div>`;
    }).join('') + (plan.skipped || []).map(x => `<div class="unit-row group-row skipped"><span>${memberLabel(groupSel.members.find(y => sameMember(y, x.member)) || x.member)}<small>${skipReasonText(x.reason)} : reste où elle est</small></span></div>`).join('');
    const when = mode === 'rally' ? `⏱ Toutes ensemble : ${arrivalText(plan.days, state.day)}` : `⏱ Arrivées de ${durationText(Math.min(...plan.legs.map(l => l.days)))} à ${durationText(plan.days)}`;
    actionModal(`Envoyer le groupe d’armées à ${province(toId).name} ?`, `GROUPE · ${plan.legs.length} ARMÉE${plan.legs.length > 1 ? 'S' : ''} · ${sent} TROUPES`,
      `<p id="groupEta" class="move-eta">${when}</p>${friendly ? '' : '<p class="help-intro group-war">⚔ Entrer chez une nation, c’est lui déclarer la guerre.</p>'}\
<div class="confirm-actions"><button class="cancel" id="groupNo">Non</button><button class="primary" id="confirmGroup">Oui, envoyer</button></div>\
<label class="group-rally"><input type="checkbox" id="groupRally" ${mode === 'rally' ? 'checked' : ''}> Toutes arrivent le même jour (les plus proches partent plus tard)</label>${rows}`);
    // V18.4 : la question et « Oui / Non » d'abord (visibles sans faire défiler, téléphone couché), le détail ensuite.
    $('#groupRally').onchange = e => { mode = e.target.checked ? 'rally' : 'direct'; draw(); if ($('#actionDialog').open) setLiveUpdate(live); };
    $('#groupNo').onclick = () => $('#actionDialog').close();
    $('#confirmGroup').onclick = () => {
      const r = queueGroup(state, map, { nationId: me, toId, members: engineMembers(), mode, partial: true });
      if (!r.ok) { toast(r.error); return; }
      executePendingOrders(state, map);
      $('#actionDialog').close(); cancelMove(); tuto(`group:${toId}`); // V20 : tutoriel (chapitre « Bouger »)
      toast(mode === 'rally' ? `⚑ ${r.legs.length} armée${r.legs.length > 1 ? 's' : ''} : toutes à ${province(toId).name} le ${formatDate(r.arriveDay)}` : `⚔ ${r.legs.length} armée${r.legs.length > 1 ? 's' : ''} en route vers ${province(toId).name}`);
      saveFor('order'); refresh();
    };
  };
  draw();
  // V19.1.1 : effectifs du groupe à jour chaque jour (une province qui perd des troupes, une armée qui arrive).
  let shown = JSON.stringify(engineMembers().map(m => m.units ? unitTotal(m.units) : memberTroops(m)));
  const live = () => { if (!groupSel) return; const now = JSON.stringify(engineMembers().map(m => m.units ? unitTotal(m.units) : memberTroops(m))); if (now !== shown) { shown = now; draw(); if ($('#actionDialog').open) setLiveUpdate(live); } };
  setLiveUpdate(live);
}
// --- V17.18 : rediriger une armée en route ---------------------------------------------------------------------------
/** Relation du joueur avec le propriétaire d'une province (texte de confirmation). */
function relationTo(toId) {
  const me = state.playerNationId, owner = state.provinces[toId]?.ownerId, ds = state.diplomacy;
  if (toId === MYSTERY_ISLAND_ID && !owner) return 'island';
  if (owner === me) return 'own';
  if (hasPassage(state, me, owner)) return 'alliance';
  if ((ds.wars || []).some(w => w.active !== false && w.participants?.includes(me) && w.participants?.includes(owner))) return 'war';
  if ((ds.treaties || []).some(t => t.active !== false && t.type === 'ceasefire' && t.parties?.includes(me) && t.parties?.includes(owner))) return 'truce';
  return 'neutral';
}
/** « Rediriger » : la carte montre les destinations vertes (depuis l'endroit où est l'armée) ; toucher une province confirme. */
export function startRedirect(token) {
  const dests = redirectDestinations(state, map, state.playerNationId, token.kind, token.id);
  if (!dests.size) { toast('Aucune autre destination possible depuis l’endroit où sont ces troupes'); return; }
  setMoveSource(null); setSelected(null); setRedirecting({ kind: token.kind, id: token.id });
  $('#provinceSheet').hidden = true; $('#moveBanner').hidden = false;
  $('#movePrompt').textContent = `🧭 Rediriger (${etaLine(etaOf(token.kind, token.id))}) : touchez la nouvelle destination verte`;
  tuto('redirect-open');
  render();
}
setRedirectPick(id => {
  const army = state && redirectingNow;
  if (!army) return;
  const a = movingArmy(state, state.playerNationId, army.kind, army.id);
  if (!a) { cancelMove(); toast('Ces troupes sont déjà arrivées'); return; }
  const plan = planRedirect(state, map, state.playerNationId, army.kind, a, id);
  if (!plan) { toast('Pas de trajet jusque-là depuis l’endroit où sont ces troupes : une armée ne traverse que vos provinces et celles de vos alliés'); return; }
  const token = { kind: army.kind, id: army.id, toId: a.toId };
  const s = redirectSummary({ token, toId: id, plan, rel: relationTo(id), day: state.day, names });
  confirmationModal(s.title, `<div class="order-detail redirect-detail"><b>${compositionText(a)}</b><span>Aujourd’hui : ${etaLine(etaOf(army.kind, army.id))}</span><span>${s.first}</span><span>🎯 ${province(id).name} : ${s.what}</span><span>📅 ${s.arrival}</span>${s.warn ? `<span class="sea-warn">${s.warn}</span>` : ''}</div>`, () => {
    const r = queueRedirectOrder(state, map, { nationId: state.playerNationId, armyKind: army.kind, armyId: army.id, toId: id });
    if (!r.ok) { toast(r.error); return; }
    executePendingOrders(state, map); // l'ordre s'applique tout de suite (comme un départ), même en pause
    $('#actionDialog').close(); cancelMove();
    toast(`🧭 Nouvelle destination : ${province(id).name} · arrivée vers le ${formatDate(state.day + r.days)}`);
    saveFor('order'); tuto('redirect'); refresh();
  });
});
setUnitOpener(openUnit);
setBattleRefresh(() => { saveFor('order'); refresh(); }); // après une retraite
/** Liste des troupes en route du joueur (marches et convois), avec « Rappeler » : en touchant la date. */
function openTroops() {
  const mine = currentTokens().filter(t => t.own);
  actionModal('Troupes en route', dateText(state.day).toUpperCase(), mine.map(t => `<div class="unit-row troop-row"><span>${t.kind === 'convoy' ? '⛵' : '⚔'} ${province(t.fromId).name} → \
${province(t.toId).name}<small>${t.composition || compositionText(t)} · ${etaLine(etaOf(t.kind, t.id))}</small></span>${t.redirectable ? `<button data-redirect="${t.kind}:${t.id}">🧭 Rediriger</button>` : ''}${t.recallable ? `<button data-recall="${t.kind}:${t.id}">Rappeler</button>` : '<b>retour</b>'}</div>`).join('')
    + bombardRows() || '<p>Aucune troupe en route. Touchez une de vos provinces puis « Déplacer / Attaquer » : l’ordre part tout de suite et l’armée apparaît sur la carte.</p>');
  wireBombardRows(openTroops); // V17.2 : bombardements permanents (« Arrêter »)
  document.querySelectorAll('[data-recall]').forEach(b => b.onclick = () => { const [kind, id] = b.dataset.recall.split(':'); recall(kind, id); openTroops(); });
  document.querySelectorAll('[data-redirect]').forEach(b => b.onclick = () => { const [kind, id] = b.dataset.redirect.split(':'), token = mine.find(x => x.kind === kind && x.id === id); $('#actionDialog').close(); if (token) startRedirect(token); });
}

// --- Bandeaux d'alerte -------------------------------------------------------------------------------------------
function pushBanners(list) {
  const t = now();
  for (const b of list) {
    if (seen.has(b.key)) continue;
    seen.add(b.key);
    // Une seule alerte par bataille à l'écran : l'assaut suivant remplace le précédent.
    if (b.action?.battleId) for (const a of alerts) if (a.action?.battleId === b.action.battleId) a.dismissed = true;
    alerts.push({ ...b, at: t, day: state.day });
  }
  if (alerts.length > 40) alerts = alerts.slice(-40);
}
function collectBanners(events) {
  const me = state.playerNationId;
  const fresh = [...eventBanners(events, me, names), ...seaBanners(seaFatePopups(events, me, names), state.day),
    ...incomingBanners(state, currentTokens(), me, names, seen), ...proposalBanners(proposalsToAnswer(state, me), names, seen)];
  const start = (events || []).filter(e => e.type === 'famine-start' && e.nationId === me).at(-1);
  if (start) famineDay = Number(start.day) || state.day;
  if ((events || []).some(e => e.type === 'famine-end' && e.nationId === me)) famineDay = null;
  if (famineDay === null && (events || []).some(e => e.type === 'famine-desertion' && e.nationId === me)) famineDay = state.day; // famine déjà en cours (partie reprise)
  const reminder = famineReminder(events, me, famineDay);
  if (reminder) { famineDay = reminder.day; fresh.push(reminder); }
  pushBanners(fresh);
  if (fresh.some(b => b.kind === 'famine')) tip('famine'); // V18.3 : bulle contextuelle (ancienne étape du tutoriel)
}
/** Fenêtre de décision d'un bandeau (le temps continue de tourner). */
function openAlert(a) {
  a.dismissed = true; lastAlerts = null; drawAlerts();
  const act = a.action || {};
  if (act.type === 'province') { focusProvince(act.provinceId); selectProvince(act.provinceId); }
  else if (act.type === 'capital') showCapitalPopups([act.event]);
  else if (act.type === 'sea') showSeaPopup(act.popup); // seulement SA fenêtre
  else if (act.type === 'balloon') openBalloon(act.balloonId);
  else if (act.type === 'proposal') { const list = proposalsToAnswer(state, state.playerNationId).filter(p => p.from === act.from); if (list.length) showProposalPopups(list).then(() => saveFor('order')); else toast('Cette proposition n’est plus valable'); }
  else if (act.type === 'food') explainFood();
  else if (act.type === 'battle') { focusProvince(act.provinceId); if ((state.battles || []).some(b => b.id === act.battleId)) openBattle(act.battleId); else toast('La bataille est terminée'); }
  else if (act.type === 'unit') { const t = currentTokens().find(x => x.kind === act.kind && x.id === act.id); if (t) { focusProvince(t.toId); openUnit(t); } else toast('Ces troupes sont arrivées'); }
  else renderJournal(false);
}
/**
 * V18.2 (bêta de Jack du 11/12/2026) : une notification compacte touchée ouvre son MESSAGE COMPLET (petite fenêtre, le temps
 * continue), avec le bouton de sa décision (« Voir la bataille », « Répondre »…) ou le Journal. Le message reste aussi dans
 * le Journal (« Alertes »).
 */
function openNote(a) {
  const d = $('#noteDialog');
  if (!d) { openAlert(a); return; }
  a.dismissed = true; lastAlerts = null; drawAlerts();
  const label = noteActionLabel(a.action);
  $('#noteKicker').textContent = `${a.icon || ''} ALERTE · ${formatDate(a.day ?? state.day).toUpperCase()}`;
  $('#noteText').textContent = a.text;
  const go = $('#noteGo');
  go.textContent = label || 'Journal';
  go.onclick = () => { d.close(); if (label) openAlert(a); else renderJournal(false); };
  $('#noteClose').onclick = () => d.close();
  d.oncancel = e => { e.preventDefault(); d.close(); }; // V19.1 : geste retour Android, même effet que ×
  if (!d.open) d.showModal();
}
function drawAlerts() {
  const box = $('#rtAlerts');
  if (!box) return;
  const list = visibleBanners(alerts, now());
  // V17.19 : compte à rebours du renvoi des troupes après une rupture d'alliance (toujours en tête, jamais fermé).
  const graces = graceRows(stationGraces(state, state.playerNationId), id => nation(id).short, id => province(id).name, clock?.speed);
  const key = [...graces.map(g => `${g.key}:${g.seconds}`), ...list.map(a => a.key)].join('|');
  if (key === lastAlerts) return; // V18.2 : lastAlerts = null force le redessin (avant : '' = « aucune alerte », la dernière fermée restait affichée)
  lastAlerts = key;
  box.hidden = !list.length && !graces.length;
  if (graces.length) tip('rupture'); // V18.3
  box.innerHTML = graces.map(g => `<div class="rt-alert warn rt-grace" data-kind="grace"><button class="rt-alert-main" data-grace="${g.other}"><i aria-hidden="true">⏳</i><span>${g.text}</span></button><b class="rt-grace-sec" aria-hidden="true">${g.seconds} s</b></div>`).join('') + list.map(a => `<div class="rt-alert rt-note ${a.tone}" data-kind="${a.kind}"><button class="rt-alert-main" data-alert="${a.key}" aria-label="${a.text.replace(/"/g, '&quot;')} — toucher pour lire le message complet"><i aria-hidden="true">${a.icon}</i><span>${a.short || a.text}</span></button>\
<button class="rt-alert-x" data-dismiss="${a.key}" aria-label="Fermer l’alerte">×</button></div>`).join('');
  box.querySelectorAll('[data-grace]').forEach(b => b.onclick = () => openDiplomacy(b.dataset.grace));
  box.querySelectorAll('[data-alert]').forEach(b => b.onclick = () => { const a = alerts.find(x => x.key === b.dataset.alert); if (a) openNote(a); });
  box.querySelectorAll('[data-dismiss]').forEach(b => b.onclick = () => { const a = alerts.find(x => x.key === b.dataset.dismiss); if (a) a.dismissed = true; lastAlerts = null; drawAlerts(); });
}
/** Journal en temps réel : « À décider » (propositions en attente) et les dernières alertes, chacune rouvrable. */
export function realtimeJournalHtml() {
  if (!realtimeOn()) return '';
  const props = proposalsToAnswer(state, state.playerNationId);
  const decide = props.map(p => `<div class="journal-entry gold rt-decide"><small>À décider</small><div>${nation(p.from).short} vous propose ${p.action === 'alliance' ? 'une alliance' : 'un cessez-le-feu'}.</div>\
<button class="rt-journal-btn" data-rt-proposal="${p.from}">Répondre</button></div>`).join('');
  const recent = [...alerts].reverse().slice(0, 8).map(a => `<div class="journal-entry ${a.tone === 'bad' ? 'red' : a.tone === 'good' ? 'treasure' : 'blue'}"><small>Alerte · ${formatDate(a.day)}</small>\
<div>${a.icon} ${a.text}</div>${a.action && !['journal', 'proposal'].includes(a.action.type) ? `<button class="rt-journal-btn" data-rt-alert="${a.key}">Voir</button>` : ''}</div>`).join('');
  return decide + recent;
}
export function bindRealtimeJournal() {
  document.querySelectorAll('[data-rt-proposal]').forEach(b => b.onclick = () => { $('#journalDialog').close(); openAlert({ action: { type: 'proposal', from: b.dataset.rtProposal } }); });
  document.querySelectorAll('[data-rt-alert]').forEach(b => b.onclick = () => { const a = alerts.find(x => x.key === b.dataset.rtAlert); $('#journalDialog').close(); if (a) openAlert(a); });
}

// --- Date, ▶ ⏸ ⏩, message d'événement, barre du haut ------------------------------------------------------------
function drawDock() {
  const dock = $('#rtDock');
  if (!dock) return;
  dock.hidden = false;
  const paused = clock.paused, running = isClockRunning(clock), fast = clock.speed === 2;
  const key = JSON.stringify([state.day, paused, running, fast, isPremium(), inTutorial()]);
  if (key === lastDock) return;
  lastDock = key;
  $('#rtDateText').textContent = dateText(state.day);
  $('#rtSpeedTag').textContent = paused ? 'EN PAUSE' : !running ? 'ARRÊTÉ' : inTutorial() ? `TUTORIEL · ${daysPerSecond(clock)} J/S` : fast ? '×2' : '×1';
  dock.classList.toggle('paused', paused); dock.classList.toggle('fast', fast && !paused);
  $('#rtPlay').setAttribute('aria-pressed', String(!paused && !fast)); $('#rtPause').setAttribute('aria-pressed', String(paused));
  $('#rtFast').setAttribute('aria-pressed', String(!paused && fast)); $('#rtFast').classList.toggle('locked', !isPremium());
  $('#rtDate').setAttribute('aria-label', `${dateText(state.day)} : voir les troupes en route`);
}
// V18.4 (bêta de Jack du 12/12/2026, captures à l'appui) : le bandeau du haut (#liveBar) ne s'affiche plus en temps réel.
// Il restait TOUJOURS à l'écran, en plein milieu-droit (« ⏸ En pause — touchez ▶ » en double avec « EN PAUSE » de l'horloge,
// « ⚠ 2 armées étrangères en route » tant qu'elles marchent, la dernière ligne du journal — une proposition d'alliance y
// restait des jours, en double avec sa notification) : c'étaient les « messages qui restent affichés ». Chaque fait garde
// sa petite notification à droite (armée en route, bataille, proposition…) et tout reste dans le Journal.
function drawTicker() {
  const bar = $('#liveBar');
  if (!bar) return;
  if (realtimeOn()) { if (!bar.hidden) bar.hidden = true; lastTicker = ''; return; }
  bar.hidden = false;
  const tokens = currentTokens(), me = state.playerNationId;
  const t = tickerText(state, me, { paused: clock.paused, mine: tokens.filter(x => x.own).length, coming: tokens.filter(x => x.relation === 'foreign' && !x.returning && state.provinces[x.toId]?.ownerId === me).length, battle: battleNews() }), key = t.icon + t.text;
  bar.classList.toggle('paused', clock.paused); tickerOpen = t.open || 'journal';
  if (key === lastTicker) return;
  lastTicker = key;
  $('#liveTitle').textContent = ''; $('#liveTime').textContent = ''; $('#liveKind').hidden = true;
  $('#liveNews').textContent = `${t.icon} ${t.text}`;
  bar.setAttribute('aria-label', `${t.text} — toucher pour ${tickerOpen === 'talk' ? 'lire le message en entier' : 'ouvrir le Journal'}`);
}
/** Barre du haut : plus de « TOUR » (la date est en bas à droite) ; trésor avec le revenu par mois sous le montant (§3.1). */
function drawHud() {
  const el = $('#goldRate'), rate = monthlyIncomeText(incomeFor(state, state.playerNationId)).replace(' or / mois', '/mois');
  if (el && (el.textContent !== rate || el.hidden)) { el.textContent = rate; el.hidden = false; el.closest('.hud-stat')?.setAttribute('aria-label', `Trésor : revenu ${rate.replace('/mois', ' or par mois')}`); }
  drawFoodHud(); // V17.4 : réserve de vivres et « +N/j » dans l'emplacement #foodStat
}
// V17.18.1 : doigts posés sur l'écran (toute la page, en capture) — voir refreshAllowed (realtime-view.js).
const press = { down: 0, lastDown: 0, lastUp: 0, ids: new Set() };
let refreshDue = false;
function trackPress() {
  addEventListener('pointerdown', e => { press.ids.add(e.pointerId); press.down = press.ids.size; press.lastDown = now(); }, { capture: true, passive: true });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => { press.ids.delete(e.pointerId); press.down = press.ids.size; press.lastUp = now(); }, { capture: true, passive: true });
}
function refresh() {
  render();
  liveEtas(); // V17.18
  if (selected && !$('#provinceSheet').hidden) showProvinceSheet();
  refreshActionDialog(); // V19.1.1 : fenêtre ouverte qui montre des effectifs (choix des forces, groupe, bataille)
  if (groupSel) groupBanner(); // V19.1.1 : « ⚑ Groupe : …, N troupes » à jour
  lastDock = ''; lastTicker = '';
  drawHud(); drawDock(); drawTicker(); drawAlerts();
}
function leaveRealtime() {
  document.body.classList.remove('rt-on', 'live-on');
  for (const id of ['#rtDock', '#rtAlerts']) { const el = $(id); if (el) el.hidden = true; }
  const rate = $('#goldRate'); if (rate && !rate.hidden) rate.hidden = true;
  drawFoodHud(); // cache la case des vivres hors temps réel
}
const outOfGame = () => OUT_OF_GAME.some(sel => $(sel)?.open);

/** Un battement (250 ms) : ordres du joueur partis, jours dus joués, bandeaux, sauvegarde espacée. */
export function syncRealtime() {
  if (!onScreen()) { syncAds({ now: now(), onScreen: false, running: false }); menuWasOpen = false; if (clock && state?.mode !== 'realtime') { clock = null; clockGame = null; } if (!realtimeOn() || $('#gameScreen').hidden) leaveRealtime(); return; }
  const t = now();
  document.body.classList.add('rt-on', 'live-on');
  if (!clock || clockGame !== state) {
    clock = createDayClock({ now: t, paused: true }); setClockSpeed(clock, savedSpeed(), t); clockGame = state;
    gate = createSaveGate({ day: state.day, now: t }); alerts = []; seen = new Set(); lastAlerts = null; famineDay = state.nations[state.playerNationId]?.food?.famine ? state.day : null;
    refresh(); collectBanners([]);
    if (!isNewGame(state)) calmMoment('return'); // V17.7 : partie reprise = retour dans le jeu (moment calme), jamais une nouvelle partie
  }
  if (state.gameOver) { syncAds({ now: t, onScreen: true, running: false }); drawDock(); drawTicker(); return; }
  // V17.19 : la vitesse choisie sert au moteur pour convertir les ~10 s du renvoi après rupture en jours (10 en ×1, 20 en ×2).
  if ((state.rt?.speed === 2) !== (clock.speed === 2)) { const rt = state.rt || (state.rt = {}); if (clock.speed === 2) rt.speed = 2; else delete rt.speed; }
  if (isClockRunning(clock) && lastBeat) { const rt = state.rt || (state.rt = {}); rt.playMs = (Number(rt.playMs) || 0) + Math.min(1000, Math.max(0, t - lastBeat)); }
  lastBeat = t;
  syncClockHolds(clock, { hidden: document.visibilityState === 'hidden', ad: document.body.dataset.adPlaying === '1', menu: outOfGame() }, t);
  // V17.7 : minutes de jeu (horloge qui tourne), icône 🎁 ; ouverture d'un menu hors jeu = moment calme.
  syncAds({ now: t, onScreen: true, running: isClockRunning(clock) });
  const menuOpen = CALM_MENUS.some(sel => $(sel)?.open);
  if (menuOpen && !menuWasOpen) calmMoment('menu');
  menuWasOpen = menuOpen;
  let changed = false;
  // V17.9 (relecture) : le début des événements est pris AVANT les ordres exécutés par l'interface : leurs avis (phare,
  // annulations, guerre déclarée…) passent eux aussi par les bandeaux (collectBanners) et les missions.
  const eventStart = state.events.length;
  // V17.18 (relecture) : un ordre de groupe ⚑ qui attend son jour de départ ne relance pas l'exécution (ni une sauvegarde) à chaque image.
  if (hasDueOrders(state)) { executePendingOrders(state, map); changed = true; saveFor('order'); }
  const days = dueDays(clock, t);
  // V17.8 : la boucle s'arrête dès qu'une offre de paix générale arrive (elle doit toujours être montrée, temps arrêté).
  const dayBefore = state.day;
  // V17.16 : sur une rencontre en mer à décider (« Attention, troupes détectées »), advanceDay n'avance plus (moteur).
  for (let i = 0; i < days && !state.gameOver && !peaceOfferPending(state) && !allianceVictoryPending(state); i++) advanceDay(state, map); // V17.20 : victoire en alliance
  let months = 0; for (let d = dayBefore + 1; d <= state.day; d++) if ((d - 1) % 30 === 0) months++; // V17.9 : mois de jeu joués (missions)
  // V17.18.1 : le redessin quotidien attend que le doigt soit levé (sinon le bouton touché disparaît sous le doigt).
  if (days || changed) refreshDue = true;
  if (refreshDue && refreshAllowed(press, t)) { refreshDue = false; refresh(); }
  if (days || changed) collectBanners(state.events.slice(eventStart));
  // V17.9 : missions des Atouts en temps réel (jamais dans le tutoriel) : faits du joueur et mois de jeu joués.
  if ((days || changed) && !isTutorial(state)) { const fresh = state.events.slice(eventStart); for (let k = 0; k < months; k++) fresh.push({ type: 'month-played' }); if (fresh.length) trackMissions(fresh); }
  if (state.gameOver) { save(); setClockPaused(clock, true, t); drawDock(); showEndScreen(); return; }
  if (!state.gameOver && seaContactPending(state)) askSeaContact(t);
  if (days && !state.gameOver && !inTutorial()) barbarianWarning(state.events.slice(eventStart), t); // V19
  syncRanking(); // V17.8 : écran 🏆 ouvert suivi tous les 10 jours ; offre de paix générale (arrête le temps)
  saveFor('day');
  drawHud(); drawDock(); drawTicker(); drawAlerts();
  hintTimeout(t);
}
/**
 * V18.4 (bêta de Jack : « des messages restent affichés ») : une bulle d'aide des premières parties (#tutorialBubble) restait
 * à l'écran tant qu'on ne touchait pas « Compris », même le temps qui tourne (≈ 540 px de large sur la carte). Elle se
 * range seule après HINT_MS de temps qui tourne (elle est déjà marquée « vue » ; l'aide ? la garde). Jamais pendant le tutoriel.
 */
export const HINT_MS = 15000;
let hintShown = 0, hintBeat = 0, hintKey = '';
function hintTimeout(t) {
  const b = $('#tutorialBubble'), last = hintBeat;
  hintBeat = t;
  if (!b || b.hidden || inTutorial()) { hintShown = 0; hintKey = ''; return; }
  // Relecture V18.4 : une NOUVELLE bulle (autre titre ou texte) repart de 0 (sinon elle pouvait disparaître tout de suite).
  const key = `${$('#tutorialTitle')?.textContent || ''}|${$('#tutorialText')?.textContent || ''}`;
  if (key !== hintKey) { hintKey = key; hintShown = 0; }
  if (!isClockRunning(clock) || !last) return; // en pause : le joueur a le temps de lire
  hintShown += Math.min(1000, Math.max(0, t - last));
  if (hintShown >= HINT_MS) { b.hidden = true; hintShown = 0; }
}
/**
 * V19 : préavis d'une invasion barbare contre le joueur — courte pause automatique avec le message (comme « troupes
 * détectées ») ; le temps repart à la fermeture s'il tournait. Bulle d'aide « Invasion barbare » (premières parties).
 * V19.0.1 (relecture V19) : fenêtre DISTINCTE (#barbarianDialog) — elle n'écrase plus une alerte déjà ouverte dans #noteDialog
 * (ex. « troupes détectées ») ; les deux restent lisibles l'une après l'autre.
 */
function barbarianWarning(events, t) {
  const me = state.playerNationId;
  const e = events.find(x => x.type === 'barbarian-notice');
  if (!e) return;
  tip('invasion');
  if (e.nationId !== me) return;
  const d = $('#barbarianDialog');
  if (!d) return;
  const resume = isClockRunning(clock);
  if (resume) { setClockPaused(clock, true, t); lastDock = ''; lastTicker = ''; drawDock(); drawTicker(); }
  const msg = barbarianEventText(e, me, id => nation(id).short, id => province(id).name);
  $('#barbarianKicker').textContent = `🪓 BARBARES · ${formatDate(state.day).toUpperCase()}`;
  $('#barbarianText').textContent = msg.text.replace(/^🪓 /, '');
  const go = $('#barbarianGo');
  go.textContent = 'Voir la province';
  const close = () => { d.close(); if (resume) { setClockPaused(clock, false, now()); lastDock = ''; lastTicker = ''; drawDock(); drawTicker(); } };
  go.onclick = () => { close(); focusProvince(e.provinceId); selectProvince(e.provinceId); };
  $('#barbarianClose').onclick = close;
  d.oncancel = e => { e.preventDefault(); close(); }; // V19.1 : geste retour Android = fermer ET relancer le temps (avant : jeu resté en pause)
  if (!d.open) d.showModal();
}
/** V17.16 : rencontre en mer avec une nation neutre — jeu en PAUSE et fenêtre « Engager le combat ? » ; après la réponse,
 *  bandeaux et journal à jour, sauvegarde, et le temps repart s'il tournait. */
function askSeaContact(t) {
  if (!clock.paused) { seaResume = true; setClockPaused(clock, true, t); lastDock = ''; lastTicker = ''; }
  const from = state.events.length;
  offerSeaContactIfDue(() => {
    collectBanners(state.events.slice(from)); refresh();
    if (seaContactPending(state)) return; // autre question en attente : elle s'ouvre au battement suivant
    if (seaResume) { seaResume = false; setClockPaused(clock, false, now()); }
    lastDock = ''; lastTicker = ''; drawDock(); drawTicker();
  });
}
/** V17.9 : le tutoriel est-il en cours ? (le temps y va à 1 jour par seconde, jamais d'offre Premium) */
const inTutorial = () => tutoStep !== null && isTutorial(state);
/** ▶ / ⏸ / ⏩. `mode` : 'play', 'pause', 'fast' ou 'toggle'. */
export function setRealtimeSpeed(mode) {
  if (!clock || !realtimeOn()) return false;
  const t = now();
  if (mode === 'toggle') mode = clock.paused ? 'play' : 'pause';
  if (inTutorial() && mode !== 'pause') {
    // Tutoriel : ⏩ n'ouvre jamais l'offre Premium ; ▶ seulement aux étapes qui le demandent (sinon le temps reste en pause).
    tuto(mode === 'fast' ? 'fast' : 'play');
    if (!tutorialAllowsPlay(tutoStep)) return true;
    setClockSpeed(clock, TUTO_SPEED, t); setClockPaused(clock, false, t);
    lastDock = ''; lastTicker = ''; drawDock(); drawTicker();
    return true;
  }
  if (mode === 'fast' && !isPremium()) { openPremium({ from: 'fast' }); return true; } // V17.7 : vraie offre (achat de test en bêta)
  const pausing = mode === 'pause' && !clock.paused;
  if (mode === 'pause') { setClockPaused(clock, true, t); saveFor('pause'); }
  else { setClockSpeed(clock, mode === 'fast' ? 2 : 1, t); setClockPaused(clock, false, t); try { if (isPremium()) localStorage.setItem(SPEED_KEY, String(clock.speed)); } catch {} }
  lastDock = ''; lastTicker = ''; drawDock(); drawTicker();
  if (mode === 'pause') tuto('pause'); // V17.9 : tutoriel
  if (pausing) calmMoment('pause'); // (jamais de pub en tutoriel : ad-ui.js inTutorialNow) V17.7 : ⏸ = moment calme (pub imposée au plus toutes les 10 min de jeu)
  return true;
}
/** V17.9 : le tutoriel arrête le temps pendant ses explications (ce n'est pas un « moment calme » : jamais de pub). */
export function pauseRealtime() {
  if (!clock || !realtimeOn()) return;
  setClockPaused(clock, true, now()); lastDock = ''; lastTicker = ''; drawDock(); drawTicker();
}
setPremiumFastHandler(() => setRealtimeSpeed('fast'));
export const toggleRealtimePause = () => setRealtimeSpeed('toggle');
export function installRealtime() {
  // Page cachée : arrêt du temps et sauvegarde ; au retour, la partie reste en pause (cahier §1.4).
  document.addEventListener('visibilitychange', () => {
    if (!realtimeOn() || !clock) return;
    if (document.visibilityState === 'hidden') { setClockPaused(clock, true, now()); saveFor('hidden'); }
    syncRealtime();
    if (document.visibilityState === 'visible' && onScreen()) calmMoment('return'); // V17.7 : retour dans le jeu
  });
  addEventListener('pagehide', () => { if (realtimeOn()) saveFor('hidden'); });
  $('#liveBar')?.addEventListener('click', event => { if (!realtimeOn() || event.target.closest('#livePause')) return; if (tickerOpen === 'talk') openTalk(); else renderJournal(false); });
  $('#rtPlay')?.addEventListener('click', () => setRealtimeSpeed('play'));
  $('#rtPause')?.addEventListener('click', () => setRealtimeSpeed('pause'));
  $('#rtFast')?.addEventListener('click', () => setRealtimeSpeed('fast'));
  $('#rtDate')?.addEventListener('click', () => { if (realtimeOn()) openTroops(); });
  trackPress(); // V17.18.1
  clearInterval(timer); timer = setInterval(syncRealtime, RULES.realtime.clock.tickMs);
  syncRealtime();
}
