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
import { allianceVictoryText, goalShort, soloVictoryText, timeLimitText } from '../domain/victory-texts.js';
import { RULES } from '../domain/constants.js';
import { createRealtimeGame } from '../domain/realtime/create.js';
import { landTravelDays } from '../domain/realtime/marches.js';
import { foodOf } from '../domain/realtime/food.js';
import { fortReductionPct } from '../domain/combat.js';
import { SAVE_KEY } from './guide-input.js';

export const TUTO_SAVE_KEY = 'frontieres-arken-tutoriel-save';
export const TUTO_OFFER_KEY = 'frontieres-arken-tutoriel-propose';
export const TUTO_SEED = 'tutoriel-v17-9';
/** Version du scénario : une partie de tutoriel d'une autre version (tour par tour V14.3) n'est jamais reprise. */
// V17.17 : obligatoire au premier lancement, mis à jour (un port par nation relié à toutes, itinéraire, issue probable,
// attaque commune et point de rassemblement ⚑, « Attention, troupes détectées », vitesse, capitales à l'intérieur des terres).
// Règle (Jack, 30/11/2026) : CHAQUE NOUVELLE VERSION MET LE TUTORIEL À JOUR — et monte TUTO_VERSION.
export const TUTO_VERSION = 198; // V18.5 : étape « ferme » (chaque soldat mange, fermes indispensables). // V18.3 : tutoriel jouable en 4 chapitres (missions, bulles courtes « quoi + pourquoi », lecture → bulles contextuelles). V18.2 : « Alertes et journal ». V18.1 / V18 : « Deux cartes ». V17.20 : 20 ans, victoire en alliance ; V17.19 : « Rompre une alliance »
export const TUTO_NATION = 'valmorne';
/** Seule nation dirigée par l'IA : le futur allié (il répond vraiment à la proposition, à sa prochaine décision). */
export const TUTO_ALLY = 'roc-epine';
/** Nation qui occupe Haut-Bois (province attaquée) et Glacenoire (but du convoi ; V17.15 : seul port d'Oroël). Passive : elle ne donne aucun ordre. */
export const TUTO_RIVAL = 'oroel';
/** Province occupée par la nation rivale, sur l'île du joueur : la bataille du tutoriel. Garnison réglée (tests) pour que
 *  l'attaque à 50 % tienne 2 assauts et que le renfort parti de Sylvaren rejoigne le 3e. */
export const TUTO_BATTLE = Object.freeze({ province: 'p04', garrison: 90, fort: 1, attackFrom: 'p03', reinforceFrom: 'p02' });
export const TUTO_SEA = Object.freeze({ from: 'p03', to: 'p13' });
export const TUTO_TREASURY = 220;
/** Provinces du joueur qui ont déjà une ferme (niveau 1) : production ≥ consommation au départ. */
export const TUTO_FARMS = Object.freeze(['p01', 'p02', 'p03']);
/** V18.5 : niveau de ces fermes (les troupes mangent plus depuis la V18.5 : niveau 3 pour rester sans famine pendant l'entraînement). */
export const TUTO_FARM_LEVEL = 3;
/** Pendant les étapes « regarder », le temps du tutoriel va à 1 jour par seconde (V17.15 : c'est aussi la vitesse normale). */
export const TUTO_SPEED = 1;

const R = RULES.realtime;
/**
 * Partie d'entraînement en temps réel (1er janvier 2027, en pause) : Valmorne (joueur) ; Roc-Épine dirigé par l'IA
 * (Bâtisseur : il accepte une alliance si la tension reste sous 50 %, même après une guerre ailleurs) ; les trois autres nations restent passives. Réglages : trésor 220 or ;
 * Oroël occupe Haut-Bois (90 fantassins, forteresse 1) ; Sylvaren 120 fantassins ; Branvale : port construit, 3 navires de
 * guerre, 160 fantassins et 10 cavaliers ; une ferme à Valmorne, Sylvaren et Branvale ; un ballon prêt au-dessus de Valmorne.
 */
