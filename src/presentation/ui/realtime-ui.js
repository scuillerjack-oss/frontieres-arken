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
import {
  advanceDay, allianceVictoryPending, currentGoal, executePendingOrders, formatDate, incomeFor, peaceOfferPending, planRedirect, movingArmy, proposalsToAnswer, queueRedirectOrder, recallConvoy, recallMarch,
  redirectDestinations, seaContactPending, exactTravelDays, hasDueOrders
} from '../../domain/game-engine.js';
import { map } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { seaFatePopups } from '../alliances-view.js';
import {
  createDayClock, createSaveGate, dueDays, isClockRunning, setClockPaused, setClockSpeed, syncClockHolds, wantSave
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
import { actionModal, cancelMove, confirmationModal, selectProvince, showProvinceSheet } from './province-sheet.js';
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
  if (box && unitShown && $('#actionDialog').open) box.textContent = etaLine(etaOf(unitShown.kind, unitShown.id));
  else unitShown = null;
  if (redirectingNow && !$('#moveBanner').hidden) {
    const eta = etaOf(redirectingNow.kind, redirectingNow.id);
    if (!eta) { cancelMove(); toast('Ces troupes sont arrivées : plus rien à rediriger'); return; }
    $('#movePrompt').textContent = `🧭 Rediriger (${etaLine(eta)}) : touchez la nouvelle destination verte`;
  }
}
export function openUnit(token) {
  if (groupSel && groupSel.phase === 'pick') { if (token.own) toggleMember({ type: token.kind, id: token.id }); else toast('Seules vos troupes peuvent rejoindre le groupe'); return; } // V17.18
  const s = tokenSheet(token, state.day, names);
  tuto('unit-open'); // V17.9 : tutoriel
  if (token.own) tip('armee-en-route'); // V18.3 : rappel, rediriger, itinéraire (anciennes étapes du tutoriel)
  unitShown = { kind: token.kind, id: token.id };
  actionModal(s.title, s.kicker.toUpperCase(), `<div class="order-detail unit-sheet"><b>${s.route}</b><span id="rtUnitEta" class="move-eta">${etaLine(etaOf(token.kind, token.id))}</span><span>📅 ${s.arrival}</span><span>${token.known ? '👁' : '❔'} ${s.composition}</span></div>\
<div class="confirm-actions rt-unit-actions"><button class="cancel" id="rtUnitSee">Voir l’arrivée</button>${token.redirectable ? '<button class="primary" id="rtRedirect">🧭 Rediriger</button>' : ''}${token.recallable ? '<button class="primary" id="rtRecall">Rappeler</button>' : ''}${token.own && !isTutorial(state) ? '<button class="cancel" id="rtGroup">＋ Grouper</button>' : ''}</div>\
${token.redirectable ? `<p class="help-intro">${token.recallable ? 'Rappelées, les troupes font demi-tour sur place : le retour dure le temps déjà parcouru. ' : ''}Redirigées, elles partent vers une autre destination depuis l’endroit où elles sont${token.kind === 'convoy' ? ' (en mer : changement de cap)' : ''}.</p>` : ''}`);
  $('#rtUnitSee').onclick = () => { $('#actionDialog').close(); focusProvince(token.toId); };
  const b = $('#rtRecall');
  if (b) b.onclick = () => { $('#actionDialog').close(); recall(token.kind, token.id); };
  const r = $('#rtRedirect');
  if (r) r.onclick = () => { $('#actionDialog').close(); startRedirect(token); };
  const g = $('#rtGroup');
  if (g) g.onclick = () => { $('#actionDialog').close(); startGroup({ type: token.kind, id: token.id }); };
}
// --- V17.18 (Jack, 01/12/2026, 8 h 30) : SÉLECTION MULTIPLE ----------------------------------------------------------
// « ＋ Grouper » (fiche d'une province à soi, ou d'une armée à soi en route) → toucher d'autres troupes : elles s'ajoutent
// (toucher à nouveau : retirée ; compteur dans le bandeau ; « Annuler ») → « Destination › » → toucher la destination →
// fenêtre : « ⚑ Rassembler ici » (toutes arrivent le même jour) ou « ⚔ Chacune de son côté » (arrivées différentes, affichées).
const sameMember = (a, b) => a.type === b.type && (a.type === 'province' ? a.fromId === b.fromId : a.id === b.id);
const memberLabel = m => {
  if (m.type === 'province') return `🏰 ${province(m.fromId).name}`;
  const a = movingArmy(state, state.playerNationId, m.type, m.id);
  return a ? `${m.type === 'convoy' ? '⛵ Convoi' : '⚔ Armée'} → ${province(a.finalId || a.toId).name}` : '(arrivée)';
};
const provinceTroops = id => { const a = availableForces(state, id, state.playerNationId); return LAND_UNIT_TYPES.reduce((n, k) => n + (a[k] || 0), 0); };
function groupBanner() {
  const n = groupSel.members.length, next = groupNextButton();
  $('#moveBanner').hidden = false;
  if (groupSel.phase === 'pick') {
    $('#movePrompt').textContent = `⚑ Groupe : ${n} armée${n > 1 ? 's' : ''} — touchez d’autres troupes`;
    next.textContent = 'Destination ›'; next.hidden = false; next.disabled = n < 2;
  } else {
    $('#movePrompt').textContent = `⚑ Destination du groupe (${n} armées) : touchez une province verte`;
    next.textContent = '‹ Troupes'; next.hidden = false; next.disabled = false;
  }
}
function groupNextButton() {
  let b = $('#groupNext');
  if (!b) { b = document.createElement('button'); b.id = 'groupNext'; b.type = 'button'; $('#moveBanner').insertBefore(b, $('#cancelMove')); }
  b.onclick = () => { if (!groupSel) return; if (groupSel.phase === 'pick') { if (groupSel.members.length < 2) return toast('Ajoutez au moins une autre armée'); groupSel.phase = 'dest'; } else groupSel.phase = 'pick'; groupBanner(); render(); };
  return b;
}
export function startGroup(member) {
  setMoveSource(null); setRedirecting(null); setSelected(null);
  setGroupSel({ phase: 'pick', members: [member] });
  $('#provinceSheet').hidden = true;
  groupBanner(); render();
  toast('＋ Touchez d’autres troupes à vous (province ou armée en route) ; touchées à nouveau, elles sont retirées');
}
function toggleMember(m) {
  const i = groupSel.members.findIndex(x => sameMember(x, m));
  if (i >= 0) { groupSel.members.splice(i, 1); toast(`Retirée du groupe : ${memberLabel(m)}`); }
  else { groupSel.members.push(m); toast(`Ajoutée au groupe : ${memberLabel(m)}`); }
  if (!groupSel.members.length) { cancelMove(); return; }
  groupBanner(); render();
}
/** Destinations communes à toutes les armées du groupe (provinces atteignables par chacune). */
function groupDestinations() {
  let common = null;
  for (const m of groupSel.members) {
    let set;
    if (m.type === 'province') set = new Set([...legalDestinations(map, state, m.fromId).map(x => x.id), ...reachableProvinces(map, state, state.playerNationId, m.fromId)]);
    else { const a = movingArmy(state, state.playerNationId, m.type, m.id); set = a ? new Set([...redirectDestinations(state, map, state.playerNationId, m.type, m.id).keys(), currentGoal(a)]) : new Set(); }
    common = common ? new Set([...common].filter(id => set.has(id))) : set;
  }
  return common || new Set();
}
setGroupHooks({
  start: startGroup,
  highlight: () => groupSel.phase === 'pick' ? new Set(groupSel.members.filter(m => m.type === 'province').map(m => m.fromId)) : groupDestinations(),
  pickProvince: id => {
    if (groupSel.phase === 'pick') {
      const mine = state.provinces[id]?.ownerId === state.playerNationId || stationedAt(state, id, state.playerNationId);
      if (!mine || !provinceTroops(id)) { toast('Touchez une de vos provinces qui a des troupes, ou une de vos armées en route'); return; }
      toggleMember({ type: 'province', fromId: id }); return;
    }
    if (!groupDestinations().has(id)) { toast('Pas une destination possible pour toutes les armées du groupe'); return; }
    openGroupDialog(id);
  }
});
function openGroupDialog(toId) {
  const me = state.playerNationId, owner = state.provinces[toId].ownerId, friendly = owner === me || hasPassage(state, me, owner);
  let mode = 'rally';
  const shares = new Map(groupSel.members.filter(m => m.type === 'province').map(m => [m.fromId, 100]));
  const members = () => groupSel.members.map(m => m.type === 'province'
    ? { ...m, units: Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((availableForces(state, m.fromId, me)[k] || 0) * shares.get(m.fromId) / 100)])) } : m);
  const count = u => LAND_UNIT_TYPES.reduce((n, k) => n + (u?.[k] || 0), 0);
  const draw = () => {
    const list = members(), plan = planGroup(state, map, { nationId: me, toId, members: list, mode });
    const rows = list.map(m => {
      const leg = plan.ok ? plan.legs.find(l => sameMember(l.member, m)) : null, a = m.type === 'province' ? null : movingArmy(state, me, m.type, m.id);
      const units = m.type === 'province' ? count(m.units) : count(a);
      const share = m.type === 'province' ? `<button class="share-btn" data-share="${m.fromId}">${shares.get(m.fromId)} %</button>` : '';
      const when = leg ? `trajet ${durationText(leg.days)} · ${leg.departDay > state.day ? `départ le ${dateText(leg.departDay)} · ` : ''}arrivée le ${dateText(leg.arriveDay)}` : '—';
      const early = leg && mode === 'rally' && !friendly && leg.arriveDay < plan.arriveDay ? ' <b class="sea-warn">⚠ déjà en route : arrivera avant les autres</b>' : '';
      return `<div class="unit-row group-row"><span>${memberLabel(m)}<small>${units} unités · ${when}${early}</small></span>${share}</div>`;
    }).join('');
    const total = plan.ok ? plan.legs.reduce((n, l) => n + (l.member.units ? count(l.member.units) : count(movingArmy(state, me, l.member.type, l.member.id))), 0) : 0;
    const summary = !plan.ok ? plan.error : mode === 'rally'
      ? `⏱ ${arrivalText(plan.days, state.day)} · ${total} unités ensemble${friendly ? ' — puis lancez l’attaque depuis là' : ''}`
      : `⏱ Arrivées échelonnées : de ${durationText(Math.min(...plan.legs.map(l => l.days)))} à ${durationText(plan.days)} — elles n’attaqueront pas ensemble`;
    actionModal(mode === 'rally' ? `⚑ Rassembler à ${province(toId).name}` : `⚔ Chacune de son côté vers ${province(toId).name}`, `GROUPE DE ${groupSel.members.length} ARMÉES`,
      `<div class="force-presets group-modes"><button data-gmode="rally" class="${mode === 'rally' ? 'chosen' : ''}">⚑ Rassembler (même jour)</button><button data-gmode="direct" class="${mode === 'direct' ? 'chosen' : ''}">⚔ Chacune de son côté</button></div>\
<p class="help-intro">${mode === 'rally' ? `Toutes arrivent le même jour à ${province(toId).name}. Les armées dans leur province partent plus tard et la défendent en attendant.${friendly ? '' : ' Elles attaquent ensemble.'}` : 'Chaque armée part tout de suite : elles arrivent à des jours différents (et se battent séparément).'}${friendly ? '' : ' Entrer chez une nation, c’est lui déclarer la guerre.'} Touchez « % » pour la part envoyée.</p>${rows}\
<p id="groupEta" class="move-eta">${summary}</p><div class="confirm-actions"><button class="cancel" id="groupBack">‹ Retour</button><button class="primary" id="confirmGroup" ${plan.ok ? '' : 'disabled'}>${mode === 'rally' ? '⚑ Lancer' : '⚔ Envoyer'}</button></div>`);
    document.querySelectorAll('[data-gmode]').forEach(b => b.onclick = () => { mode = b.dataset.gmode; draw(); });
    document.querySelectorAll('[data-share]').forEach(b => b.onclick = () => { const id = b.dataset.share, next = { 100: 75, 75: 50, 50: 25, 25: 100 }[shares.get(id)]; shares.set(id, next); draw(); });
    $('#groupBack').onclick = () => $('#actionDialog').close();
    $('#confirmGroup').onclick = () => {
      const r = queueGroup(state, map, { nationId: me, toId, members: members(), mode });
      if (!r.ok) { toast(r.error); return; }
      executePendingOrders(state, map);
      $('#actionDialog').close(); cancelMove();
      toast(mode === 'rally' ? `⚑ ${r.legs.length} armées : toutes à ${province(toId).name} le ${formatDate(r.arriveDay)}` : `⚔ ${r.legs.length} armées en route vers ${province(toId).name} (arrivées échelonnées)`);
      saveFor('order'); refresh();
    };
  };
  draw();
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
  box.innerHTML = graces.map(g => `<div class="rt-alert warn rt-grace" data-kind="grace"><button class="rt-alert-main" data-grace="${g.other}"><i aria-hidden="true">⏳</i><span>${g.text}</span></button><b class="rt-grace-sec" aria-hidden="true">${g.seconds} s</b></div>`).join('') + list.map(a => `<div class="rt-alert rt-note ${a.tone}" data-kind="${a.kind}"><button class="rt-alert-main" data-alert="${a.key}" aria-label="${a.text.replace(/"/g, '&quot;')} — toucher pour lire le message complet"><i aria-hidden="true">${a.icon}</i><span>${a.text}</span></button>\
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
  $('#rtSpeedTag').textContent = paused ? 'EN PAUSE' : !running ? 'ARRÊTÉ' : inTutorial() ? 'TUTORIEL · 1 J/S' : fast ? '×2' : '×1';
  dock.classList.toggle('paused', paused); dock.classList.toggle('fast', fast && !paused);
  $('#rtPlay').setAttribute('aria-pressed', String(!paused && !fast)); $('#rtPause').setAttribute('aria-pressed', String(paused));
  $('#rtFast').setAttribute('aria-pressed', String(!paused && fast)); $('#rtFast').classList.toggle('locked', !isPremium());
  $('#rtDate').setAttribute('aria-label', `${dateText(state.day)} : voir les troupes en route`);
}
function drawTicker() {
  const bar = $('#liveBar');
  if (!bar) return;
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
  syncRanking(); // V17.8 : écran 🏆 ouvert suivi tous les 10 jours ; offre de paix générale (arrête le temps)
  saveFor('day');
  drawHud(); drawDock(); drawTicker(); drawAlerts();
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
