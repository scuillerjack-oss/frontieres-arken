// V15.4 — Palmarès et titres du joueur. Module pur (ni DOM, ni horloge, ni hasard). Tout vit dans le PROFIL, jamais dans la
// sauvegarde de partie. Les titres sont des souvenirs : rien ici n'est lu par le moteur, ils ne changent rien au jeu.
//
// Une partie est reconnue par sa graine (`arken-` + instant de création, unique), déjà présente dans les sauvegardes : `counted`
// retient les dernières comptées. Comme il n'existe qu'une seule sauvegarde à la fois, cette mémoire bornée suffit.
// Sans graine utilisable, la partie n'est pas comptée du tout : mieux vaut un oubli qu'un compte faux.
import { DIFFICULTY_IDS, difficultyOf } from './difficulty.js';
import { DEFAULT_GAME_LENGTH, SHORT_GAME_LENGTH, gameLengthOf, sanitizeGameLength } from './game-length.js';
import { RULES } from './constants.js';

export const COUNTED_MEMORY = 200;
const DEFAULT_SEED = 'arken-v0'; // graine par défaut de createGameState : elle ne désigne aucune partie en particulier
const NATION_IDS = Object.freeze(['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel']);
const int = v => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 1000000) : 0; };
const counts = (raw, ids) => Object.fromEntries(ids.map(id => [id, int(raw?.[id])]));
// V17.8 : en temps réel, la longueur d'une partie est comptée en JOURS (5 479 = 15 ans ; 2 557 = 7 ans, partie courte) :
// ce sont aussi les clés de gamesByLength, distinctes des 80 / 40 tours des anciennes parties.
// V17.20 : 7 305 jours = 20 ans ; 5 479 (15 ans, parties jouées jusqu'à la V17.19) reste une partie complète.
export const FULL_LENGTHS = Object.freeze([DEFAULT_GAME_LENGTH, RULES.realtime.gameDays.normal, RULES.realtime.formerGameDays, RULES.realtime.superMapGameDays.normal]); // V22 : 30 ans (super-carte)
/**
 * V18.0.1 (décision de Jack du 07/12/2026) : une victoire rapporte des jetons d'atout, une seule fois par partie (même mémoire
 * `counted` que le palmarès : rouvrir l'écran de fin ou recharger une partie finie ne redonne rien) ; jamais en tutoriel.
 * Victoire totale (V19.6 : tout le territoire — avant : cinq capitales / dernière nation) : 2 jetons ; victoire en alliance : 1 jeton. Rien en défaite, au chrono
 * ni à la paix générale. Repère : 1 jeton par jour de missions réussies ; une victoire demande une partie entière (~2 h).
 */
export const VICTORY_TOKENS = Object.freeze({ total: 2, alliance: 1 });
export function victoryTokensOf(f) {
  if (!f.won) return 0;
  if (f.reason === 'alliance') return VICTORY_TOKENS.alliance;
  return ['conquest', 'capitals', 'last-nation'].includes(f.reason) ? VICTORY_TOKENS.total : 0;
}
export const isFullLength = length => FULL_LENGTHS.includes(length);

