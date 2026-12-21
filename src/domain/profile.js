// V12 — Profil du joueur, HORS partie (docs/V12-cahier-des-charges.md, docs/V12-branchements.md).
// Module PUR : aucun DOM, aucun localStorage, aucune horloge. La date du jour (AAAA-MM-JJ, heure locale) est
// toujours FOURNIE par l'interface. Le stockage (clé `frontieres-arken-profil`) est dans
// src/presentation/profile-storage.js.
//
// Contenu : jetons, niveaux d'atouts, missions DE LA PARTIE (V21 : 5 missions par partie, plus journalières),
// Premium (V17.7 : vitesse ×2 + plus de pub imposée), Pack débutant (Premium + 3 jetons), historique des achats
// (simulés en bêta).
//
// RÈGLE D'OR : aucun achat ne donne d'or ni de troupes. Un achat ne peut donner que des JETONS et le PREMIUM (confort :
// vitesse ×2, plus de pub imposée) ; les jetons ne servent qu'aux atouts (pourcentages plafonnés à +10 %).
import { BOOST_KEYS, BOOST_MAX_LEVEL, BOOST_COST_TOKENS, sanitizeLevels } from './boosts.js';
import { emptyPalmares, sanitizePalmares } from './palmares.js';

export const PROFILE_VERSION = 1;
export const PROFILE_EXPORT_PREFIX = 'ARKEN-PROFIL-1:';
// V21 (Jack, 21/12/2026) : 5 missions PAR PARTIE (plus journalières) ; 5/5 = GAME_REWARD_TOKENS jetons, une fois par partie.
export const GAME_MISSION_COUNT = 5;
export const GAME_REWARD_TOKENS = 2;
// V21.0.1 (relecture) : au plus 2 parties récompensées PAR JOUR (date locale du téléphone) = 4 jetons/jour par les missions,
// pour ne pas tuer la vente de jetons. Au-delà, la partie garde ses 5/5 et ses jetons sont versés le lendemain (dès que la
// partie avance à nouveau, ou à l'ouverture de 🎯 Missions / ✦ Atouts).
export const GAME_REWARDS_PER_DAY = 2;
export const DAILY_LIMIT_TEXT = 'Jetons du jour déjà gagnés, reviens demain';
// V21.0.1 : progression gardée pour les 3 dernières parties (alterner deux sauvegardes ne remet plus rien à zéro).
export const KEPT_GAMES = 3;
/** Anciens noms (V12 à V20), gardés pour ne rien casser : mêmes valeurs que les missions de partie. */
export const DAILY_MISSION_COUNT = GAME_MISSION_COUNT;
export const DAILY_REWARD_TOKENS = GAME_REWARD_TOKENS;
export const STARTER_PACK_TOKENS = 3;
/** V14.4 : pub bonus facultative et illimitée (idée validée par Jack le 31/10/2026) — 1 jeton toutes les 3 pubs regardées en entier. */
export const BONUS_ADS_PER_TOKEN = 3;
export const AD_DAY_RATE = 7; // sur 10 : la 5e mission est une publicité (facultative) environ 7 parties sur 10
// V14.4 (Jack, 29/10) : les messages d'explication ne s'affichent que pendant les 2 premières parties du joueur.
export const HINT_GAMES = 2;
/** Profil existant (créé avant la V14.4, sans compteur) : il a déjà joué → plus d'explications. */
export const LEGACY_GAMES_STARTED = HINT_GAMES + 1;

/**
 * Catalogue des achats intégrés. `grants` ne peut contenir QUE `tokens` et `premium` (règle d'or, testé).
 * V17.7 : `premium` (1,99 €, non consommable) = vitesse ×2 + plus de pub imposée ; le Pack débutant (2,99 €) = Premium
 * + 3 jetons ; les anciens acheteurs du Pack (« sans pub ») deviennent Premium (sanitizeProfile).
 */
