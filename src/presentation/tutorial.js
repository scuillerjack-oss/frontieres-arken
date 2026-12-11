// V17.9 — Tutoriel du TEMPS RÉEL, refait de zéro (demande de Jack : le jeu est plus complexe, il faut être précis ;
// rejouable depuis ⚙ et depuis l'accueil ; V17.17 : OBLIGATOIRE au premier lancement). Fonctions pures, sans DOM.
//
// Principe : une PARTIE D'ENTRAÎNEMENT à part, en temps réel, au scénario fixe (graine, forces réglées à l'avance), jouée
// avec le vrai moteur (src/domain/). Chaque étape avance quand le joueur fait VRAIMENT le geste demandé, ou, pour les étapes
// « regarder » (`clock: 'run'`), quand ce qu'on attend est arrivé dans la partie (armée qui avance, bataille finie, réponse).
//  - Le temps est EN PAUSE pendant les explications : l'interface l'arrête à chaque nouvelle étape et ▶ n'est accepté que
//    pendant les étapes « regarder » (et l'étape qui apprend ▶ / ⏸). Il avance alors à 1 jour par seconde (entraînement).
//  - Bulles courtes, une idée par étape, jamais de conseil de stratégie : on dit ce que fait chaque chose, pas quoi faire.
//  - Aucune pub, aucune offre Premium, aucune icône 🎁 pendant le tutoriel (ad-ui.js, realtime-ui.js).
//  - Sauvegarde DISTINCTE : `frontieres-arken-tutoriel-save`. La clé de la vraie partie (SAVE_KEY) n'est jamais lue ni
//    écrite par le tutoriel. Une ancienne partie de tutoriel au tour par tour (V14.3) n'est pas reprise (`TUTO_VERSION`).
//  - Remplace le tutoriel au tour par tour de la V14.3 et le mini tuto de la V13.4.
import { RULES } from '../domain/constants.js';
import { createRealtimeGame } from '../domain/realtime/create.js';
import { landTravelDays } from '../domain/realtime/marches.js';
import { foodOf } from '../domain/realtime/food.js';
import { fortReductionPct } from '../domain/combat.js';
import { MYSTERY_ISLAND_ID } from '../domain/mystery-island.js';
import { SAVE_KEY } from './guide-input.js';

export const TUTO_SAVE_KEY = 'frontieres-arken-tutoriel-save';
export const TUTO_OFFER_KEY = 'frontieres-arken-tutoriel-propose';
export const TUTO_SEED = 'tutoriel-v17-9';
/** Version du scénario : une partie de tutoriel d'une autre version (tour par tour V14.3) n'est jamais reprise. */
// V17.17 : obligatoire au premier lancement, mis à jour (un port par nation relié à toutes, itinéraire, issue probable,
// attaque commune et point de rassemblement ⚑, « Attention, troupes détectées », vitesse, capitales à l'intérieur des terres).
// Règle (Jack, 30/11/2026) : CHAQUE NOUVELLE VERSION MET LE TUTORIEL À JOUR — et monte TUTO_VERSION.
export const TUTO_VERSION = 196; // V18.2 : étape « Alertes et journal » (notifications compactes, combat en chemin). V18.1 : étape « Deux cartes » (deux ou trois voisines, bonus de position). V18 : étape « Deux cartes » (super-continent), après la fusion de la V17.20. V17.20 : parties de 20 ans (≈ 2 h), victoire en alliance ; V17.19 : étape « Rompre une alliance », niveaux
export const TUTO_NATION = 'valmorne';
/** Seule nation dirigée par l'IA : le futur allié (il répond vraiment à la proposition, à sa prochaine décision). */
export const TUTO_ALLY = 'roc-epine';
/** Nation qui occupe Haut-Bois (province attaquée) et Glacenoire (but du convoi ; V17.15 : seul port d'Oroël). Passive : elle ne donne aucun ordre. */
export const TUTO_RIVAL = 'oroel';
/** Province occupée par la nation rivale, sur l'île du joueur : la bataille du tutoriel. Garnison réglée (tests) pour que
 *  l'attaque à 50 % tienne 2 assauts et que le renfort parti de Sylvaren rejoigne le 3e. */
export const TUTO_BATTLE = Object.freeze({ province: 'p04', garrison: 90, fort: 1, attackFrom: 'p03', reinforceFrom: 'p02' });
/** Armée qu'on envoie puis qu'on rappelle. */
export const TUTO_MARCH = Object.freeze({ from: 'p01', to: 'p02', watchDays: 4 });
export const TUTO_SEA = Object.freeze({ from: 'p03', to: 'p13' });
export const TUTO_TREASURY = 220;
/** Provinces du joueur qui ont déjà une ferme (niveau 1) : production ≥ consommation au départ. */
export const TUTO_FARMS = Object.freeze(['p01', 'p02', 'p03']);
/** Pendant les étapes « regarder », le temps du tutoriel va à 1 jour par seconde (V17.15 : c'est aussi la vitesse normale). */
export const TUTO_SPEED = 1;