export function createTutorialState({ map, chapter = 0 }) {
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
  // Une ferme (niveau 3 depuis la V18.5) à Valmorne, Sylvaren et Branvale : vivres positifs au départ, pas de famine
  // pendant l'entraînement (l'étape « famine » l'explique sans la provoquer). Réserve de départ normale.
  for (const id of TUTO_FARMS) s.provinces[id].buildings.farm = TUTO_FARM_LEVEL;
  foodOf(s, TUTO_NATION);
  s.balloons = [{ id: 'b-valmorne-tuto', nationId: TUTO_NATION, over: TUTO_NATION, to: null, legTurns: 0, legDays: 0 }];
  s.events = []; s.chronicle = []; // l'installation du scénario n'apparaît pas au journal
  s.settings.hints = false; // pas de bulles contextuelles par-dessus le tutoriel
  s.tutorialMode = true;
  // V18.3 : rejouer un chapitre précis — même scénario, chaque chapitre est faisable seul (la bataille du chapitre 3 et le port,
  // le ballon et le futur allié du chapitre 4 sont réglés dès le départ).
  const c = Math.max(0, Math.min(TUTORIAL_CHAPTERS.length - 1, Math.floor(Number(chapter) || 0)));
  s.tutorialRun = { step: chapterStart(c), version: TUTO_VERSION, chapter: c };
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
/** Ordre de déplacement du joueur pas encore parti (l'interface l'exécute dans le quart de seconde qui suit). */
const pendingMove = (s, from, to) => (s?.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === mine(s) && (!from || o.fromId === from) && o.toId === to);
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

// V18.3 (Jack, 12/12/2026 : « c'est comme lire un bout de livre avant même de pouvoir jouer ») : QUATRE CHAPITRES COURTS,
// chacun avec une mission. Une bulle = une action + son « pourquoi », au plus 2 phrases courtes, sans liste de chiffres (les
// coûts et durées sont affichés dans les fenêtres du jeu). Les étapes de lecture pure sont devenues des bulles contextuelles
// de la vraie partie (TUTORIAL_TIPS), montrées la première fois que la situation arrive.
// Obligatoire au premier lancement : chapitres 1 à 3. Le chapitre 4 est facultatif, rejouable à tout moment.
export const TUTORIAL_CHAPTERS = Object.freeze([
  { id: 'premiers-pas', title: 'Premiers pas', mission: 'Découvrez votre royaume', required: true },
  { id: 'royaume', title: 'Préparer le royaume', mission: 'Gagnez plus d’or et nourrissez une armée', required: true },
  { id: 'conquete', title: 'Première conquête', mission: 'Prenez Haut-Bois à Oroël', required: true },
  { id: 'mer-allies', title: 'La mer et les alliés', mission: 'Trouvez un allié de l’autre côté de la mer', required: false }
]);
/** Dernier chapitre obligatoire (index) : le finir = tutoriel terminé. */
export const TUTO_LAST_REQUIRED = TUTORIAL_CHAPTERS.findLastIndex(c => c.required);

export const TUTORIAL_STEPS = Object.freeze([
  // Chapitre 1 — Premiers pas
  { id: 'bienvenue', chapter: 0, theme: 'carte', title: 'Bienvenue', on: 'ok', next: 'C’est parti ›', targets: [],
    text: `Vous dirigez Valmorne. ${goalShort()}, en apprenant ici pas à pas, en jouant.` }, // V19.6 : but commun (victory-texts.js)
  { id: 'defiler', chapter: 0, theme: 'carte', title: 'La carte', on: 'pan', targets: [],
    text: 'La carte n’a pas de bord : sortez à droite, vous revenez par la gauche. Deux doigts (ou + / −) pour zoomer.',
    goal: 'Faites glisser la carte du doigt.' },
  { id: 'capitale', chapter: 0, theme: 'carte', title: 'Votre capitale', on: 'select:p01', targets: [P('p01')],
    text: 'Toucher une province ouvre sa fiche : c’est là que vous donnez vos ordres.',
    goal: 'Touchez Valmorne, votre capitale (★).' },
  { id: 'date', chapter: 0, theme: 'temps', title: 'Le temps', on: 'play', targets: ['#rtPlay'],
    text: 'Tout se passe en temps réel, pour toutes les nations à la fois. ▶ fait avancer les jours.',
    goal: 'Touchez ▶ et regardez la date.' },
  { id: 'pause', chapter: 0, theme: 'temps', title: 'La pause', on: 'pause', targets: ['#rtPause'], clock: 'free',
    text: '⏸ arrête le temps : vous réfléchissez et donnez vos ordres tranquillement, ils partent aussitôt.',
    goal: 'Touchez ⏸.' },
  // Chapitre 2 — Préparer le royaume
  { id: 'or-vivres', chapter: 1, theme: 'construire', title: 'Or et vivres', on: 'food', targets: ['#foodStat'],
    text: 'L’or (en haut) paie tout ce que vous faites. Les vivres 🌾 nourrissent vos troupes chaque jour.',
    goal: 'Touchez la case 🌾 VIVRES.' },
  { id: 'banque', chapter: 1, theme: 'construire', title: 'Une banque', on: 'build:bank', targets: BUILD('p01', 'bank'),
    text: 'Une banque rapporte de l’or chaque mois : de quoi payer plus de troupes et de bâtiments.',
    goal: 'Valmorne → « Construire » → Banque → « Confirmer ».' },
  { id: 'ferme', chapter: 1, theme: 'construire', title: 'Une ferme', on: 'build:farm', targets: BUILD('p01', 'farm'),
    text: 'Chaque soldat mange : plus l’armée grandit, plus il faut de fermes. Sans vivres, vos troupes faiblissent et désertent.',
    goal: 'Valmorne → « Construire » → Ferme → « Confirmer ».' },
  { id: 'recruter', chapter: 1, theme: 'construire', title: 'Recruter', on: 'recruit', targets: [CONFIRM, ONCE('[data-lot-plus="infantry"]'), '#confirmRecruit', SHEET('p01', 'recruit'), P('p01')],
    text: 'Des troupes : pour défendre vos provinces et prendre celles des autres. Elles sont prêtes en quelques jours.',
    goal: 'Valmorne → « Recruter » → + (Infanterie) → « Vérifier » → « Confirmer ».' },
  // Chapitre 3 — Première conquête
  { id: 'attaquer', chapter: 2, theme: 'bataille', title: 'Attaquer', on: `move:${TUTO_BATTLE.attackFrom}-${TUTO_BATTLE.province}`, targets: MOVE(TUTO_BATTLE.attackFrom, TUTO_BATTLE.province),
    text: 'Oroël occupe Haut-Bois, sur votre île. Envoyer des troupes chez une nation, c’est lui déclarer la guerre.',
    goal: 'Branvale → « Déplacer / Attaquer » → Haut-Bois → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'renfort', chapter: 2, theme: 'bataille', title: 'Un renfort', on: `move:${TUTO_BATTLE.reinforceFrom}-${TUTO_BATTLE.province}`, targets: MOVE(TUTO_BATTLE.reinforceFrom, TUTO_BATTLE.province),
    text: 'Une armée qui arrive pendant une bataille la rejoint au prochain assaut : plus de force pour la gagner.',
    goal: 'Sylvaren → « Déplacer / Attaquer » → Haut-Bois → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'marche', chapter: 2, theme: 'bataille', title: 'En marche', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => Boolean(battleAt(s)) || takenBattle(s) || (!ownMarches(s, TUTO_BATTLE.province).length && !pendingMove(s, null, TUTO_BATTLE.province)),
    text: 'Vos armées marchent vers Haut-Bois. Le chiffre sur leur icône = les jours avant l’arrivée.',
    goal: 'Touchez ▶ jusqu’au premier assaut.' },
  { id: 'bataille', chapter: 2, theme: 'bataille', title: 'La bataille', on: 'battle-open', targets: ['.rt-battle.mine', P(TUTO_BATTLE.province)],
    dynamic: s => battleAt(s) ? null : { text: `Une bataille dure ${R.battle.assaults} assauts au plus. Sa fiche ⚔ montre chaque assaut et le bouton « Retraite ».`, targets: [], on: ['ok'], goal: '', next: 'Suivant ›' },
    text: `Une bataille dure ${R.battle.assaults} assauts au plus. Dans sa fiche, « Retraite » ramène vos troupes si ça tourne mal.`,
    goal: 'Touchez ⚔ sur Haut-Bois.' },
  { id: 'assauts', chapter: 2, theme: 'bataille', title: 'Les assauts', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => !battleAt(s),
    text: 'Dès qu’un assaut vient à bout de la garnison, la province change de main.',
    goal: 'Fermez la fiche (×), puis ▶ jusqu’à la fin de la bataille.' },
  { id: 'issue', chapter: 2, theme: 'bataille', title: 'Fin de la bataille', on: 'ok', next: 'Suivant ›', targets: [P(TUTO_BATTLE.province)],
    dynamic: s => takenBattle(s) ? { text: 'Haut-Bois est à vous ! Ses bâtiments vous appartiennent maintenant.' }
      : { text: 'La défense a tenu : vos survivants rentrent chez vous. Le Journal raconte chaque assaut.' },
    text: '' },
  { id: 'journal', chapter: 2, theme: 'bataille', title: 'Alertes et journal', on: 'journal-closed', targets: ['#journalDialog .primary', '#journalBtn'],
    text: 'De petites notifications en haut annoncent ce qui arrive. Le Journal garde tout, pour relire plus tard.',
    goal: 'Touchez « Journal », puis « Retour à la carte ».' },
  // Chapitre 4 — La mer et les alliés (facultatif)
  { id: 'port', chapter: 3, theme: 'mer', title: 'Le port', on: 'select:p03', targets: [P('p03')],
    text: 'Branvale est votre port, le seul de Valmorne. De là, la mer mène à toutes les nations.',
    goal: 'Touchez Branvale (ancre).' },
  { id: 'mer', chapter: 3, theme: 'mer', title: 'Les convois', on: 'move-sea', targets: [CONFIRM, '#confirmMove', DEST(TUTO_SEA.to), SHEET(TUTO_SEA.from, 'move'), P(TUTO_SEA.from)],
    text: 'Vos troupes embarquent au port et traversent en convoi. Les navires de guerre les protègent.',
    goal: 'Branvale → « Déplacer / Attaquer » → Glacenoire (à l’est) → « Envoyer maintenant » → « Confirmer ».' },
  { id: 'ballon', chapter: 3, theme: 'mer', title: 'Le ballon', on: 'balloon-send', targets: [ONCE('[data-balloon-to]:not(:disabled)'), '[data-balloon].own', P('p01')],
    text: 'Le ballon 🎈 survole une île et montre ses troupes : vous savez ce qui vous attend là-bas.',
    goal: 'Touchez 🎈 sur la carte, puis « Envoyer » vers une nation.' },
  { id: 'diplomatie', chapter: 3, theme: 'diplomatie', title: 'Une alliance', on: `alliance:${TUTO_ALLY}`, targets: [CONFIRM, '[data-diplo="alliance"]:not(:disabled)', SHEET('p05', 'diplo'), P('p05')],
    dynamic: s => alliancePlanned(s) || alliedWithAlly(s) ? { text: 'Proposition déjà envoyée à Roc-Épine.', targets: [], on: ['ok'], goal: '', next: 'Suivant ›' } : null,
    text: 'Un allié ne vous attaque pas, vous laisse passer chez lui et peut venir vous aider.',
    goal: 'Touchez Roc-Épine (île du sud-ouest) → « Diplomatie » → « Proposer une alliance ».' },
  { id: 'reponse', chapter: 3, theme: 'diplomatie', title: 'La réponse', on: [], clock: 'run', targets: ['#rtPlay'],
    until: s => !awaitingAlly(s),
    text: 'Chaque dirigeant répond selon son caractère, en quelques jours.',
    goal: 'Touchez ▶ et attendez la réponse.' },
  { id: 'reponse-lue', chapter: 3, theme: 'diplomatie', title: 'Roc-Épine a répondu', on: 'ok', next: 'Suivant ›', targets: [],
    dynamic: s => alliedWithAlly(s) ? { text: 'Roc-Épine accepte : vous êtes alliés, avec passage libre chez lui, et vous pouvez lui demander de l’aide.' }
      : { text: 'Roc-Épine refuse pour l’instant. Un refus se retient : redemander trop tôt agace.' },
    text: '' },
  { id: 'bravo', chapter: 3, theme: 'fin', title: 'Tutoriel terminé !', on: 'ok', next: 'Terminer', action: 'finish', targets: [],
    text: 'Vous connaissez l’essentiel ; le reste s’apprend en jouant. Les stratégies, c’est à vous de les trouver !' }
]);
/**
 * V18.3 : ce qui sortait du tutoriel (étapes de lecture) — bulles contextuelles de la vraie partie (2 premières parties), montrées
 * UNE fois, la première fois que la situation arrive (tutorial(id,…) dans l'interface).
 */
export const TUTORIAL_TIPS = Object.freeze({
  'construire': { title: 'Construire', text: `Payé tout de suite, livré après sa durée. Forteresse : ses défenseurs reçoivent moins de dégâts (−${fortPct} % au niveau 1) et elle cache vos troupes. Usine : de l’or, les blindés, l’artillerie et le ballon.` },
  'armee-en-route': { title: 'Une armée en route', text: 'Touchée en chemin, une armée peut être rappelée (demi-tour sur place) ou redirigée (🧭) à tout moment. Un seul ordre suffit pour le bout de la carte : elle prend le plus court chemin et repart le jour même de chaque étape.' },
  'famine': { title: 'Famine à venir', text: `Vivres à 0 : famine. Vos troupes font ${100 - Math.round(R.food.famineFireFactor * 100)} % de dégâts en moins et ${R.food.famineDesertPct} % de l’armée déserte chaque jour. Fermes, ou moins de troupes : à vous de voir.` },
  'commune': { title: 'Attaques groupées ⚑', text: 'Avec un allié (« Attaque avec moi ») : point de rassemblement ⚑, il part le même jour que vous. Seul : « ＋ Grouper », touchez vos provinces (Tout ou 50 %), « Destination », puis n’importe quelle province : « Envoyer le groupe ici ? »' },
  'aide-bloquee': { title: 'L’aide reste sur place', text: `Des troupes envoyées en aide chez un allié restent sur place au moins ${R.helpMission.days} jours, plus longtemps si la guerre dure. Si une guerre éclate entre l’invité et l’hôte, elles attaquent sur place : « ⚔ Trahir ».` },
  'rupture': { title: 'Alliance rompue', text: `Les troupes chez l’autre rentrent au bout de ${R.breakGrace.seconds} secondes (⏳ en haut). D’ici là, déclarer la guerre les fait combattre sur place. Méfiance : un allié qui vous « aide » peut être le Traître.` },
  // V19 : les Barbares (super-continent des nouvelles parties).
  'barbares': { title: 'Les Barbares', text: `Les Terres sauvages ne sont à personne : leurs garnisons sont toujours visibles et grossissent chaque année. Prise, une terre sauvage nourrit ${R.food.provinceDaily * R.barbarians.foodFactor} vivres par jour (3 fois une province). Seul ou à plusieurs (＋ Grouper), venez en force. Pour gagner par la conquête, il faudra toutes les soumettre.` },
  // V22 : les Gardiens de l'île mystérieuse (super-carte).
  'gardiens': { title: 'Les Gardiens de l’île', text: `L’île mystérieuse n’est à personne : 3 provinces de Gardiens muets, qui n’attaquent jamais. Faibles au début, ils se renforcent chaque année (garnison, forteresse, banque). On y débarque depuis votre île. Prise, chaque province rapporte une super banque.` },
  'invasion': { title: 'Invasion barbare', text: `Les Barbares frappent la nation qui domine nettement le classement, ${R.barbarians.invasion.noticeDays} jours après le préavis. Renforcez la province visée (🪓 sur la carte) : repoussée, la horde rentre chez elle.` },
  'ile': { title: 'L’île mystérieuse', text: 'Une garnison neutre garde une super banque. Qui la prend gagne aussi un 2e ballon, et son phare 🗼 lui montre toute flotte qui s’approche.' },
  'classement': { title: 'Le classement 🏆', text: `Points : ${R.ranking.province} par province, +${R.ranking.capital} par capitale, et des points pour les troupes, le trésor et les jours sans famine. Mis à jour tous les ${R.ranking.refreshEveryDays} jours.` },
  'fin': { title: 'La fin de la partie', text: `${soloVictoryText()} ${allianceVictoryText()} ${timeLimitText({ playTime: true })}` }, // V19.6
  'cadeau': { title: 'La 🎁', text: `Une 🎁 apparaît parfois à gauche de la carte : une courte pub, si vous voulez, contre un mois de revenus (${R.ads.rewardMinGold} or au moins). Jamais pendant le tutoriel.` }
});
/** Texte d'une étape ou d'une bulle contextuelle (tests, aide). */
export const tutorialText = id => TUTORIAL_STEPS.find(s => s.id === id)?.text || TUTORIAL_TIPS[id]?.text || '';
/** Chapitre de l'étape `index`, première étape d'un chapitre, nombre d'étapes d'un chapitre. */
export const chapterOf = index => TUTORIAL_STEPS[index]?.chapter ?? null;
export const chapterStart = chapter => TUTORIAL_STEPS.findIndex(s => s.chapter === chapter);
export const chapterLength = chapter => TUTORIAL_STEPS.filter(s => s.chapter === chapter).length;
/** L'étape `index` ouvre-t-elle un nouveau chapitre (après un chapitre fini) ? → écran « Chapitre terminé » avant elle. */
export const startsNewChapter = index => index > 0 && index < TUTORIAL_STEPS.length && chapterOf(index) !== chapterOf(index - 1);
/** Ordre pédagogique : chaque thème apparaît dans cet ordre, sans retour en arrière. */
export const TUTORIAL_THEMES = Object.freeze(['carte', 'temps', 'construire', 'bataille', 'mer', 'diplomatie', 'fin']);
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
  // V18.3 : « Chapitre 2/4 · 3/4 » au lieu de « Étape 13/41 » ; la mission du chapitre reste affichée.
  const c = step.chapter, n = index - chapterStart(c) + 1, chap = TUTORIAL_CHAPTERS[c];
  const base = { ...step, index, total: TUTORIAL_STEPS.length, on: [].concat(step.on), chapterTitle: chap.title, mission: chap.mission,
    progress: `Chapitre ${c + 1}/${TUTORIAL_CHAPTERS.length} · ${n}/${chapterLength(c)}` };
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