export const PRODUCTS = Object.freeze([
  Object.freeze({ id: 'premium', label: 'Premium', description: 'Vitesse ×2 + plus aucune pub imposée', oneTime: true, grants: Object.freeze({ premium: true }) }),
  Object.freeze({ id: 'pack_debutant', label: 'Pack débutant', description: 'Premium (vitesse ×2, plus aucune pub imposée) + 3 jetons', oneTime: true, grants: Object.freeze({ tokens: STARTER_PACK_TOKENS, premium: true }) }),
  Object.freeze({ id: 'jetons_1', label: '1 jeton', description: 'Un niveau d’atout', oneTime: false, grants: Object.freeze({ tokens: 1 }) }),
  Object.freeze({ id: 'jetons_5', label: 'Lot de 5 jetons', description: 'Cinq niveaux d’atouts', oneTime: false, grants: Object.freeze({ tokens: 5 }) }),
  Object.freeze({ id: 'jetons_12', label: 'Lot de 12 jetons', description: 'Douze niveaux d’atouts', oneTime: false, grants: Object.freeze({ tokens: 12 }) })
]);
export const ALLOWED_GRANTS = Object.freeze(['tokens', 'premium']);
/** V17.7 : produits qui donnent le Premium. */
export const PREMIUM_PRODUCTS = Object.freeze(PRODUCTS.filter(p => p.grants.premium).map(p => p.id));

export const BOOST_INFO = Object.freeze({
  gold:    { label: 'Or', icon: '◉', text: 'Revenus en or (+1 % par niveau)' },
  recruit: { label: 'Recrutement', icon: '⚔', text: 'Infanterie recrutée (100 → 110 au niveau 10)' },
  build:   { label: 'Construction', icon: '⚒', text: 'Vitesse de construction' },
  fort:    { label: 'Défense', icon: '▣', text: 'Effet de défense des forts' },
  naval:   { label: 'Marine', icon: '⚓', text: 'Puissance des navires de guerre' }
});

/**
 * V21 — Missions possibles, pensées pour une partie en temps réel (~1 h 30, 20 ans de jeu au plus ; partie courte : 7 ans).
 * `metric` = compteur alimenté par le moteur (`missionDeltas`) ; `group` : deux missions du même groupe ne tombent jamais
 * dans la même partie. Le groupe « duree » est TOUJOURS tiré (3 ou 5 ans de jeu, ~18 à 30 min réelles) : on ne peut pas
 * gagner les jetons en relançant des parties de quelques minutes.
 */
export const MISSION_CATALOG = Object.freeze([
  { id: 'annees-3', group: 'duree', metric: 'turns', target: 36, label: 'Tenir 3 ans de jeu' },
  { id: 'annees-5', group: 'duree', metric: 'turns', target: 60, label: 'Tenir 5 ans de jeu' },
  { id: 'infanterie-200', group: 'infanterie', metric: 'infantry', target: 200, label: 'Recruter 200 fantassins' },
  { id: 'infanterie-400', group: 'infanterie', metric: 'infantry', target: 400, label: 'Recruter 400 fantassins' },
  { id: 'cavalerie-25', group: 'cavalerie', metric: 'cavalry', target: 25, label: 'Recruter 25 cavaliers' },
  { id: 'cavalerie-50', group: 'cavalerie', metric: 'cavalry', target: 50, label: 'Recruter 50 cavaliers' },
  { id: 'construire-3', group: 'construire', metric: 'build', target: 3, label: 'Lancer 3 constructions' },
  { id: 'construire-5', group: 'construire', metric: 'build', target: 5, label: 'Lancer 5 constructions' },
  { id: 'conquete-2', group: 'conquete', metric: 'conquer', target: 2, label: 'Conquérir 2 provinces' },
  { id: 'conquete-4', group: 'conquete', metric: 'conquer', target: 4, label: 'Conquérir 4 provinces' },
  { id: 'combat-3', group: 'combat', metric: 'win', target: 3, label: 'Gagner 3 combats' },
  { id: 'combat-6', group: 'combat', metric: 'win', target: 6, label: 'Gagner 6 combats' },
  { id: 'message-2', group: 'message', metric: 'message', target: 2, label: 'Envoyer 2 messages diplomatiques' }
].map(m => Object.freeze(m)));
export const AD_MISSION = Object.freeze({ id: 'publicite', group: 'publicite', metric: 'ad', target: 1, label: 'Regarder 1 pub récompensée 🎁 (facultatif)', ad: true });

const int = n => Math.max(0, Math.floor(Number(n) || 0));
const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const METRICS = ['turns', 'infantry', 'cavalry', 'build', 'conquer', 'win', 'message', 'ad'];

