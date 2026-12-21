// Interface — V17.7 : pubs du temps réel, revues en V21 (docs/V21-modele-economique.md). Les décisions sont dans
// ad-timer.js (pur) et domain/rewards.js (récompenses) ; ce module ne fait que brancher :
// - l'icône 🎁 discrète sur le bord gauche de la carte (#giftBtn), qui apparaît 5 min de jeu après la récompense précédente
//   et reste jusqu'à ce qu'elle soit regardée en entier ; le joueur CHOISIT sa récompense (or, production, troupes,
//   bâtiment gratuit) puis regarde la pub ; vue en entier = récompense pour la partie en cours ; le temps est arrêté
//   pendant la pub (data-ad-playing → horloge en attente) ;
// - V21 : la pub imposée part SEULEMENT quand le joueur touche Recruter ou Construire (actionAd), au plus une toutes les
//   10 min de jeu actif, jamais au lancement d'une partie, jamais pendant une bataille ou une décision, en tutoriel, pour
//   un Premium ou après un refus. Plus aucune pub « moment calme » (pause, menu, retour) : jamais de pub toute seule.
// Le compteur de minutes de jeu est un réglage du téléphone (`frontieres-arken-pub`), jamais dans la partie.
// Réglage de TEST caché : `?pub-test=60` dans l'adresse = 1 seconde réelle compte pour 60 secondes de jeu (Playwright).

import {
  allianceVictoryPending, applyReward, battlesOf, giftIncome, peaceOfferPending, rewardOffer, rewardRefusal, seaContactPending
} from '../../domain/game-engine.js';
import {
  adTimerSnapshot, createAdTimer, forcedAdCheck, forcedShown, giftAvailable, giftUsed, newGameStarted, restoreAdTimer, tickAdTimer
} from '../ad-timer.js';
import { rewardChoicesHtml, rewardDoneText } from '../rewards-view.js';
import { adsRefusedThisSession, showForcedAd, showRewardedAd } from '../ads.js';
import { isTutorial } from '../tutorial.js';
import { quietDuring } from './audio.js';
import { $, toast } from './base.js';
import { render } from './map-view.js';
import { actionModal } from './province-sheet.js';
import { groupSel, moveSource, profile, redirecting, save, saveMyProfile, state } from './session.js';
import { recordAdWatched } from '../../domain/profile.js';
import { missionGameId, syncMissionsButton } from './boosts-ui.js';
import { missionRewardSuffix } from '../missions-view.js';
import { todayLocal } from '../profile-storage.js';
import { tip, tutoStep } from './tutorials.js';
import { PLAY_CONFIG } from '../play-config.js';

const KEY = 'frontieres-arken-pub';
// V17.9 (relecture) : l'écran Atouts (#boostDialog) est une boutique (achats, pub de mission) : jamais de pub imposée par-dessus.
const ACTION_DIALOGS = ['#actionDialog', '#eventDialog', '#nationDialog', '#replaceSaveDialog', '#endDialog', '#premiumDialog', '#boostDialog', '#seaContactDialog', '#peaceDialog', '#allianceWinDialog']; // V17.20 : victoire en alliance ; V17.8 : paix générale (V17.16 : #seaContactDialog, troupes détectées en mer)
let timer = null, busy = false, lastSaved = -1, lastGift = '';
// V17.9 (relecture) : ignoré dans le build Google Play (PLAY_CONFIG.play) : seul un test peut accélérer le compteur.
const speedup = (() => { try { if (PLAY_CONFIG.play) return 1; const v = Number(new URLSearchParams(globalThis.location?.search || '').get('pub-test')); return v > 0 ? Math.min(v, 600) : 1; } catch { return 1; } })();

function ensure(now) {
  if (timer) return timer;
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  timer = raw ? restoreAdTimer(raw, { now }) : createAdTimer({ seed: `pub-${Date.now().toString(36)}`, now });
  return timer;
}
function persist() { try { if (timer) localStorage.setItem(KEY, JSON.stringify(adTimerSnapshot(timer))); } catch {} }

// Parties lancées pendant ce lancement (jamais de pub « retour dans le jeu » au début d'une nouvelle partie).
const freshGames = new WeakSet();
// V21 : une nouvelle partie remet le compteur de pub imposée à zéro (10 min de jeu actif avant la première).
export const markNewGame = game => { if (!game) return; freshGames.add(game); newGameStarted(ensure(performance.now())); persist(); };
export const isNewGame = game => freshGames.has(game);
export const inTutorialNow = () => isTutorial(state) || tutoStep !== null;
/** Le joueur est-il en train d'agir ? Destination à choisir, fenêtre de décision ou d'ordre ouverte, bataille à lui en cours. */
export function playerActing() {
  if (moveSource || redirecting || groupSel) return true; // V17.18 : redirection ou groupe (sélection multiple) en cours
  if (ACTION_DIALOGS.some(sel => $(sel)?.open)) return true;
  if (state && seaContactPending(state)) return true; // V17.16 : question « troupes détectées » en attente
  if (allianceVictoryPending(state)) return true; // V17.20 : victoire en alliance proposée (décision de fin)
  if (peaceOfferPending(state)) return true; // V17.8 : offre de paix générale en attente (décision de fin), même avant que sa fenêtre s'ouvre
  if (state?.mode === 'realtime' && battlesOf(state, state.playerNationId).length) return true;
  return false;
}
const adPlaying = () => document.body.dataset.adPlaying === '1' || Boolean(document.querySelector('#adOverlay[open]'));

