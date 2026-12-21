// V17.7 — Compteur de MINUTES DE JEU pour les pubs du temps réel (docs/V17-cahier-des-charges.md §10), revu en V21
// (décisions de Jack du 21/12/2026, docs/V21-modele-economique.md). Module PUR : aucun DOM, aucune minuterie, aucun
// stockage, aucun hasard : l'heure et l'état du jeu sont toujours fournis.
//
// Minutes de jeu = temps réel pendant lequel l'horloge des jours TOURNE (pauses, menus hors jeu, pub en cours, tutoriel et
// appli en arrière-plan exclus). En ×2 (Premium), une minute reste une minute.
//
// - Pub récompensée (🎁) : disponible 5 min de jeu après la précédente récompense (délai minimal, pour qu'on ne puisse pas
//   les enchaîner), elle reste tant que le joueur ne l'a pas regardée en entier. Le joueur CHOISIT sa récompense (or,
//   production, troupes, bâtiment gratuit : domain/rewards.js), pour la partie en cours. La regarder remet à zéro le
//   compteur de pub imposée.
// - Pub imposée (V21) : au plus une toutes les 10 min de jeu, et SEULEMENT quand le joueur touche une action
//   (Recruter, Construire : FORCED_TRIGGERS) — jamais toute seule, jamais si le joueur ne touche pas l'écran. Jamais au
//   lancement d'une partie (une nouvelle partie remet le compteur à zéro), jamais dans les 2 premières minutes de jeu
//   après l'ouverture de l'appli, jamais pendant une bataille ou une décision en cours, jamais dans le tutoriel, jamais pour
//   un Premium, jamais après un refus (pub récompensée fermée avant la fin) jusqu'au prochain lancement.
import { RULES } from '../domain/constants.js';
import { monthGold } from '../domain/rewards.js';

const A = RULES.realtime.ads;
export const MINUTE_MS = 60000;
export const FORCED_EVERY_MS = A.forcedEveryMinutes * MINUTE_MS;
export const REWARDED_MIN_MS = A.rewardedMinMinutes * MINUTE_MS;
export const REWARDED_MAX_MS = A.rewardedMaxMinutes * MINUTE_MS;
export const FORCED_GRACE_MS = A.forcedGraceMinutes * MINUTE_MS;
/** V21 : actions du joueur qui peuvent déclencher la pub imposée (toucher Recruter ou Construire). */
export const FORCED_TRIGGERS = Object.freeze([...A.forcedTriggers]);

// Petit hachage déterministe (FNV-1a) : même graine => mêmes délais.
function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
/** Délai (ms de jeu) avant la n-ième icône 🎁 : entre rewardedMin et rewardedMax minutes (V21 : 5 min fixes), à la seconde près. */
export function giftDelayMs(seed, n) {
  const span = (REWARDED_MAX_MS - REWARDED_MIN_MS) / 1000;
  return REWARDED_MIN_MS + (hash(`${seed}|cadeau|${n}`) % (span + 1)) * 1000;
}

const num = v => Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0;
/** Nouveau compteur (début de session). `playMs` : minutes déjà jouées (reprise d'un compteur enregistré). */
export function createAdTimer({ seed = 'arken', now = 0 } = {}) {
  return { seed: String(seed), playMs: 0, lastNow: now, running: false, gifts: 0, giftAtMs: giftDelayMs(seed, 0), lastForcedMs: 0, forced: 0, sessionStartMs: 0 };
}
/** Compteur relu (téléphone) : tout champ invalide est remplacé ; l'heure repart de `now`, le temps arrêté ne compte pas. */
export function restoreAdTimer(raw, { seed = 'arken', now = 0 } = {}) {
  const t = createAdTimer({ seed: raw?.seed || seed, now });
  if (!raw || typeof raw !== 'object') return t;
  t.playMs = num(raw.playMs); t.gifts = Math.floor(num(raw.gifts)); t.forced = Math.floor(num(raw.forced));
  t.giftAtMs = Number.isFinite(Number(raw.giftAtMs)) ? num(raw.giftAtMs) : t.playMs + giftDelayMs(t.seed, t.gifts);
  t.lastForcedMs = Math.min(num(raw.lastForcedMs), t.playMs);
  t.sessionStartMs = t.playMs; // V21 : nouveau lancement de l'appli = 2 min de jeu sans pub imposée
  return t;
}
/** Ce qui se garde sur le téléphone (jamais dans la partie). */
export const adTimerSnapshot = t => ({ seed: t.seed, playMs: Math.round(t.playMs), gifts: t.gifts, giftAtMs: Math.round(t.giftAtMs), lastForcedMs: Math.round(t.lastForcedMs), forced: t.forced });