/** FNV-1a 32 bits : hachage stable d'une chaîne. */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** La partie `gameId` a-t-elle une mission publicité ? (≈ 7 parties sur 10, déterministe) */
export const isAdGame = gameId => hashString(`publicite|${gameId}`) % 10 < AD_DAY_RATE;
export const isAdDay = isAdGame; // ancien nom (V12)

/** Les 5 missions de la partie, tirées de façon déterministe à partir de son identifiant (graine de la partie). */
export function gameMissions(gameId) {
  if (!validGameId(gameId)) return [];
  const random = seeded(hashString(`missions|${gameId}`));
  const pool = [...MISSION_CATALOG];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const ad = isAdGame(gameId), want = ad ? GAME_MISSION_COUNT - 1 : GAME_MISSION_COUNT;
  const chosen = [pool.find(m => m.group === 'duree')], groups = new Set(['duree']);
  for (const m of pool) { if (chosen.length >= want) break; if (groups.has(m.group)) continue; groups.add(m.group); chosen.push(m); }
  return ad ? [...chosen, AD_MISSION] : chosen;
}
export const dailyMissions = gameMissions; // ancien nom (V12)
const validGameId = id => typeof id === 'string' && id.length > 0 && id.length <= 80;

const emptyProgress = () => Object.fromEntries(METRICS.map(k => [k, 0]));
const freshDaily = date => ({ date: isDate(date) ? date : null, progress: emptyProgress(), rewarded: false });
const freshGame = id => ({ id: validGameId(id) ? id : null, progress: emptyProgress(), rewarded: false });
const sanitizeGame = g => g && typeof g === 'object' ? {
  id: validGameId(g.id) ? g.id : null,
  progress: Object.fromEntries(METRICS.map(k => [k, int(g.progress?.[k])])),
  rewarded: Boolean(g.rewarded)
} : freshGame(null);
/** Date LOCALE AAAA-MM-JJ (même règle que todayLocal, presentation/profile-storage.js) : sert au plafond de jetons du jour. */
export function localDay(now = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
const freshRewardDay = () => ({ date: null, count: 0 });
/** V21.0.2 : nombre max d'anciennes parties gardées en tout (les 2 récentes + celles à 5/5 en attente de versement). */
export const MAX_PENDING_GAMES = 10;
/** Les 5 missions de la partie `g` sont-elles réussies ? (lu dans sa propre progression) */
const gameComplete = g => Boolean(g?.id) && gameMissions(g.id).every(m => int(g.progress?.[m.metric]) >= m.target);
/** Partie à 5/5 dont les jetons n'ont pas encore été versés (plafond du jour). */
const isPending = (g, rewardedGames = []) => gameComplete(g) && !g.rewarded && !rewardedGames.includes(g.id);
/** Garde les KEPT_GAMES - 1 plus récentes + les parties en attente de versement (MAX_PENDING_GAMES au plus en tout). */
function keepGames(list, rewardedGames) {
  const recent = new Set(list.slice(-(KEPT_GAMES - 1)));
  return list.filter(g => recent.has(g) || isPending(g, rewardedGames)).slice(-MAX_PENDING_GAMES);
}

export function createProfile() {
  return {
    version: PROFILE_VERSION, tokens: 0, boosts: sanitizeLevels({}), adsRemoved: false, starterPack: false, premium: false,
    purchases: [], daily: freshDaily(null), rewardedDates: [], game: freshGame(null), otherGames: [], rewardedGames: [], rewardDay: freshRewardDay(), earned: { missions: 0, purchases: 0, bonus: 0, victories: 0 }, bonusAds: 0,
    gamesStarted: 0, // V14.4 : vraies parties lancées (le tutoriel ne compte pas)
    palmares: emptyPalmares() // V15.4 : parties finies et titres, jamais dans la sauvegarde de partie
  };
}

/** Nettoie un profil lu (stockage ou import) : tout champ invalide est remplacé, rien ne fait planter le jeu. */
export function sanitizeProfile(raw) {
  const base = createProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const purchases = (Array.isArray(raw.purchases) ? raw.purchases : [])
    .filter(p => p && typeof p === 'object' && PRODUCTS.some(x => x.id === p.productId))
    .map(p => ({ orderId: String(p.orderId || ''), productId: p.productId, date: isDate(p.date) ? p.date : null, test: p.test !== false }))
    .slice(-200);
  const starterPack = Boolean(raw.starterPack) || purchases.some(p => p.productId === 'pack_debutant');
  // V17.7 : Premium = achat Premium ou Pack débutant (anciens acheteurs du Pack « sans pub » compris).
  const premium = raw.premium === true || Boolean(raw.adsRemoved) || starterPack || purchases.some(p => PREMIUM_PRODUCTS.includes(p.productId));
  const daily = raw.daily && typeof raw.daily === 'object' ? {
    date: isDate(raw.daily.date) ? raw.daily.date : null,
    progress: Object.fromEntries(METRICS.map(k => [k, int(raw.daily.progress?.[k])])),
    rewarded: Boolean(raw.daily.rewarded)
  } : base.daily;
  return {
    version: PROFILE_VERSION,
    tokens: Math.min(int(raw.tokens), 100000),
    boosts: sanitizeLevels(raw.boosts),
    adsRemoved: premium, // « plus de pub imposée » : même sens que Premium depuis la V17.7 (gardé pour les anciens profils)
    starterPack,
    premium,
    purchases,
    daily,
    rewardedDates: (Array.isArray(raw.rewardedDates) ? raw.rewardedDates : []).filter(isDate).slice(-90),
    // V21 : missions de la partie en cours (champ absent des anciens profils : rien de perdu, jetons et atouts gardés).
    game: sanitizeGame(raw.game),
    // V21.0.1 : les autres parties récentes (au plus KEPT_GAMES - 1, la plus récente en dernier ; champ absent avant : liste vide).
    // V21.0.2 : une partie à 5/5 pas encore payée (plafond du jour) est gardée en plus, jusqu'à son versement.
    otherGames: keepGames((Array.isArray(raw.otherGames) ? raw.otherGames : []).map(sanitizeGame)
      .filter((g, i, all) => g.id && g.id !== (validGameId(raw.game?.id) ? raw.game.id : null) && all.findIndex(x => x.id === g.id) === i),
      (Array.isArray(raw.rewardedGames) ? raw.rewardedGames : []).filter(validGameId)),
    rewardedGames: (Array.isArray(raw.rewardedGames) ? raw.rewardedGames : []).filter(validGameId).slice(-50),
    // V21.0.1 : parties récompensées aujourd'hui (plafond GAME_REWARDS_PER_DAY ; champ absent avant : compteur à zéro).
    rewardDay: raw.rewardDay && typeof raw.rewardDay === 'object' && isDate(raw.rewardDay.date)
      ? { date: raw.rewardDay.date, count: Math.min(int(raw.rewardDay.count), GAME_REWARDS_PER_DAY) } : freshRewardDay(),
    earned: { missions: int(raw.earned?.missions), purchases: int(raw.earned?.purchases), bonus: int(raw.earned?.bonus), victories: int(raw.earned?.victories) }, // V18.0.1 : jetons de victoire
    bonusAds: Math.min(int(raw.bonusAds), BONUS_ADS_PER_TOKEN - 1),
    // V14.4 : migration sans perte — un profil d'avant la V14.4 (sans compteur) compte comme ayant déjà joué.
    gamesStarted: raw.gamesStarted === undefined ? LEGACY_GAMES_STARTED : Math.min(int(raw.gamesStarted), 1000000),
    palmares: sanitizePalmares(raw.palmares) // V15.4 : un profil ancien repart d'un palmarès vide, sans rien perdre d'autre
  };
}

// --- V14.4 : messages d'explication pendant les 2 premières parties --------------------------------------------
/** Nouvelle VRAIE partie lancée (pas le tutoriel) : +1. Renvoie le numéro de cette partie. */
export function recordGameStarted(profile) {
  profile.gamesStarted = Math.min(int(profile.gamesStarted) + 1, 1000000);
  return profile.gamesStarted;
}
/** Les explications s'affichent-elles ? Oui pendant la 1re et la 2e partie (et avant la toute première). */
export const hintsActive = profile => int(profile?.gamesStarted) <= HINT_GAMES;

export const encodeProfile = profile => JSON.stringify(sanitizeProfile(profile));
/** Décodage tolérant : texte absent ou corrompu → profil neuf (jamais d'exception). */
export function decodeProfile(text) {
  if (typeof text !== 'string' || !text) return createProfile();
  try { return sanitizeProfile(JSON.parse(text)); } catch { return createProfile(); }
}

/** Export « Copier mon profil » : texte collable (préfixe + base64 du JSON). */
export function exportProfile(profile) {
  const json = encodeProfile(profile);
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, 'utf8').toString('base64');
  return PROFILE_EXPORT_PREFIX + b64;
}
/** Import « Restaurer » : { ok, profile } ou { ok:false, error }. */
export function importProfile(text) {
  const raw = String(text || '').trim();
  if (!raw.startsWith(PROFILE_EXPORT_PREFIX)) return { ok: false, error: 'Ce texte n’est pas un profil FRONTIÈRES: ARKEN' };
  try {
    const b64 = raw.slice(PROFILE_EXPORT_PREFIX.length).replace(/\s+/g, '');
    const json = typeof atob === 'function' ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, 'base64').toString('utf8');
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || parsed.version !== PROFILE_VERSION) return { ok: false, error: 'Profil illisible ou d’une autre version' };
    // V17.9 (relecture) : un texte collé ne donne jamais de droits : « premium », « adsRemoved », « starterPack » ET la liste des
    // achats sont ignorés. Seuls les achats confirmés par le magasin comptent (restauration au lancement, store.js) ; ceux du
    // téléphone sont gardés par l'interface (boosts-ui.js).
    return { ok: true, profile: sanitizeProfile({ ...parsed, premium: false, adsRemoved: false, starterPack: false, purchases: [] }) };
  } catch { return { ok: false, error: 'Profil illisible (texte incomplet ?)' }; }
}