/**
 * V21 — Le joueur vient de toucher une action (`trigger` : 'recruit' ou 'build'). Si les règles le permettent (10 min de jeu
 * actif depuis la précédente, pas de bataille ni de décision en cours, ni tutoriel, ni Premium, ni refus), la pub imposée
 * passe AVANT que la fenêtre de l'action s'ouvre ; sinon rien. Renvoie 'shown' / 'unavailable' ou la raison du refus.
 * L'appelant ouvre toujours sa fenêtre ensuite : la pub ne bloque jamais le jeu.
 */
export async function actionAd(trigger, { tutorial = inTutorialNow() } = {}) {
  const t = ensure(performance.now());
  if (busy || adPlaying()) return 'busy';
  const check = forcedAdCheck(t, { trigger, premium: profile?.premium === true, tutorial, refused: adsRefusedThisSession(), action: playerActing(), gameOver: Boolean(state?.gameOver) });
  document.body.dataset.forcedAd = `${trigger}:${check.ok ? 'ok' : check.reason}`; // repère pour les tests Playwright
  if (!check.ok) return check.reason;
  forcedShown(t); persist(); busy = true; drawGift();
  document.body.dataset.adPlaying = '1'; // l'horloge des jours s'arrête pendant la pub (realtime-ui.js)
  try { const r = await quietDuring(() => showForcedAd({ profile, inTutorial: tutorial })); return r.shown ? 'shown' : 'unavailable'; }
  finally { delete document.body.dataset.adPlaying; busy = false; drawGift(); }
}

// V21.0.1 : revenu de BASE (incomeFor) : le « mois d'or » et les troupes de la 🎁 ne comptent ni le bonus de production 🎁 ni les atouts.
const income = () => giftIncome(state, state?.playerNationId);
function giftVisible() {
  return Boolean(timer) && !busy && state?.mode === 'realtime' && !$('#gameScreen').hidden && giftAvailable(timer, { tutorial: inTutorialNow(), gameOver: Boolean(state.gameOver) });
}
export function drawGift() {
  const btn = $('#giftBtn');
  if (!btn) return;
  const on = giftVisible(), key = `${on}`;
  if (key === lastGift) return;
  lastGift = key;
  btn.hidden = !on;
  if (on) tip('cadeau'); // V18.3 : bulle contextuelle à la 1re 🎁
  if (on) { $('#giftGold').textContent = 'bonus'; btn.setAttribute('aria-label', 'Pub récompensée : choisissez un bonus pour cette partie'); }
}
/** 🎁 touchée : le joueur choisit sa récompense (le temps continue), puis la pub ; récompense seulement si elle est vue en entier. */
export function openGift() {
  if (!giftVisible()) return;
  const offer = rewardOffer(state, state.playerNationId, income());
  const refusals = Object.fromEntries(['production', 'troops', 'gold', 'building'].map(k => [k, rewardRefusal(state, state.playerNationId, k, income())]));
  actionModal('Bonus de la partie', '🎁 PUB RÉCOMPENSÉE · FACULTATIVE', rewardChoicesHtml(offer, refusals));
  $('#giftLater').onclick = () => $('#actionDialog').close();
  document.querySelectorAll('[data-reward]').forEach(b => b.onclick = () => watchFor(b.dataset.reward));
}
async function watchFor(kind) {
  $('#actionDialog').close();
  if (busy || !giftVisible()) return;
  const game = state, me = state.playerNationId;
  busy = true; drawGift(); document.body.dataset.adPlaying = '1';
  let r;
  try { r = await quietDuring(() => showRewardedAd({ label: 'Publicité récompensée : bonus pour cette partie' })); }
  finally { delete document.body.dataset.adPlaying; busy = false; }
  if (r?.rewarded) {
    const res = game === state ? applyReward(game, me, kind, { incomePerTurn: giftIncome(game, me), rewarded: true }) : { ok: false, error: 'Partie changée' };
    if (res.ok) { save(); render(); }
    giftUsed(timer, { rewarded: true }); persist();
    // V21 : une 🎁 regardée en entier compte pour la mission publicité (facultative) de la partie.
    const m = recordAdWatched(profile, missionGameId(), todayLocal()); saveMyProfile(); syncMissionsButton();
    if (m.completed.length) setTimeout(() => toast(`Mission accomplie : ${m.completed.map(x => x.label).join(' · ')}${missionRewardSuffix(m)}`), 2600);
    document.body.dataset.lastReward = res.ok ? kind : `refus:${res.error}`; // repère pour les tests Playwright
    toast(res.ok ? rewardDoneText(res) : `Bonus impossible : ${res.error}`);
  } else if (r?.dismissed) {
    toast('Publicité fermée avant la fin : pas de bonus (l’icône reste là), et plus aucune pub imposée jusqu’au prochain lancement');
  } else toast('Publicité indisponible pour le moment : l’icône reste là, réessayez plus tard');
  lastGift = ''; drawGift();
}

/**
 * Battement de realtime-ui.js (250 ms). `onScreen` : partie temps réel affichée ; `running` : horloge des jours qui tourne
 * (pauses, menus, pub et arrière-plan exclus). V21 : plus de pub au retour à l'accueil (jamais de pub toute seule).
 */
export function syncAds({ now, onScreen, running }) {
  const t = ensure(now);
  // V17.17 : le temps passé dans le tutoriel (obligatoire) ne compte pas pour les pubs : pas de pub imposée dès la 1re pause qui suit.
  tickAdTimer(t, { now, running: onScreen && running && !inTutorialNow(), speedup });
  const step = Math.floor(t.playMs / 15000);
  if (step !== lastSaved) { lastSaved = step; persist(); }
  drawGift();
}
export function installAds() {
  $('#giftBtn')?.addEventListener('click', openGift);
}