/** Titres : découverts en jouant. Les conditions restent cachées tant que le titre n'est pas obtenu. */
export const TITLES = Object.freeze([
  { id: 'premiere-page', name: 'Première page', text: 'Terminer une partie.', earned: f => true },
  { id: 'premiere-couronne', name: 'Première couronne', text: 'Gagner une partie.', earned: f => f.won },
  { id: 'longue-marche', name: 'Longue marche', text: 'Aller au bout d’une partie complète.', earned: f => f.reason === 'turn-limit' && isFullLength(f.length) },
  { id: 'vif-eclair', name: 'Vif comme l’éclair', text: 'Gagner une partie courte.', earned: f => f.won && !isFullLength(f.length) },
  { id: 'maitre-arken', name: 'Maître d’Arken', text: 'Conquérir Arken : tenir tout le territoire.', earned: f => f.won && ['conquest', 'capitals', 'last-nation'].includes(f.reason) },
  // V17.20 : la victoire en alliance remplace la paix générale pour le joueur (toutes les nations restantes à ses côtés).
  { id: 'paix-arken', name: 'Paix d’Arken', text: 'Finir une partie en paix avec toutes les nations restantes (victoire en alliance ou paix générale).', earned: f => f.reason === 'peace' || f.reason === 'alliance' },
  { id: 'cinq-bannieres', name: 'Cinq bannières', text: 'Gagner avec chacune des cinq nations.', earned: (f, p) => NATION_IDS.every(id => p.winsByNation[id] > 0) },
  { id: 'contre-vents', name: 'Contre vents et marées', text: 'Gagner au niveau Difficile.', earned: f => f.won && f.difficulty === 'difficile' },
  { id: 'seul-contre-tous', name: 'Seul contre tous', text: 'Gagner malgré une coalition formée contre vous.', earned: f => f.won && f.coalitionAgainst },
  { id: 'retour-de-loin', name: 'Retour de loin', text: 'Gagner après avoir perdu sa capitale.', earned: f => f.won && f.lostCapital },
  { id: 'cendres', name: 'Cendres', text: 'Voir sa nation rayée de la carte.', earned: f => f.reason === 'player-eliminated' },
  { id: 'chroniqueur', name: 'Chroniqueur', text: 'Terminer dix parties.', earned: (f, p) => p.games >= 10 }
].map(t => Object.freeze(t)));
export const titleById = id => TITLES.find(t => t.id === id) || null;

export function emptyPalmares() {
  // V17.20 : winsTotal (conquête du monde) et winsAlliance (victoire en alliance) : détail des victoires, au palmarès.
  return { games: 0, wins: 0, winsTotal: 0, winsAlliance: 0, winsByNation: counts({}, NATION_IDS), winsByDifficulty: counts({}, DIFFICULTY_IDS),
    gamesByLength: {}, bestRank: null, fastestWin: null, fastestWinDays: null, bestScore: null, titles: [], counted: [], last: null };
}
/** Palmarès lu (profil ancien sans palmarès, ou abîmé) : tout champ invalide est remplacé, rien ne fait planter le jeu. */
export function sanitizePalmares(raw) {
  const base = emptyPalmares();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const fast = raw.fastestWin, fastDays = raw.fastestWinDays, rank = int(raw.bestRank), last = raw.last;
  return {
    games: int(raw.games), wins: int(raw.wins), winsTotal: int(raw.winsTotal), winsAlliance: int(raw.winsAlliance),
    winsByNation: counts(raw.winsByNation, NATION_IDS), winsByDifficulty: counts(raw.winsByDifficulty, DIFFICULTY_IDS),
    gamesByLength: Object.fromEntries(Object.entries(raw.gamesByLength && typeof raw.gamesByLength === 'object' ? raw.gamesByLength : {}).filter(([k]) => /^\d+$/.test(k)).map(([k, v]) => [k, int(v)])),
    bestRank: rank || null,
    fastestWin: fast && int(fast.turn) ? { turn: int(fast.turn), nationId: NATION_IDS.includes(fast.nationId) ? fast.nationId : null, length: int(fast.length) || DEFAULT_GAME_LENGTH } : null,
    // V17.8 : records du temps réel, en jours de jeu (victoire la plus rapide) et en points (meilleur score).
    fastestWinDays: fastDays && int(fastDays.day) ? { day: int(fastDays.day), nationId: NATION_IDS.includes(fastDays.nationId) ? fastDays.nationId : null, length: int(fastDays.length) || RULES.realtime.gameDays.normal } : null,
    bestScore: int(raw.bestScore) || null,
    titles: [...new Set((Array.isArray(raw.titles) ? raw.titles : []).filter(titleById))],
    counted: (Array.isArray(raw.counted) ? raw.counted : []).filter(x => typeof x === 'string' && x).slice(-COUNTED_MEMORY),
    last: last && typeof last.id === 'string' && Array.isArray(last.titles) ? { id: last.id, titles: last.titles.filter(titleById), ...(int(last.tokens) ? { tokens: Math.min(int(last.tokens), VICTORY_TOKENS.total) } : {}) } : null
  };
}
/** Identifiant de la partie, ou null : pas de graine propre à cette partie, donc rien pour la reconnaître. */
export function gameRecordId(state) {
  const seed = state?.seed;
  return typeof seed === 'string' && seed && seed !== DEFAULT_SEED ? seed : null;
}
/** Faits de fin de partie, lus dans l'état (rien n'est écrit dans l'état). */
function factsOf(state) {
  const go = state.gameOver, me = state.playerNationId, marks = Array.isArray(state.story?.marks) ? state.story.marks : [];
  const mine = (go.ranking || []).find(r => r.nationId === me);
  const realtime = state.mode === 'realtime';
  return { won: go.winnerId === me && go.reason !== 'player-eliminated', reason: go.reason, turn: int(go.turn), rank: int(mine?.rank), nationId: me,
    realtime, day: realtime ? int(go.day) : 0, score: realtime && Number.isFinite(mine?.score) ? int(mine.score) : 0,
    difficulty: difficultyOf(state),
    length: realtime ? (Number.isFinite(state.gameDays) && state.gameDays > 0 ? int(state.gameDays) : sanitizeGameLength(state.gameLength) === SHORT_GAME_LENGTH ? RULES.realtime.gameDays.short : RULES.realtime.gameDays.normal) : gameLengthOf(state),
    coalitionAgainst: marks.some(m => m[1] === 'f' && m[2] === me), lostCapital: marks.some(m => m[1] === 'c' && m[3] === me) };
}
/**
 * Compte une partie finie dans le palmarès du profil, une seule fois. Renvoie { counted, titles } : `titles` = titres obtenus
 * par CETTE partie, aussi quand on rouvre l'écran de fin. Ne modifie jamais `state`.
 */