// --- Atouts ---------------------------------------------------------------------------------------------------
export const boostCost = () => BOOST_COST_TOKENS; // coût FIXE, quel que soit le niveau
export function canUpgradeBoost(profile, key) {
  if (!BOOST_KEYS.includes(key)) return { ok: false, error: 'Atout inconnu' };
  if ((profile.boosts[key] || 0) >= BOOST_MAX_LEVEL) return { ok: false, error: 'Niveau maximum atteint (+10 %)' };
  if (profile.tokens < BOOST_COST_TOKENS) return { ok: false, error: 'Pas assez de jetons' };
  return { ok: true };
}
/** Place 1 jeton sur un atout : +1 niveau (+1 %). Modifie le profil. */
export function upgradeBoost(profile, key) {
  const check = canUpgradeBoost(profile, key);
  if (!check.ok) return check;
  profile.tokens -= BOOST_COST_TOKENS;
  profile.boosts[key] = (profile.boosts[key] || 0) + 1;
  return { ok: true, level: profile.boosts[key], tokens: profile.tokens };
}

// --- V21 : missions de la partie ------------------------------------------------------------------------------
/**
 * Passe à la partie `gameId`. V21.0.1 : la progression des 3 dernières parties est gardée (`game` = partie en cours,
 * `otherGames` = les 2 précédentes) ; revenir à une partie récente reprend sa progression, une partie inconnue repart de zéro.
 */