/**
 * Battement : ajoute le temps réel écoulé depuis le battement précédent SEULEMENT si l'horloge tournait pendant ce temps
 * (`running` = état de l'horloge pendant l'intervalle qui se termine). Plafonné à 5 s par battement : un téléphone gelé
 * ne fait pas gagner de minutes. `speedup` (réglage de test `?pub-test=N`) : N secondes de jeu par seconde réelle.
 */
export function tickAdTimer(t, { now, running, speedup = 1 }) {
  const elapsed = Math.max(0, num(now) - num(t.lastNow));
  if (t.running) t.playMs += Math.min(elapsed, 5000) * Math.max(1, num(speedup)); // speedup : réglage de test seulement
  t.lastNow = num(now); t.running = Boolean(running);
  return t;
}
export const playMinutes = t => t.playMs / MINUTE_MS;

/** Récompense « or » de la pub 🎁 : un mois de revenus, 10 or minimum (domain/rewards.js, V21). */
export const rewardGold = incomePerTurn => monthGold(incomePerTurn);

/** Ancienne récompense unique (V17.7, or seulement), gardée pour les tests : V21 passe par applyReward (domain/rewards.js). */
export function applyGiftReward(state, nationId, gold, { rewarded }) {
  const n = state?.nations?.[nationId];
  if (!rewarded || !n || n.eliminated || !(gold > 0)) return 0;
  n.treasury = (Number(n.treasury) || 0) + gold;
  return gold;
}

/** L'icône 🎁 est-elle à montrer ? Jamais dans le tutoriel ni partie finie ; disponible aussi pour les Premium (c'est un choix). */
export function giftAvailable(t, { tutorial = false, gameOver = false } = {}) {
  return !tutorial && !gameOver && t.playMs >= t.giftAtMs;
}
/** Minutes de jeu avant la prochaine icône (0 si elle est là). */
export const giftInMs = t => Math.max(0, t.giftAtMs - t.playMs);
/**
 * Pub 🎁 terminée. `rewarded` : vue en entier (récompense versée par l'interface) : l'icône disparaît, la suivante revient
 * 5 à 10 min de jeu plus tard, et le compteur de pub imposée repart de zéro (le joueur qui choisit ses pubs n'en subit
 * pas d'autres). Fermée avant la fin (ou « Plus tard ») : RIEN ne change, l'icône reste disponible (demande de Jack).
 */
export function giftUsed(t, { rewarded }) {
  if (!rewarded) return t;
  t.gifts++;
  t.giftAtMs = t.playMs + giftDelayMs(t.seed, t.gifts);
  if (rewarded) t.lastForcedMs = t.playMs;
  return t;
}

/** V21 : une nouvelle partie commence : il faudra 10 min de jeu (actif) avant la 1re pub imposée (jamais de pub au lancement). */
export function newGameStarted(t) { t.lastForcedMs = t.playMs; return t; }

/**
 * Peut-on imposer une pub maintenant ? Renvoie { ok, reason }. `trigger` : l'action que le joueur vient de toucher (un des
 * FORCED_TRIGGERS ; sinon : 'no-trigger', la pub ne part jamais toute seule). `action` : une décision ou une bataille du
 * joueur est en cours (choix d'une destination, fenêtre de décision, bataille). `refused` : une pub a été refusée pendant ce lancement.
 */
export function forcedAdCheck(t, { trigger = null, premium = false, tutorial = false, refused = false, action = false, gameOver = false } = {}) {
  if (premium) return { ok: false, reason: 'premium' };
  if (tutorial) return { ok: false, reason: 'tutorial' };
  if (refused) return { ok: false, reason: 'refused' };
  if (!FORCED_TRIGGERS.includes(trigger)) return { ok: false, reason: 'no-trigger' };
  if (gameOver) return { ok: false, reason: 'game-over' };
  if (action) return { ok: false, reason: 'action' };
  if (t.playMs - num(t.sessionStartMs) < FORCED_GRACE_MS) return { ok: false, reason: 'grace' };
  if (t.playMs - t.lastForcedMs < FORCED_EVERY_MS) return { ok: false, reason: 'too-soon' };
  return { ok: true, reason: '' };
}
/** Une pub imposée vient d'être montrée (ou tentée : pas de pub disponible = on n'insiste pas avant 10 min). */
export function forcedShown(t) { t.lastForcedMs = t.playMs; t.forced++; return t; }