const R = RULES.realtime, D = R.durations, B = RULES.buildings, U = RULES.units;
const perMonth = n => `${String(n).replace('.', ',')} or / mois`;
/** « 1 jour par seconde », « 2 jours par seconde »… (vitesse lue dans les règles). */
const dayPace = ms => { const n = 1000 / ms; return n >= 1 ? `${String(n).replace('.', ',')} jour${n >= 2 ? 's' : ''} par seconde` : `1 jour toutes les ${ms / 1000} secondes`; };
/**
 * Partie d'entraînement en temps réel (1er janvier 2027, en pause) : Valmorne (joueur) ; Roc-Épine dirigé par l'IA
 * (Bâtisseur : il accepte une alliance si la tension reste sous 50 %, même après une guerre ailleurs) ; les trois autres nations restent passives. Réglages : trésor 220 or ;
 * Oroël occupe Haut-Bois (90 fantassins, forteresse 1) ; Sylvaren 120 fantassins ; Branvale : port construit, 3 navires de
 * guerre, 160 fantassins et 10 cavaliers ; une ferme à Valmorne, Sylvaren et Branvale ; un ballon prêt au-dessus de Valmorne.
 */
export function createTutorialState({ map }) {
  const s = createRealtimeGame({ map, playerNationId: TUTO_NATION, seed: TUTO_SEED });
  for (const id of Object.keys(s.nations)) s.controllers[id] = id === TUTO_NATION ? 'human' : id === TUTO_ALLY ? 'ai' : 'human';
  // Caractère du futur allié fixé (chaque étape doit être réalisable) ; il reste caché au joueur.
  s.leaders = { ...s.leaders, [TUTO_ALLY]: { ...(s.leaders?.[TUTO_ALLY] || {}), archetype: 'batisseur', revealed: false } };
  s.ai.traits = { ...(s.ai.traits || {}), [TUTO_ALLY]: 'fidele' };
  s.nations[TUTO_NATION].treasury = TUTO_TREASURY;
  const hb = s.provinces[TUTO_BATTLE.province];
  hb.ownerId = TUTO_RIVAL; hb.units = { infantry: TUTO_BATTLE.garrison, cavalry: 0, armor: 0, artillery: 0 }; hb.buildings.fort = TUTO_BATTLE.fort;
  s.provinces.p02.units.infantry = 120;
  const br = s.provinces.p03; br.buildings.port = 1; br.warships = 3; br.units.infantry = 160; br.units.cavalry = 10;
  // Une ferme (niveau 1) à Valmorne, Sylvaren et Branvale : vivres légèrement positifs au départ (+4,75 / jour), pas de famine
  // pendant l'entraînement (l'étape « famine » l'explique sans la provoquer). Réserve de départ normale.
  for (const id of TUTO_FARMS) s.provinces[id].buildings.farm = 1;
  foodOf(s, TUTO_NATION);
  s.balloons = [{ id: 'b-valmorne-tuto', nationId: TUTO_NATION, over: TUTO_NATION, to: null, legTurns: 0, legDays: 0 }];
  s.events = []; s.chronicle = []; // l'installation du scénario n'apparaît pas au journal
  s.settings.hints = false; // pas de bulles contextuelles par-dessus le tutoriel
  s.tutorialMode = true;
  s.tutorialRun = { step: 0, version: TUTO_VERSION };
  return s;
}
export const isTutorial = state => Boolean(state?.tutorialMode);
/** Partie de tutoriel du temps réel, de cette version (une ancienne au tour par tour ne se reprend pas). */
export const isCurrentTutorial = state => isTutorial(state) && state.mode === 'realtime' && state.tutorialRun?.version === TUTO_VERSION;
/** Clé de sauvegarde à utiliser pour cette partie : jamais celle de la vraie partie pour le tutoriel. */
export const saveKeyFor = state => isTutorial(state) ? TUTO_SAVE_KEY : SAVE_KEY;