export function ensureGame(profile, gameId, date = localDay()) {
  if (!validGameId(gameId)) return profile;
  if (profile.game && profile.game.id === gameId) return profile;
  const others = (Array.isArray(profile.otherGames) ? profile.otherGames : []).filter(g => g && g.id && g.id !== gameId);
  const back = (profile.otherGames || []).find(g => g && g.id === gameId);
  if (profile.game?.id) others.push(profile.game);
  // V21.0.2 : une partie à 5/5 non payée qui sortirait de la liste est payée si le plafond le permet, sinon gardée.
  const recent = new Set(others.slice(-(KEPT_GAMES - 1)));
  for (const g of others) if (!recent.has(g)) payGame(profile, g, date);
  profile.otherGames = keepGames(others, profile.rewardedGames || []);
  profile.game = back ? sanitizeGame(back) : freshGame(gameId);
  return profile;
}
/** Parties déjà récompensées le jour `date` (0 si le compteur date d'un autre jour). */
export const rewardsToday = (profile, date = localDay()) => profile.rewardDay?.date === date ? int(profile.rewardDay.count) : 0;
/** Plafond du jour atteint ? (2 parties récompensées aujourd'hui) */
export const dailyLimitReached = (profile, date = localDay()) => rewardsToday(profile, date) >= GAME_REWARDS_PER_DAY;
export const ensureDay = ensureGame; // ancien nom (V12)

/**
 * État des missions de la partie : [{ ...mission, progress, done }], + résumé. Sans partie : liste vide.
 * `limited` : 5/5 réussies mais jetons pas encore versés car le plafond du jour est atteint (« reviens demain »).
 */