export function recordFinishedGame(profile, state) {
  const none = { counted: false, titles: [], tokens: 0 };
  if (!state?.gameOver || state.tutorialMode || state.controllers?.[state.playerNationId] !== 'human') return none;
  const id = gameRecordId(state);
  if (!id) return none;
  const p = profile.palmares = sanitizePalmares(profile.palmares);
  if (p.counted.includes(id)) return { counted: false, titles: p.last?.id === id ? p.last.titles : [], tokens: p.last?.id === id ? int(p.last.tokens) : 0 };
  const f = factsOf(state);
  p.games = int(p.games + 1);
  p.gamesByLength[f.length] = int((p.gamesByLength[f.length] || 0) + 1);
  if (f.rank && (!p.bestRank || f.rank < p.bestRank)) p.bestRank = f.rank;
  if (f.score && (!p.bestScore || f.score > p.bestScore)) p.bestScore = f.score;
  if (f.won) {
    p.wins = int(p.wins + 1);
    if (f.reason === 'alliance') p.winsAlliance = int(p.winsAlliance + 1);
    else if (['conquest', 'capitals', 'last-nation'].includes(f.reason)) p.winsTotal = int(p.winsTotal + 1);
    if (f.nationId in p.winsByNation) p.winsByNation[f.nationId]++;
    p.winsByDifficulty[f.difficulty]++;
    if (f.realtime) { if (f.day && (!p.fastestWinDays || f.day < p.fastestWinDays.day)) p.fastestWinDays = { day: f.day, nationId: f.nationId, length: f.length }; }
    else if (f.turn && (!p.fastestWin || f.turn < p.fastestWin.turn)) p.fastestWin = { turn: f.turn, nationId: f.nationId, length: f.length };
  }
  const fresh = TITLES.filter(t => !p.titles.includes(t.id) && t.earned(f, p)).map(t => t.id);
  p.titles.push(...fresh);
  p.counted = [...p.counted, id].slice(-COUNTED_MEMORY);
  // V18.0.1 : jetons de victoire (profil, hors sauvegarde de partie), comptés avec la partie.
  const tokens = victoryTokensOf(f);
  if (tokens) {
    profile.tokens = Math.min(100000, int(profile.tokens) + tokens);
    profile.earned = { missions: 0, purchases: 0, bonus: 0, ...(profile.earned || {}) };
    profile.earned.victories = int(profile.earned.victories) + tokens;
  }
  p.last = { id, titles: fresh, ...(tokens ? { tokens } : {}) };
  return { counted: true, titles: fresh, tokens };
}