// --- Stockage (tolérant : navigation privée, stockage plein) ------------------------------------------------------
const safeGet = (storage, key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
const safeSet = (storage, key, value) => { try { storage?.setItem(key, value); return true; } catch { return false; } };
const safeDel = (storage, key) => { try { storage?.removeItem(key); } catch { /* stockage indisponible */ } };
/** Écrit la partie sous SA clé (tutoriel ou vraie partie). `encode` = encodeSave. */
export function storeGame(state, encode, storage = globalThis.localStorage) { return state ? safeSet(storage, saveKeyFor(state), encode(state)) : false; }
/** Partie de tutoriel en cours (ou null). `decode` = texte → partie (decodeRealtimeSave(...).state). */
export function loadTutorial(decode, storage = globalThis.localStorage) {
  const raw = safeGet(storage, TUTO_SAVE_KEY);
  if (!raw) return null;
  try { const s = decode(raw); return isCurrentTutorial(s) ? s : null; } catch { return null; }
}
export const clearTutorial = (storage = globalThis.localStorage) => safeDel(storage, TUTO_SAVE_KEY);
/** Déjà proposé (ou imposé) au moins une fois sur cet appareil. */
export const tutorialOffered = (storage = globalThis.localStorage) => safeGet(storage, TUTO_OFFER_KEY) !== null;
export const markTutorialOffered = (storage = globalThis.localStorage, value = 'propose') => safeSet(storage, TUTO_OFFER_KEY, value);
export const tutorialCompleted = (storage = globalThis.localStorage) => safeGet(storage, TUTO_OFFER_KEY) === 'termine';
/**
 * V17.17 (Jack : « OBLIGATOIRE au premier lancement ») : premier lancement = tutoriel jamais proposé ET aucune vraie partie
 * sauvegardée. Le tutoriel démarre alors tout seul, et reste obligatoire (valeur 'obligatoire') jusqu'à ce qu'il soit
 * terminé : « Nouvelle partie » le reprend. Un joueur qui a déjà une partie (ancienne version) n'est pas bloqué.
 */
export const TUTO_REQUIRED = 'obligatoire';
export const tutorialRequired = (storage = globalThis.localStorage, hasRealGame = false) => {
  const v = safeGet(storage, TUTO_OFFER_KEY);
  return v === TUTO_REQUIRED || (v === null && !hasRealGame);
};
/** V17.17 : version du tutoriel terminée sur cet appareil (une version plus récente est signalée « mis à jour » sur l'accueil). */
export const TUTO_DONE_VERSION_KEY = 'frontieres-arken-tutoriel-version';
export const markTutorialDoneVersion = (storage = globalThis.localStorage) => safeSet(storage, TUTO_DONE_VERSION_KEY, String(TUTO_VERSION));
export const tutorialUpdatedSinceDone = (storage = globalThis.localStorage) => tutorialCompleted(storage) && Number(safeGet(storage, TUTO_DONE_VERSION_KEY) || 0) < TUTO_VERSION;

// --- Ce qu'on lit dans la partie (jamais supposé) ------------------------------------------------------------------
const mine = s => s?.playerNationId;
const ownMarches = (s, toId) => (s?.marches || []).filter(m => m.nationId === mine(s) && !m.returning && (!toId || m.toId === toId));
const watchedMarch = s => ownMarches(s, TUTO_MARCH.to).find(m => m.fromId === TUTO_MARCH.from) || null;
/** Ordre de déplacement du joueur pas encore parti (l'interface l'exécute dans le quart de seconde qui suit). */
const pendingMove = (s, from, to) => (s?.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === mine(s) && (!from || o.fromId === from) && o.toId === to);
/** L'armée de l'étape « rappel » : encore en route, ou déjà rappelée (elle rentre). */
const recalledOrWatched = s => watchedMarch(s) || pendingMove(s, TUTO_MARCH.from, TUTO_MARCH.to) || (s?.marches || []).find(m => m.nationId === mine(s) && m.returning && m.recalled && m.toId === TUTO_MARCH.from) || null;
/** V17.18 : une armée (ou un convoi) du joueur encore en mouvement, que l'on peut rediriger. */
const ownMoving = s => [...(s?.marches || []), ...(s?.transports || [])].some(x => x.nationId === mine(s));
const battleAt = (s, id = TUTO_BATTLE.province) => (s?.battles || []).find(b => b.provinceId === id) || null;
const takenBattle = s => s?.provinces?.[TUTO_BATTLE.province]?.ownerId === mine(s);
const awaitingAlly = s => (s?.orders || []).some(o => o.kind === 'diplomacy' && o.nationId === mine(s) && o.target === TUTO_ALLY && ['pending', 'awaiting'].includes(o.status));
const alliedWithAlly = s => (s?.diplomacy?.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(mine(s)) && t.parties.includes(TUTO_ALLY));
const alliancePlanned = s => (s?.orders || []).some(o => o.kind === 'diplomacy' && o.nationId === mine(s) && o.target === TUTO_ALLY && o.action === 'alliance');
/** Le tutoriel pourrait-il encore montrer la bataille ? (armée en route vers Haut-Bois, ou bataille en cours) */
export const battleComing = s => Boolean(battleAt(s) || ownMarches(s, TUTO_BATTLE.province).length || pendingMove(s, null, TUTO_BATTLE.province));

// --- Étapes ---------------------------------------------------------------------------------------------------------
// `on` : événement(s) de l'interface qui font avancer l'étape (geste réel) ; 'ok' = bouton de la bulle.
// `clock: 'run'` : étape « regarder » — le temps tourne (▶), l'étape avance quand `until(state)` est vrai, puis le temps
//   s'arrête de lui-même. Toutes les autres étapes se jouent EN PAUSE.
// `targets` : ce qu'il faut toucher, du plus précis au plus général : la bulle surligne le PREMIER élément visible.
// `dynamic(state)` : texte, cibles ou événements adaptés à ce qui s'est VRAIMENT passé dans la partie.
// Événements émis par l'interface : pan, select:<province>, play, pause, fast, food, build:<type>, recruit, unit-info,
// move-land, move-sea, move:<de>-<vers>, unit-open, recall, redirect (V17.18), battle-open, journal-closed, diplomacy:<nation>,
// alliance:<nation>, balloon-open, balloon-send, ranking, ok.
const P = id => `[data-id="${id}"]`;
/** Province proposée en vert pendant un déplacement (destination légale). */
const DEST = id => `.province.destination[data-id="${id}"]`;
/** Bouton de la fiche ouverte sur CETTE province (la fiche porte data-province). */
const SHEET = (id, action) => `#provinceSheet[data-province="${id}"] [data-sheet-action="${action}"]`;
const CONFIRM = '#acceptConfirmation';
/** Un bouton déjà touché pendant l'étape reçoit .tuto-done : on surligne alors le suivant. */
const ONCE = sel => `${sel}:not(.tuto-done)`;
const BUILD = (id, type) => [CONFIRM, `[data-build="${type}"]:not(:disabled)`, SHEET(id, 'build'), P(id)];
const MOVE = (from, to) => [CONFIRM, '#confirmMove', DEST(to), SHEET(from, 'move'), P(from)];
const fortPct = fortReductionPct(1);
const attackDays = map => landTravelDays({ infantry: 1 }, map, TUTO_BATTLE.attackFrom, TUTO_BATTLE.province);

export const TUTORIAL_STEPS = Object.freeze([
  // 1. La carte
  { id: 'bienvenue', theme: 'carte', title: 'Bienvenue', on: 'ok', next: 'C’est parti ›', targets: [],
    text: 'Une petite partie d’entraînement, en temps réel. Le temps reste en pause pendant les explications. Votre vraie partie n’est pas touchée. « Quitter » à tout moment.' },
  { id: 'defiler', theme: 'carte', title: 'La carte', on: 'pan', targets: [],
    text: 'Arken : 5 nations sur 5 îles. La carte n’a pas de bord : on sort à droite, on revient par la gauche. Deux doigts (ou + / −) pour zoomer.',
    goal: 'Faites glisser la carte du doigt.' },
  { id: 'capitale', theme: 'carte', title: 'Votre capitale', on: 'select:p01', targets: [P('p01')],
    text: 'Vous êtes Valmorne, au nord-ouest. Comme toutes les capitales, la vôtre est à l’intérieur des terres, à l’abri. Le chiffre au-dessus d’une ville = les PV de ses troupes ; « ? » = inconnu.',
    goal: 'Touchez Valmorne, votre capitale (★).' },
  // 2. Le temps
  { id: 'date', theme: 'temps', title: 'La date et le temps', on: 'play', targets: ['#rtPlay'],
    text: `En bas à droite : la date. ▶ fait avancer le temps : ${dayPace(R.clock.msPerDay)}. ⏩ ×2 est réservé au Premium (${dayPace(R.clock.fastMsPerDay)}).`,
    goal: 'Touchez ▶ et regardez la date.' },
  { id: 'pause', theme: 'temps', title: 'La pause', on: 'pause', targets: ['#rtPause'], clock: 'free',
    text: 'Tout se passe en même temps pour toutes les nations. ⏸ arrête le temps ; en pause, vous pouvez tout faire : les ordres partent aussitôt.',
    goal: 'Touchez ⏸.' },
  { id: 'or-vivres', theme: 'temps', title: 'Or et vivres', on: 'food', targets: ['#foodStat'],
    text: `En haut : le trésor et son gain par mois (${perMonth(R.income.perMonth.province)} par province). 🌾 Vivres : produits par vos provinces, mangés par vos troupes, chaque jour.`,
    goal: 'Touchez la case 🌾 VIVRES.' },
  // 3. Construire
  { id: 'banque', theme: 'construire', title: 'Construire une banque', on: 'build:bank', targets: BUILD('p01', 'bank'),
    text: `Banque : ${B.bank.cost} or, ${D.buildings.bank} jours de chantier, puis +${perMonth(R.income.perMonth.bank)}. Payée tout de suite, le chantier démarre aussitôt.`,
    goal: 'Valmorne → « Construire » → Banque « Vérifier » → « Confirmer ».' },
  { id: 'ferme', theme: 'construire', title: 'La ferme', on: 'build:farm', targets: BUILD('p01', 'farm'),
    text: `Ferme : +${R.food.farmDaily} vivres par jour et par niveau (${R.food.farmMax} niveaux, ${R.food.farmCosts[0]} à ${R.food.farmCosts.at(-1)} or, ${R.food.farmDays} jours chacun).`,
    goal: 'Valmorne → « Construire » → Ferme → « Confirmer ».' },
  { id: 'forteresse', theme: 'construire', title: 'La forteresse', on: 'build:fort', targets: BUILD('p01', 'fort'),
    text: `Forteresse : ses défenseurs reçoivent moins de dégâts (−${fortPct} % au niveau 1, ${D.buildings.fort} jours par niveau). Elle cache aussi vos troupes à l’ennemi.`,
    goal: 'Valmorne → « Construire » → Forteresse → « Confirmer ».' },
  { id: 'usine', theme: 'construire', title: 'L’usine', on: 'build:factory', targets: BUILD('p01', 'factory'),
    text: `Usine : ${B.factory.cost} or, +${perMonth(R.income.perMonth.factory)}. Elle permet de recruter blindés et artillerie, et de construire un ballon.`,
    goal: 'Valmorne → « Construire » → Usine → « Confirmer ».' },
  { id: 'port', theme: 'construire', title: 'Le port', on: 'select:p03', targets: [P('p03')],
    text: `Branvale est votre port (ancre cerclée d’or) : chaque nation en a un seul. De là, la mer mène à TOUTES les nations et à l’île mystérieuse. +${perMonth(R.income.perMonth.port)} et navires de guerre.`,
    goal: 'Touchez Branvale.' },
  // 4. Recruter, envoyer une armée, rappel
  { id: 'recruter', theme: 'armee', title: 'Recruter', on: 'recruit', targets: [CONFIRM, ONCE('[data-lot-plus="infantry"]'), '#confirmRecruit', SHEET('p01', 'recruit'), P('p01')],
    text: `Un lot = ${U.infantry.amount} fantassins, ${U.infantry.cost} or, prêts en ${D.units.infantry} jours. « ⓘ » : PV et dégâts de la troupe.`,
    goal: 'Valmorne → « Recruter » → + (Infanterie) → « Vérifier la commande » → « Confirmer ».' },
  { id: 'envoyer', theme: 'armee', title: 'Envoyer une armée', on: `move:${TUTO_MARCH.from}-${TUTO_MARCH.to}`, targets: MOVE(TUTO_MARCH.from, TUTO_MARCH.to),
    text: 'Les troupes partent tout de suite. Plus la province est loin, plus le trajet est long : avant de confirmer, la fenêtre affiche « Arrivée dans N jours ». Touchez une armée en route : jours restants.',
    goal: 'Valmorne → « Déplacer / Attaquer » → Sylvaren (en vert) → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'avancer', theme: 'armee', title: 'L’armée avance', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => { const m = watchedMarch(s); return m ? s.day - m.startDay >= TUTO_MARCH.watchDays : !pendingMove(s, TUTO_MARCH.from, TUTO_MARCH.to); },
    text: 'L’icône de char avance d’un pas par jour sur sa flèche. Le chiffre = les jours avant l’arrivée.',
    goal: 'Touchez ▶ et regardez-la avancer.' },
  { id: 'rappel', theme: 'armee', title: 'Le rappel', on: 'recall', targets: ['#rtRecall', '.unit-token.own', P(TUTO_MARCH.to)],
    dynamic: s => recalledOrWatched(s) ? null : { text: 'Votre armée est déjà arrivée. « Rappeler » existe tant qu’une armée est en route : elle fait demi-tour sur place.', targets: [], on: ['ok'], goal: '', next: 'Suivant ›' },
    text: 'Une armée en route peut faire demi-tour : le retour dure le temps déjà parcouru.',
    goal: 'Touchez l’armée sur la carte, puis « Rappeler ».' },
  // V17.18 (Jack, 01/12/2026) : une armée en route peut changer de destination à tout moment.
  { id: 'rediriger', theme: 'armee', title: 'Changer de destination', on: 'redirect', targets: [CONFIRM, '.province.destination', '#rtRedirect', '.unit-token.own'],
    dynamic: s => ownMoving(s) ? null : { text: 'Une armée en route (aller, retour, ou convoi en mer) peut changer de destination à tout moment : touchez-la puis « 🧭 Rediriger ». Elle repart de là où elle est ; en mer, le convoi change de cap.', targets: [], on: ['ok'], goal: '', next: 'Suivant ›' },
    text: 'Changement d’idée ? Une armée en route (aller, retour, ou convoi en mer) peut changer de destination à tout moment. Elle repart de là où elle est ; en mer, le convoi change de cap.',
    goal: 'Touchez l’armée → « 🧭 Rediriger » → une province verte → « Confirmer ».' },
  { id: 'itineraire', theme: 'armee', title: 'Aller n’importe où', on: 'ok', next: 'Suivant ›', targets: [],
    text: 'Un seul ordre suffit, même pour le bout de la carte : choisissez une province verte lointaine. L’armée prend le chemin le plus rapide (terre et mer, chez vous ou chez un allié) et repart le jour même de chaque étape.' }, // V17.18.1 : plus d'escale d'un jour depuis la V17.18
  // 5. Une bataille en 3 assauts
  { id: 'attaquer', theme: 'bataille', title: 'Attaquer', on: `move:${TUTO_BATTLE.attackFrom}-${TUTO_BATTLE.province}`, targets: MOVE(TUTO_BATTLE.attackFrom, TUTO_BATTLE.province),
    text: 'Oroël occupe Haut-Bois. Attaquer une nation, c’est lui déclarer la guerre. Avant d’envoyer, la fenêtre montre l’issue probable de l’attaque (si vous voyez la garnison).',
    goal: 'Branvale → « Déplacer / Attaquer » → Haut-Bois → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'renfort', theme: 'bataille', title: 'Un renfort', on: `move:${TUTO_BATTLE.reinforceFrom}-${TUTO_BATTLE.province}`, targets: MOVE(TUTO_BATTLE.reinforceFrom, TUTO_BATTLE.province),
    text: 'Une armée qui arrive pendant une bataille la rejoint au prochain assaut. Sylvaren est plus loin : elle arrivera après.',
    goal: 'Sylvaren → « Déplacer / Attaquer » → Haut-Bois → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'marche', theme: 'bataille', title: 'En marche', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => Boolean(battleAt(s)) || takenBattle(s) || (!ownMarches(s, TUTO_BATTLE.province).length && !pendingMove(s, null, TUTO_BATTLE.province)),
    text: 'Vos armées marchent vers Haut-Bois. Oroël les voit venir : une armée en marche est visible depuis sa province d’arrivée.',
    goal: 'Touchez ▶ jusqu’au premier assaut.' },
  { id: 'bataille', theme: 'bataille', title: 'La bataille', on: 'battle-open', targets: ['.rt-battle.mine', P(TUTO_BATTLE.province)],
    dynamic: s => battleAt(s) ? null : { text: 'Pas de bataille en cours à Haut-Bois. Une bataille dure au plus 3 assauts ; la fiche ⚔ montre chaque assaut et le bouton « Retraite ».', targets: [], on: ['ok'], goal: '', next: 'Suivant ›' },
    text: `Une bataille = ${R.battle.assaults} assauts, un tous les ${R.battle.assaultEveryDays} jours. « Retraite » ramène vos troupes tout de suite. Le défenseur, lui, ne peut pas quitter la province.`,
    goal: 'Touchez ⚔ sur Haut-Bois.' },
  { id: 'assauts', theme: 'bataille', title: 'Les assauts', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => !battleAt(s),
    text: `Après le ${R.battle.assaults}e assaut sans prise, l’attaquant se replie. Prise = la province change de main tout de suite.`,
    goal: 'Fermez la fiche (×), puis touchez ▶ et suivez la bataille jusqu’au bout.' },
  { id: 'issue', theme: 'bataille', title: 'Fin de la bataille', on: 'ok', next: 'Suivant ›', targets: [P(TUTO_BATTLE.province)],
    dynamic: s => takenBattle(s) ? { text: 'Haut-Bois est à vous : la province change de main dès l’assaut gagnant. Ses bâtiments sont gardés ; une production qui y était en cours est perdue (remboursée).' }
      : { text: 'La défense a tenu : vos survivants rentrent par la route. Le Journal garde le récit de chaque assaut.' },
    text: '' },
  { id: 'journal', theme: 'bataille', title: 'Alertes et journal', on: 'journal-closed', targets: ['#journalDialog .primary', '#journalBtn'],
    text: 'De petites notifications en haut à droite annoncent ce qui arrive (attaque, prise, combat en chemin, proposition) sans arrêter le temps ; touchez-en une pour lire le message entier. Le Journal garde tout.',
    goal: 'Touchez « Journal », lisez, puis « Retour à la carte ».' },
  { id: 'famine', theme: 'vivres', title: 'La famine', on: 'ok', next: 'Suivant ›', targets: ['#foodStat'],
    text: `Vivres à 0 : famine. Vos troupes font ${100 - Math.round(R.food.famineFireFactor * 100)} % de dégâts en moins et ${R.food.famineDesertPct} % de l’armée déserte chaque jour. Un bandeau prévient ${R.food.alertDays} jours avant.` },
  // 6. La mer, le ballon
  { id: 'mer', theme: 'mer', title: 'La mer et les convois', on: 'move-sea', targets: [CONFIRM, '#confirmMove', DEST(TUTO_SEA.to), SHEET(TUTO_SEA.from, 'move'), P(TUTO_SEA.from)],
    text: `Depuis votre port, on embarque vers toutes les nations : ${D.sea} jours de mer vers une voisine, ${D.farSea} vers une nation éloignée, ${D.islandSea} vers l’île mystérieuse. Les navires de guerre escortent les convois.`,
    goal: 'Branvale → « Déplacer / Attaquer » → Glacenoire (de l’autre côté de la mer, à l’est) → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'detecte', theme: 'mer', title: 'Troupes détectées en mer', on: 'ok', next: 'Suivant ›', targets: [],
    text: 'Si votre convoi croise en mer celui d’une nation neutre, le jeu se met en pause : « ⚠ Attention, troupes détectées ». Engager le combat = la guerre. Laisser passer : vous ne tirez pas… mais l’autre peut attaquer quand même.' },
  { id: 'ballon', theme: 'mer', title: 'Le ballon d’observation', on: 'balloon-send', targets: [ONCE('[data-balloon-to]:not(:disabled)'), '[data-balloon].own', P('p01')],
    text: `Le ballon 🎈 (usine, ${RULES.balloon.cost} or) vole d’île en île (${D.balloonHop} jours) et montre tout de l’île survolée. La nation survolée peut l’abattre.`,
    goal: 'Touchez 🎈 sur la carte, puis « Envoyer » vers une nation.' },
  // 7. Diplomatie
  { id: 'diplomatie', theme: 'diplomatie', title: 'Proposer une alliance', on: `alliance:${TUTO_ALLY}`, targets: [CONFIRM, '[data-diplo="alliance"]:not(:disabled)', SHEET('p05', 'diplo'), P('p05')],
    dynamic: s => alliancePlanned(s) || alliedWithAlly(s) ? { text: 'Proposition déjà envoyée à Roc-Épine.', targets: [], on: ['ok'], goal: '', next: 'Suivant ›' } : null,
    text: 'Un allié ne vous attaque pas et vous laisse passer chez lui. Il répond selon son caractère, à sa prochaine décision.',
    goal: 'Touchez Roc-Épine (île du sud-ouest) → « Diplomatie » → « Proposer une alliance ».' },
  { id: 'reponse', theme: 'diplomatie', title: 'La réponse', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => !awaitingAlly(s),
    text: `Une IA répond en quelques jours (${R.diplomacy.aiAnswerMaxDays} au plus) : « ⏳ En attente de réponse » d’ici là.`,
    goal: 'Touchez ▶ et attendez la réponse.' },
  { id: 'reponse-lue', theme: 'diplomatie', title: 'Roc-Épine a répondu', on: 'ok', next: 'Suivant ›', targets: [],
    dynamic: s => alliedWithAlly(s) ? { text: 'Roc-Épine accepte : vous êtes alliés. Passage libre chez lui, et vous pouvez lui demander de l’aide (Diplomatie).' }
      : { text: 'Roc-Épine refuse pour l’instant. Un refus se retient : redemander trop tôt agace.' },
    text: '' },
  { id: 'commune', theme: 'diplomatie', title: 'Attaques groupées ⚑', on: 'ok', next: 'Suivant ›', targets: [],
    text: 'Avec un allié (« Attaque avec moi ») : point de rassemblement ⚑, il part le même jour que vous. Seul : « ＋ Grouper » sur vos troupes, touchez-en d’autres, puis la destination : ⚑ toutes le même jour, ou chacune de son côté.' },
  // 8. L'île mystérieuse
  { id: 'aide-bloquee', theme: 'diplomatie', title: 'L’aide reste sur place', on: 'ok', next: 'Suivant ›', targets: [],
    text: `Des troupes envoyées en aide chez un allié (par vous ou par une IA) restent sur place au moins ${R.helpMission.days} jours, plus longtemps si la guerre dure. Si une guerre éclate entre l’invité et l’hôte, elles attaquent sur place : « ⚔ Trahir ».` },
  // V17.19 : rupture d'alliance sans guerre (compte à rebours de ~10 s) et le Traître qui « aide » pour mieux frapper.
  { id: 'rupture', theme: 'diplomatie', title: 'Rompre une alliance', on: 'ok', next: 'Suivant ›', targets: [],
    text: `Alliance rompue sans guerre : les troupes chez l’autre rentrent au bout de ${R.breakGrace.seconds} secondes (⏳ en haut). D’ici là, déclarer la guerre les fait combattre sur place. Méfiance : un allié qui vous « aide » peut être le Traître.` },
  { id: 'ile', theme: 'ile', title: 'L’île mystérieuse', on: `select:${MYSTERY_ISLAND_ID}`, targets: [P(MYSTERY_ISLAND_ID)],
    text: 'Au centre, une garnison neutre garde une super banque. Qui la prend gagne aussi un 2e ballon, et son phare 🗼 lui montre toute flotte qui s’approche de l’île.',
    goal: 'Touchez l’île mystérieuse, au centre.' },
  // 9. Classement, fin de partie, 🎁
  { id: 'classement', theme: 'fin', title: 'Le classement 🏆', on: 'ranking', targets: ['#rankBtn'],
    text: `Points : ${R.ranking.province} par province, +${R.ranking.capital} par capitale, et des points pour les troupes, le trésor et les jours sans famine. Mis à jour tous les ${R.ranking.refreshEveryDays} jours.`,
    goal: 'Touchez 🏆 Classement.' },
  { id: 'fin', theme: 'fin', title: 'La fin de la partie', on: 'ok', next: 'Suivant ›', targets: [],
    // V17.20 : 20 ans au plus, victoire en alliance (cahier V17.20).
    text: `5 capitales tenues (ou seul en jeu) : victoire totale. Plus que vous et vos alliés, sans guerre ${R.end.allianceDays} jours : victoire en alliance, ou continuer. Sinon, au bout de 20 ans (31 décembre 2046, environ 2 h), le classement 🏆 désigne le vainqueur.` },
  // V18 : deuxième carte (le tutoriel se joue toujours sur les îles).
  { id: 'continent', theme: 'fin', title: 'Deux cartes', on: 'ok', next: 'Suivant ›', targets: [],
    text: 'Au menu « Nouvelle partie », choisissez la carte : les îles (comme ici) ou le super-continent, sans port ni navire : toute la guerre s’y fait par la terre. Une nation y a deux ou trois voisines ; une place difficile donne un bonus de position.' },
  { id: 'cadeau', theme: 'fin', title: 'La 🎁', on: 'ok', next: 'Suivant ›', targets: [],
    text: `Dans une vraie partie, une 🎁 apparaît parfois à gauche de la carte : une courte pub, si vous voulez, contre un mois de revenus (${R.ads.rewardMinGold} or au moins). Jamais dans ce tutoriel.` },
  { id: 'bravo', theme: 'fin', title: 'Tutoriel terminé !', on: 'ok', next: 'Terminer', action: 'finish', targets: [],
    text: 'Vous connaissez les règles. Les stratégies, c’est à vous de les trouver ! « Terminer » vous ramène à l’accueil : votre vraie partie vous attend, intacte.' }
]);
/** Ordre pédagogique : chaque thème apparaît dans cet ordre, sans retour en arrière. */
export const TUTORIAL_THEMES = Object.freeze(['carte', 'temps', 'construire', 'armee', 'bataille', 'vivres', 'mer', 'diplomatie', 'ile', 'fin']);
/** Étapes « regarder » (le temps tourne). */
export const isRunStep = index => TUTORIAL_STEPS[index]?.clock === 'run';
/** ▶ est-il accepté à cette étape ? (étapes « regarder », celle qui apprend ▶ et la suivante, qui apprend ⏸) */
export const tutorialAllowsPlay = index => ['run', 'free'].includes(TUTORIAL_STEPS[index]?.clock) || TUTORIAL_STEPS[index]?.on === 'play';
/** Le temps doit-il être arrêté en arrivant sur cette étape ? (toutes, sauf la pause qui suit ▶) */
export const tutorialPausesAt = index => TUTORIAL_STEPS[index]?.clock !== 'free';

/** Étape à afficher : textes, cibles et événements adaptés à ce qui s'est vraiment passé dans la partie. */
export function tutorialStepView(index, state = null) {
  const step = TUTORIAL_STEPS[index];
  if (!step) return null;
  const base = { ...step, index, total: TUTORIAL_STEPS.length, on: [].concat(step.on), progress: `Étape ${index + 1}/${TUTORIAL_STEPS.length}` };
  const extra = state && step.dynamic ? step.dynamic(state) || {} : {};
  return { ...base, ...extra, on: extra.on ? [].concat(extra.on) : base.on };
}
/** Index suivant après l'événement `event` (inchangé s'il ne concerne pas l'étape ; null = tutoriel terminé). */
export function tutorialAdvance(index, event, state = null) {
  const step = TUTORIAL_STEPS[index];
  if (!step) return null;
  // Le geste de l'étape est toujours accepté (même si la partie a changé entre-temps), ainsi que celui de sa variante.
  if (![].concat(step.on).includes(event) && !tutorialStepView(index, state).on.includes(event)) return index;
  return index + 1 < TUTORIAL_STEPS.length ? index + 1 : null;
}
/** Étape « regarder » terminée ? (ce qu'on attendait est arrivé dans la partie) */
export const tutorialWaitDone = (index, state) => Boolean(isRunStep(index) && state && TUTORIAL_STEPS[index].until(state));
/** Conseil (toast) quand le geste est presque le bon, sinon ''. */
export function tutorialHint(index, event) {
  const step = TUTORIAL_STEPS[index];
  if (!step || event === 'ok') return '';
  if (event === 'play' && !tutorialAllowsPlay(index)) return 'Tutoriel : le temps reste en pause pendant cette explication.';
  if (event === 'fast') return 'Dans une vraie partie, ⏩ ×2 est réservé au Premium. Ici, le temps va déjà à 1 jour par seconde.';
  if (/^move:/.test(event) && /^move:/.test([].concat(step.on)[0] || '') && event !== step.on) return 'Ce n’est pas le trajet demandé : regardez l’objectif de la bulle.';
  return '';
}
/** Événement(s) d'un ordre de déplacement confirmé (pour le tutoriel) : type de route, puis trajet exact. */
export function moveEvents({ routeType, fromId, toId }) {
  return [routeType === 'sea' ? 'move-sea' : 'move-land', `move:${fromId}-${toId}`];
}
/** Durée de la marche d'attaque du scénario (affichée dans les tests). */
export const tutorialAttackDays = attackDays;
/** Premier sélecteur dont l'élément est visible (fonction `isVisible(selector)` fournie par l'interface). */
export const firstVisibleTarget = (targets, isVisible) => (targets || []).find(sel => { try { return isVisible(sel); } catch { return false; } }) || null;
/** Bulle en haut ou en bas : jamais sur la cible (centre de la cible dans la moitié basse → bulle en haut). */
export const bubblePlacement = (rect, viewportHeight) => rect && rect.height > 0 && (rect.top + rect.height / 2) > viewportHeight * .5 ? 'top' : 'bottom';