export function missionStatus(profile, gameId, date = localDay()) {
  if (!validGameId(gameId)) return { gameId: null, missions: [], done: 0, total: GAME_MISSION_COUNT, rewarded: false, limited: false };
  ensureGame(profile, gameId, date);
  const list = gameMissions(gameId).map(m => {
    const progress = Math.min(m.target, int(profile.game.progress[m.metric]));
    return { ...m, progress, done: progress >= m.target };
  });
  const done = list.filter(m => m.done).length;
  const rewarded = Boolean(profile.game.rewarded) || profile.rewardedGames.includes(gameId);
  return { gameId, missions: list, done, total: list.length, rewarded, limited: !rewarded && done >= list.length && dailyLimitReached(profile, date) };
}

/**
 * Accorde les jetons de la partie si 5/5, pas déjà accordés pour cette partie, et si le plafond du jour n'est pas atteint
 * (V21.0.1). Renvoie { tokens, limited }.
 */
/** Verse les jetons de la partie `g` (objet de `game` ou `otherGames`) si 5/5, pas déjà payée et plafond du jour respecté. */
function payGame(profile, g, date) {
  if (!isPending(g, profile.rewardedGames || [])) return { tokens: 0, limited: false };
  if (dailyLimitReached(profile, date)) return { tokens: 0, limited: true };
  profile.rewardDay = { date, count: rewardsToday(profile, date) + 1 };
  g.rewarded = true;
  profile.rewardedGames = [...profile.rewardedGames.filter(d => d !== g.id), g.id].slice(-50);
  profile.tokens += GAME_REWARD_TOKENS;
  profile.earned.missions += GAME_REWARD_TOKENS;
  return { tokens: GAME_REWARD_TOKENS, limited: false };
}
function settleGame(profile, gameId, date) {
  ensureGame(profile, gameId, date);
  return payGame(profile, profile.game, date);
}
/** Verse les jetons d'une partie déjà à 5/5 dont le versement attendait le lendemain. Renvoie les jetons. */
export const claimGameReward = (profile, gameId, date = localDay()) => validGameId(gameId) ? settleGame(profile, gameId, date).tokens : 0;
/**
 * V21.0.2 — Verse les jetons de TOUTES les parties gardées (en cours et précédentes) à 5/5 et pas encore payées, dans la
 * limite du plafond du jour, les plus anciennes d'abord. Fonction pure (profil seulement). Renvoie les jetons versés.
 */
export function claimPendingRewards(profile, date = localDay()) {
  let tokens = 0;
  for (const g of [...(profile.otherGames || []), profile.game]) if (g) tokens += payGame(profile, g, date).tokens;
  if (tokens) profile.otherGames = keepGames(profile.otherGames || [], profile.rewardedGames || []);
  return tokens;
}

/**
 * Ajoute des compteurs (deltas par métrique) à la partie et renvoie
 * { completed: [missions qui viennent d'être accomplies], tokens: jetons gagnés, limited: plafond du jour atteint }.
 * `date` : jour local (AAAA-MM-JJ) pour le plafond de GAME_REWARDS_PER_DAY parties récompensées par jour.
 */
export function addMissionProgress(profile, gameId, deltas = {}, date = localDay()) {
  if (!validGameId(gameId)) return { completed: [], tokens: 0, limited: false };
  const before = new Set(missionStatus(profile, gameId, date).missions.filter(m => m.done).map(m => m.id));
  for (const k of METRICS) if (deltas[k]) profile.game.progress[k] = int(profile.game.progress[k]) + int(deltas[k]);
  const after = missionStatus(profile, gameId, date).missions.filter(m => m.done && !before.has(m.id));
  return { completed: after, ...settleGame(profile, gameId, date) };
}

/**
 * V14.4 — Pub bonus regardée EN ENTIER (récompense accordée par la régie). Facultative, sans limite par jour.
 * Renvoie { tokens: jetons gagnés (0 ou 1), progress: pubs vers le prochain jeton (0 à BONUS_ADS_PER_TOKEN-1) }.
 */
export function recordBonusAd(profile) {
  profile.bonusAds = int(profile.bonusAds) + 1;
  if (!profile.earned) profile.earned = { missions: 0, purchases: 0, bonus: 0 };
  let tokens = 0;
  if (profile.bonusAds >= BONUS_ADS_PER_TOKEN) {
    profile.bonusAds = 0; tokens = 1;
    profile.tokens = int(profile.tokens) + 1;
    profile.earned.bonus = int(profile.earned.bonus) + 1;
  }
  return { tokens, progress: profile.bonusAds };
}

/** Publicité récompensée regardée en entier (🎁 ou bouton de la mission) : compte pour la mission publicité de la partie. */
export const recordAdWatched = (profile, gameId, date = localDay()) => addMissionProgress(profile, gameId, { ad: 1 }, date);

/**
 * Compteurs de missions à partir des événements d'un inter-tour (moteur), pour le joueur `nationId`.
 * Fonction pure : n'utilise que des événements déjà produits par le moteur.
 */
export function missionDeltas(events = [], nationId) {
  const d = emptyProgress();
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    switch (e.type) {
      case 'turn-start': case 'month-played': d.turns++; break; // V17.9 : en temps réel, un mois de jeu joué
      case 'production-complete':
        if (e.reward) break; // V21 : fantassins offerts par une 🎁 : ce n'est pas un recrutement
        if (e.nationId === nationId && e.kind === 'unit' && e.productionType === 'infantry') d.infantry += int(e.amount);
        if (e.nationId === nationId && e.kind === 'unit' && e.productionType === 'cavalry') d.cavalry += int(e.amount);
        break;
      case 'project-started': if (e.nationId === nationId && e.kind === 'construction') d.build++; break;
      case 'conquest': if (e.newOwnerId === nationId) { d.conquer++; d.win++; } break;
      case 'battle': if (e.defender === nationId) d.win++; break; // défense tenue
      case 'interception': if (e.attacker === nationId && e.convoyDestroyed) d.win++; break;
      case 'talk': if (e.nationId === nationId && !e.ai) d.message++; break;
      case 'diplomatic-action': if (e.nationId === nationId && !e.viaTalk && !e.proposal && ['alliance', 'war'].includes(e.action)) d.message++; break;
      case 'ceasefire-offer': if (e.nationId === nationId) d.message++; break;
    }
  }
  return d;
}

// --- Achats (simulés en bêta) ---------------------------------------------------------------------------------
export const productById = id => PRODUCTS.find(p => p.id === id) || null;
export function canPurchase(profile, productId) {
  const product = productById(productId);
  if (!product) return { ok: false, error: 'Produit inconnu' };
  if (product.oneTime && profile.purchases.some(p => p.productId === productId)) return { ok: false, error: 'Déjà acheté' };
  // V17.7 : déjà Premium => ni Premium ni Pack (le Pack ne donnerait plus que 3 jetons, plus cher qu'un lot).
  if (product.grants.premium && profile.premium) return { ok: false, error: 'Déjà acheté', alreadyPremium: true };
  return { ok: true, product };
}
/**
 * Applique un achat CONFIRMÉ (par Google Play plus tard, par le bouton « Achat de test » en bêta).
 * Ne donne que des jetons et/ou la suppression des pubs. Idempotent sur `orderId` (restauration Google Play).
 */
export function applyPurchase(profile, { productId, orderId, date = null, test = true }) {
  if (orderId && profile.purchases.some(p => p.orderId === String(orderId))) return { ok: true, duplicate: true, tokens: 0 };
  const product = productById(productId);
  if (!product) return { ok: false, error: 'Produit inconnu' };
  // Un achat PAYÉ est toujours crédité, même si le joueur est déjà Premium (restauration : Pack payé ailleurs) ;
  // seul un même produit unique déjà enregistré est refusé.
  if (product.oneTime && profile.purchases.some(p => p.productId === productId)) return { ok: false, error: 'Déjà acheté' };
  const { grants } = product;
  profile.purchases.push({ orderId: String(orderId || `${productId}-${profile.purchases.length + 1}`), productId, date: isDate(date) ? date : null, test: Boolean(test) });
  const tokens = int(grants.tokens);
  profile.tokens += tokens;
  profile.earned.purchases += tokens;
  if (grants.premium) { profile.premium = true; profile.adsRemoved = true; }
  if (productId === 'pack_debutant') profile.starterPack = true;
  return { ok: true, tokens, premium: Boolean(grants.premium), adsRemoved: Boolean(grants.premium) };
}
