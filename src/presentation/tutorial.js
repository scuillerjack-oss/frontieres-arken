// V20 — Tutoriel jouable sur SA mini-carte (docs/V20-tutoriel-carte-cahier-des-charges.md, demande de Jack du 15/12/2026 :
// « 90 % des joueurs ne liront pas. Le tutoriel MONTRE : un point s'affiche, le joueur touche le point ; quand il faut aller
// ailleurs, la carte bouge toute seule. C'est presque le tutoriel qui joue. »). Fonctions pures, sans DOM.
//
// Principe (hérité des V17.9 / V18.3, refait) :
//  - Une PARTIE D'ENTRAÎNEMENT à part, sur la mini-carte `arken-tuto` (src/map/arken-tuto-map.js : continent de Valmorne et
//    d'Oroël, bande de Terres sauvages, île de Roc-Épine avec un port), jouée avec le VRAI moteur (src/domain/). Scénario fixe :
//    Oroël et Roc-Épine ne donnent aucun ordre, la garnison attaquée et la terre sauvage sont réglées pour que chaque étape
//    réussisse ; l'alliance est PROPOSÉE par Roc-Épine (le joueur répond Oui) : aucun hasard ne fait échouer le joueur.
//  - Chaque étape = UNE phrase (≤ 15 mots) qui dit quoi toucher, un POINT PULSANT sur l'élément (le premier visible de
//    `targets`, du plus précis au plus général : chaque cible a sa propre phrase), et un ✓ de réussite (`done`, le pourquoi).
//  - Une info utile (durée d'une construction, d'un recrutement) est ENTOURÉE une seule fois (`info`), avec « Suivant ».
//  - La caméra glisse toute seule vers `focus` (provinces) au début de l'étape, puis vers la destination d'un déplacement.
//  - Le temps est EN PAUSE pendant les explications ; les étapes « regarder » (`clock: 'run'`) le font tourner en accéléré
//    (TUTO_SPEED) jusqu'à ce que ce qu'on attend arrive dans la partie, puis il s'arrête.
//  - Aucune pub, aucune offre Premium, aucune 🎁 pendant le tutoriel (ad-ui.js, realtime-ui.js).
//  - Sauvegarde DISTINCTE (`frontieres-arken-tutoriel-save`) ; la vraie partie (SAVE_KEY) n'est jamais lue ni écrite.
// Règle (Jack, 30/11/2026) : CHAQUE NOUVELLE VERSION MET LE TUTORIEL À JOUR — et monte TUTO_VERSION. Règle V20 : chaque
// nouvelle règle du jeu passe par le tutoriel (étape jouable ou bulle de vraie partie), jamais par un pavé de texte.
import { goalShort, soloVictoryText } from '../domain/victory-texts.js';
import { RULES } from '../domain/constants.js';
import { createRealtimeGame } from '../domain/realtime/create.js';
import { foodOf } from '../domain/realtime/food.js';
import { tutoMap } from '../map/arken-tuto-map.js';
import { SAVE_KEY } from './guide-input.js';

export const TUTO_SAVE_KEY = 'frontieres-arken-tutoriel-save';
export const TUTO_OFFER_KEY = 'frontieres-arken-tutoriel-propose';
export const TUTO_SEED = 'tutoriel-v20';
/** Version du scénario : une partie de tutoriel d'une autre version n'est jamais reprise. V20 : mini-carte, 6 chapitres. */
export const TUTO_VERSION = 200; // V20 : tutoriel sur sa mini-carte (point pulsant, caméra qui bouge seule, 6 chapitres). V18.5 : 198. V18.3 : 197.
export const TUTO_NATION = 'valmorne';
/** Futur allié, sur l'île : il propose l'alliance au chapitre 6 (jamais d'ordre de sa part). */
export const TUTO_ALLY = 'roc-epine';
/** Voisin ennemi, sur le continent. Passif : il ne donne aucun ordre. */
export const TUTO_RIVAL = 'oroel';
/** La bataille du chapitre 4 : Gué-du-Loup (Oroël), petite garnison, attaquée depuis Marche-Sud. */
export const TUTO_BATTLE = Object.freeze({ province: 't05', garrison: 70, fort: 0, attackFrom: 't04' });
/** Chapitre 3 : déplacement de Valmorne à Marche-Sud, puis groupe Boisclair + Port-Clair au rendez-vous de Marche-Sud. */
export const TUTO_MOVE = Object.freeze({ from: 't01', to: 't04', group: Object.freeze(['t02', 't03']) });
/** Chapitre 5 : la terre sauvage à soumettre (garnison réglée), voisine de Valmorne et de Boisclair. */
export const TUTO_WILD = Object.freeze({ province: 't10', garrison: 20, other: 't11' });
/** Chapitre 6 : le port de Valmorne et celui de Roc-Épine. */
export const TUTO_SEA = Object.freeze({ from: 't03', to: 't07' });
export const TUTO_TREASURY = 700;
/** Troupes de départ (fantassins) : assez pour chaque geste, à 50 % comme à 100 %. */
export const TUTO_TROOPS = Object.freeze({ t01: 200, t02: 140, t03: 120, t04: 160, t06: 200, t07: 60, t08: 200, t09: 60 });
export const TUTO_FARMS = Object.freeze(['t01', 't02', 't03']);
export const TUTO_FARM_LEVEL = 1; // V20 + V19.5 : vivres à peine positifs au départ (≈ +19 / jour) : une ferme de plus compte vraiment
/** Étapes « regarder » en accéléré : 4 jours par seconde (realtime-clock.js, vitesse réservée au tutoriel). */
export const TUTO_SPEED = 4;
/** Nombre maximal de mots d'une bulle (cahier V20 §2). */
export const TUTO_MAX_WORDS = 15;
export const wordCount = text => String(text || '').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

const R = RULES.realtime;
const NAMES = Object.fromEntries(tutoMap.provinces.map(p => [p.id, p.name]));
const N = id => NAMES[id] || id;

/**
 * Partie d'entraînement (1er janvier 2027, en pause) sur la mini-carte. `chapter` : chapitre de départ (chacun se rejoue seul :
 * tout ce qu'il demande est réglé dès le départ).
 */
export function createTutorialState({ map = tutoMap, chapter = 0 } = {}) {
  const s = createRealtimeGame({ map: tutoMap, playerNationId: TUTO_NATION, seed: TUTO_SEED });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'human'; // personne d'autre ne donne d'ordre
  s.leaders = Object.fromEntries(Object.entries(s.leaders || {}).map(([id, l]) => [id, { ...l, archetype: 'batisseur', revealed: false }]));
  s.nations[TUTO_NATION].treasury = TUTO_TREASURY;
  for (const [id, n] of Object.entries(TUTO_TROOPS)) s.provinces[id].units = { infantry: n, cavalry: 0, armor: 0, artillery: 0 };
  const hb = s.provinces[TUTO_BATTLE.province];
  hb.units = { infantry: TUTO_BATTLE.garrison, cavalry: 0, armor: 0, artillery: 0 }; hb.buildings.fort = TUTO_BATTLE.fort;
  s.provinces[TUTO_WILD.province].units = { infantry: TUTO_WILD.garrison, cavalry: 0, armor: 0, artillery: 0 };
  if (s.barbarians?.lands?.[TUTO_WILD.province]) s.barbarians.lands[TUTO_WILD.province] = { ...s.provinces[TUTO_WILD.province].units };
  const port = s.provinces[TUTO_SEA.from]; port.buildings.port = 1; port.buildings.factory = 1; port.warships = 2;
  s.provinces[TUTO_SEA.to].buildings.port = 1;
  for (const id of TUTO_FARMS) s.provinces[id].buildings.farm = TUTO_FARM_LEVEL;
  foodOf(s, TUTO_NATION);
  s.balloons = [];
  s.events = []; s.chronicle = []; // l'installation du scénario n'apparaît pas au journal
  s.settings.hints = false; // pas de bulles contextuelles par-dessus le tutoriel
  s.tutorialMode = true;
  const c = Math.max(0, Math.min(TUTORIAL_CHAPTERS.length - 1, Math.floor(Number(chapter) || 0)));
  s.tutorialRun = { step: chapterStart(c), version: TUTO_VERSION, chapter: c, infos: [] };
  return s;
}
export const isTutorial = state => Boolean(state?.tutorialMode);
/** Partie de tutoriel de CETTE version (une ancienne, sur la carte des îles, ne se reprend pas). */
export const isCurrentTutorial = state => isTutorial(state) && state.mode === 'realtime' && state.tutorialRun?.version === TUTO_VERSION;
/** Clé de sauvegarde à utiliser pour cette partie : jamais celle de la vraie partie pour le tutoriel. */
export const saveKeyFor = state => isTutorial(state) ? TUTO_SAVE_KEY : SAVE_KEY;

// --- Stockage (tolérant : navigation privée, stockage plein) ------------------------------------------------------
const safeGet = (storage, key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
const safeSet = (storage, key, value) => { try { storage?.setItem(key, value); return true; } catch { return false; } };
const safeDel = (storage, key) => { try { storage?.removeItem(key); } catch { /* stockage indisponible */ } };
export function storeGame(state, encode, storage = globalThis.localStorage) { return state ? safeSet(storage, saveKeyFor(state), encode(state)) : false; }
export function loadTutorial(decode, storage = globalThis.localStorage) {
  const raw = safeGet(storage, TUTO_SAVE_KEY);
  if (!raw) return null;
  try { const s = decode(raw); return isCurrentTutorial(s) ? s : null; } catch { return null; }
}
export const clearTutorial = (storage = globalThis.localStorage) => safeDel(storage, TUTO_SAVE_KEY);
export const tutorialOffered = (storage = globalThis.localStorage) => safeGet(storage, TUTO_OFFER_KEY) !== null;
export const markTutorialOffered = (storage = globalThis.localStorage, value = 'propose') => safeSet(storage, TUTO_OFFER_KEY, value);
export const tutorialCompleted = (storage = globalThis.localStorage) => safeGet(storage, TUTO_OFFER_KEY) === 'termine';
/**
 * Premier lancement (tutoriel jamais proposé ET aucune vraie partie) : le tutoriel démarre tout seul et reste obligatoire
 * ('obligatoire') jusqu'à la fin du chapitre 4. Un joueur qui a fini l'ANCIEN tutoriel ('termine') n'est jamais forcé :
 * l'accueil lui signale « Tutoriel (nouveau) ».
 */
export const TUTO_REQUIRED = 'obligatoire';
export const tutorialRequired = (storage = globalThis.localStorage, hasRealGame = false) => {
  const v = safeGet(storage, TUTO_OFFER_KEY);
  return v === TUTO_REQUIRED || (v === null && !hasRealGame);
};
export const TUTO_DONE_VERSION_KEY = 'frontieres-arken-tutoriel-version';
export const markTutorialDoneVersion = (storage = globalThis.localStorage) => safeSet(storage, TUTO_DONE_VERSION_KEY, String(TUTO_VERSION));
export const tutorialUpdatedSinceDone = (storage = globalThis.localStorage) => tutorialCompleted(storage) && Number(safeGet(storage, TUTO_DONE_VERSION_KEY) || 0) < TUTO_VERSION;

// --- Ce qu'on lit dans la partie (jamais supposé) ------------------------------------------------------------------
const mine = s => s?.playerNationId;
const ownMarches = (s, toId) => (s?.marches || []).filter(m => m.nationId === mine(s) && !m.returning && (!toId || m.toId === toId || m.finalId === toId));
const ownConvoys = (s, toId) => (s?.transports || []).filter(t => t.nationId === mine(s) && !t.returning && (!toId || t.toId === toId));
const pendingTo = (s, to) => (s?.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === mine(s) && (o.toId === to || o.finalId === to));
const battleAt = (s, id = TUTO_BATTLE.province) => (s?.battles || []).find(b => b.provinceId === id) || null;
const ownedBy = (s, id) => s?.provinces?.[id]?.ownerId === mine(s);
const movingTo = (s, id) => Boolean(ownMarches(s, id).length || ownConvoys(s, id).length || pendingTo(s, id));
export const alliedWithAlly = s => (s?.diplomacy?.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(mine(s)) && t.parties.includes(TUTO_ALLY));
/** Le tutoriel pourrait-il encore montrer la bataille ? (armée en route vers Gué-du-Loup, ou bataille en cours) */
export const battleComing = s => Boolean(battleAt(s) || movingTo(s, TUTO_BATTLE.province));
/** Chapitre 6 : Roc-Épine propose l'alliance (une vraie proposition du moteur : Oui / Non, respondToProposal). */
export function proposeTutorialAlliance(s) {
  if (!s || alliedWithAlly(s)) return false;
  s.diplomacy.proposals ||= [];
  if (s.diplomacy.proposals.some(p => p.from === TUTO_ALLY && p.to === mine(s) && p.action === 'alliance')) return false;
  s.diplomacy.proposals.push({ from: TUTO_ALLY, to: mine(s), action: 'alliance', turn: s.turn, day: s.day, talkId: null, amount: 0 });
  return true;
}

/**
 * Action du scénario en arrivant sur l'étape `index` (pure, rejouable sans effet en double) :
 *  - 'battle-garrison' : la garrison de Gué-du-Loup est réglée sur l'armée de Marche-Sud (≈ 85 % de la moitié) — attaquée à
 *    50 %, la bataille dure quelques assauts et se gagne, que le chapitre 3 ait été joué ou non ;
 *  - 'propose-alliance' : Roc-Épine propose l'alliance (proposeTutorialAlliance) ;
 *  - 'sea-troops' : des troupes attendent au port de Port-Clair (le groupe du chapitre 3 a pu le vider).
 */
export function tutorialSetup(index, s) {
  const step = TUTORIAL_STEPS[index];
  if (!step?.setup || !s) return false;
  if (step.setup === 'propose-alliance') return proposeTutorialAlliance(s);
  if (step.setup === 'sea-troops') { // des troupes au port (le groupe du chapitre 3 a pu tout emmener)
    const port = s.provinces[TUTO_SEA.from];
    if (port?.ownerId !== mine(s) || (port.units.infantry || 0) >= TUTO_TROOPS[TUTO_SEA.from] / 2) return false;
    port.units = { ...port.units, infantry: TUTO_TROOPS[TUTO_SEA.from] }; return true;
  }
  if (step.setup === 'battle-garrison') {
    const p = s.provinces[TUTO_BATTLE.province];
    if (!p || p.ownerId !== TUTO_RIVAL || battleComing(s)) return false;
    const army = s.provinces[TUTO_BATTLE.attackFrom]?.units?.infantry || 0;
    p.units = { infantry: Math.max(TUTO_BATTLE.garrison, Math.round(army * .5 * .85)), cavalry: 0, armor: 0, artillery: 0 };
    return true;
  }
  return false;
}

// --- Sélecteurs ---------------------------------------------------------------------------------------------------
// Événements émis par l'interface : select:<province>, play, pause, fast, food, build:<type>, recruit:<province>,
// move:<de>-<vers>, to:<vers>, move-land, move-sea, group:<vers>, battle-open, alliance-yes, ok.
const P = id => `#mapBase [data-id="${id}"]`;
const DEST = id => `#mapBase .province.destination[data-id="${id}"]`;
const SHEET = (id, action) => `#provinceSheet[data-province="${id}"] [data-sheet-action="${action}"]`;
const CONFIRM = '#acceptConfirmation';
/** Un bouton déjà touché pendant l'étape reçoit .tuto-done : on montre alors le suivant. */
const ONCE = sel => `${sel}:not(.tuto-done)`;
const PICK = id => `body:has(#moveBanner[data-group-phase="pick"]) #mapBase .province[data-id="${id}"]:not(.group-member)`;
const GROUP_DEST = id => `body:has(#moveBanner[data-group-phase="dest"]) #mapBase .province.destination[data-id="${id}"]`;
const t = (sel, text, extra = {}) => ({ sel, text, ...extra });
/** V19.4 : la pastille de troupes est touchable — elle ouvre la fiche « Troupes » (PV, attaque, Déplacer, Grouper). */
const TROOPS = id => `#mapWorld .troop-hit[data-troops="${id}"]`;
const TROOP_SHEET = (id, action) => `#provinceSheet[data-province="${id}"][data-view="troops"] [data-troop-action="${action}"]`;
/** Cibles d'un déplacement A → B : la fiche de A, « Déplacer », B en vert, « Envoyer », « Confirmer ». */
const MOVE = (from, to, { dest, send = 'Touchez « Envoyer maintenant ».', confirm = 'Touchez « Confirmer » : l’armée part tout de suite.' } = {}) => [
  t(CONFIRM, confirm), t('#confirmMove', send), t(DEST(to), dest || `Touchez ${N(to)}, en vert.`, { province: to }),
  t(SHEET(from, 'move'), 'Touchez « Déplacer / Attaquer ».'), t(P(from), `Touchez ${N(from)}.`, { province: from })];
const BUILD = (id, type, label) => [
  t(CONFIRM, 'Touchez « Confirmer » : payé tout de suite.'),
  t(`[data-duration="${type}"]`, () => `Durée du chantier : ${R.durations.buildings[type] || R.food.farmDays} jours.`, { info: 'duree-construction' }),
  t(`[data-build="${type}"]:not(:disabled)`, `Touchez « Vérifier » sur la ligne ${label}.`),
  t(SHEET(id, 'build'), 'Touchez « Construire ».'), t(P(id), `Touchez ${N(id)}, votre capitale.`, { province: id })];
const RECRUIT = (id, unit, label, info) => [
  t(CONFIRM, 'Touchez « Confirmer » : la commande part.'),
  ...(info ? [t(`[data-duration="${unit}"]`, () => `Formation : ${R.durations.units[unit]} jours avant d’être prêts.`, { info })] : []),
  t(ONCE(`[data-lot-plus="${unit}"]`), `Touchez + sur la ligne ${label}.`),
  t('#confirmRecruit', 'Touchez « Vérifier la commande ».'),
  t(SHEET(id, 'recruit'), 'Touchez « Recruter ».'), t(P(id), `Touchez ${N(id)}.`, { province: id })];

// --- Chapitres et étapes ------------------------------------------------------------------------------------------
// Chacun dure ~1 minute et se joue seul. Obligatoires au premier lancement : 1 à 4 (de quoi jouer une vraie partie).
export const TUTORIAL_CHAPTERS = Object.freeze([
  { id: 'premiers-pas', title: 'Premiers pas', mission: 'Découvrez votre royaume', required: true },
  { id: 'developper', title: 'Développer', mission: 'Nourrissez et enrichissez le royaume', required: true },
  { id: 'bouger', title: 'Bouger', mission: `Rassemblez votre armée à ${N(TUTO_MOVE.to)}`, required: true },
  { id: 'guerre', title: 'La guerre', mission: `Prenez ${N(TUTO_BATTLE.province)} à Oroël`, required: true },
  { id: 'barbares', title: 'Les Barbares', mission: 'Soumettez une terre sauvage', required: false },
  { id: 'mer-allies', title: 'La mer et les alliés', mission: 'Alliez-vous avec Roc-Épine, puis prenez la mer', required: false }
]);
export const TUTO_LAST_REQUIRED = TUTORIAL_CHAPTERS.findLastIndex(c => c.required);

/**
 * Étape : `text` (≤ 15 mots, quoi faire), `done` (✓ de réussite, le pourquoi), `on` (geste(s) qui la valident), `targets`
 * (du plus précis au plus général : { sel, text?, info?, province? }), `focus` (provinces que la caméra montre en arrivant),
 * `clock` ('run' = regarder, le temps tourne ; 'free' = ▶ déjà lancé), `until(state)` (ce qu'on attend dans la partie),
 * `setup` (action du scénario en arrivant sur l'étape), `dynamic(state)` (variante selon ce qui s'est vraiment passé).
 */
export const TUTORIAL_STEPS = Object.freeze([
  // Chapitre 1 — Premiers pas
  { id: 'bienvenue', chapter: 0, theme: 'carte', title: 'Bienvenue', on: 'ok', next: 'C’est parti ›', targets: [], focus: tutoMap.provinces.map(p => p.id),
    text: `Vous dirigez Valmorne, le royaume vert. ${goalShort()}.` }, // V19.6 : but commun (victory-texts.js)
  { id: 'capitale', chapter: 0, theme: 'carte', title: 'Votre capitale', on: 'select:t01', targets: [t(P('t01'), 'Touchez Valmorne, votre capitale ★.', { province: 't01' })], focus: ['t01'],
    text: 'Touchez Valmorne, votre capitale ★.', done: 'Sa fiche : tous vos ordres partent d’ici.' },
  { id: 'date', chapter: 0, theme: 'temps', title: 'Le temps', on: 'play', targets: [t('#rtPlay')],
    text: 'Touchez ▶ : le temps avance, pour toutes les nations.', done: 'Les jours défilent : regardez la date.' },
  { id: 'pause', chapter: 0, theme: 'temps', title: 'La pause', on: 'pause', targets: [t('#rtPause')], clock: 'free',
    text: 'Touchez ⏸ : le temps s’arrête.', done: 'En pause, vous donnez vos ordres au calme.' },
  { id: 'or', chapter: 0, theme: 'temps', title: 'L’or', on: 'ok', next: 'Suivant ›', targets: [t('#gold', null, { info: 'or' })],
    text: 'Votre or est ici : il paie bâtiments et troupes.' },
  { id: 'vivres', chapter: 0, theme: 'temps', title: 'Les vivres', on: 'food', targets: [t('#foodStat')],
    text: 'Touchez 🌾 : vos vivres nourrissent les soldats chaque jour.', done: 'Sans vivres, les soldats faiblissent et désertent.' },
  // Chapitre 2 — Développer
  { id: 'ferme', chapter: 1, theme: 'construire', title: 'Une ferme', on: 'build:farm', targets: BUILD('t01', 'farm', 'Ferme 🌾'), focus: ['t01'],
    text: 'Construisez une ferme à Valmorne.', done: 'Plus de fermes, plus de soldats nourris.' },
  { id: 'banque', chapter: 1, theme: 'construire', title: 'Une banque', on: 'build:bank', targets: BUILD('t01', 'bank', 'Banque'), focus: ['t01'],
    text: 'Construisez une banque à Valmorne.', done: 'La banque rapportera de l’or chaque mois.' },
  { id: 'recruter', chapter: 1, theme: 'construire', title: 'Recruter', on: 'recruit:t02', targets: RECRUIT('t02', 'infantry', 'Fantassins', 'duree-recrutement'), focus: ['t02'],
    text: `Recrutez des fantassins à ${N('t02')}.`, done: 'Vos troupes défendent vos terres et prennent celles des autres.' },
  // Chapitre 3 — Bouger
  { id: 'deplacer', chapter: 2, theme: 'bouger', title: 'Déplacer', on: `move:${TUTO_MOVE.from}-${TUTO_MOVE.to}`, focus: [TUTO_MOVE.from],
    targets: [...MOVE(TUTO_MOVE.from, TUTO_MOVE.to).slice(0, 3), t(TROOP_SHEET(TUTO_MOVE.from, 'move'), 'Touchez « Déplacer / Attaquer ».'),
      t(TROOPS(TUTO_MOVE.from), 'Touchez la pastille de vos troupes à Valmorne.', { badge: TUTO_MOVE.from })],
    text: `Envoyez des troupes de Valmorne à ${N(TUTO_MOVE.to)}.`, done: 'Vos troupes marchent : le chiffre = jours avant l’arrivée.' },
  { id: 'marche', chapter: 2, theme: 'bouger', title: 'En marche', on: [], clock: 'run', targets: [t('#rtPlay')], focus: [TUTO_MOVE.from, TUTO_MOVE.to],
    until: s => !movingTo(s, TUTO_MOVE.to),
    text: 'Touchez ▶ et regardez votre armée marcher.', done: 'Arrivée ! L’armée protège maintenant cette province.' },
  { id: 'grouper', chapter: 2, theme: 'bouger', title: 'Grouper', on: `group:${TUTO_MOVE.to}`, focus: [...TUTO_MOVE.group, TUTO_MOVE.to],
    targets: [t('#confirmGroup', 'Touchez « Oui, envoyer » : elles arriveront le même jour.'),
      t('[data-gshare="100"]', 'Touchez « Tout » : toutes ses troupes rejoignent le groupe.'),
      t(GROUP_DEST(TUTO_MOVE.to), `Touchez ${N(TUTO_MOVE.to)} : le point de rendez-vous.`, { province: TUTO_MOVE.to }),
      t(PICK(TUTO_MOVE.group[1]), `Touchez ${N(TUTO_MOVE.group[1])} pour l’ajouter au groupe.`, { province: TUTO_MOVE.group[1] }),
      t('#groupNext', 'Touchez « Destination › ».'),
      t(TROOP_SHEET(TUTO_MOVE.group[0], 'group'), 'Touchez « ＋ Grouper ».'),
      t(TROOPS(TUTO_MOVE.group[0]), `Touchez la pastille de vos troupes à ${N(TUTO_MOVE.group[0])}.`, { badge: TUTO_MOVE.group[0] })],
    text: 'Regroupez deux armées au même rendez-vous.', done: 'Deux armées, un seul ordre : elles arrivent ensemble.' },
  { id: 'rendez-vous', chapter: 2, theme: 'bouger', title: 'Le rendez-vous', on: [], clock: 'run', targets: [t('#rtPlay')], focus: [...TUTO_MOVE.group, TUTO_MOVE.to],
    until: s => !movingTo(s, TUTO_MOVE.to),
    text: 'Touchez ▶ : vos armées se retrouvent au rendez-vous.', done: 'Rassemblées, vos armées frappent plus fort.' },
  // Chapitre 4 — La guerre
  { id: 'attaquer', chapter: 3, theme: 'guerre', title: 'Attaquer', setup: 'battle-garrison', on: `move:${TUTO_BATTLE.attackFrom}-${TUTO_BATTLE.province}`, focus: [TUTO_BATTLE.attackFrom, TUTO_BATTLE.province],
    targets: MOVE(TUTO_BATTLE.attackFrom, TUTO_BATTLE.province, { dest: `Touchez ${N(TUTO_BATTLE.province)}, chez Oroël.`, confirm: 'Touchez « Confirmer » : attaquer déclare la guerre.' }),
    text: `Attaquez ${N(TUTO_BATTLE.province)} depuis ${N(TUTO_BATTLE.attackFrom)}.`, done: 'C’est la guerre avec Oroël : vos troupes marchent.' },
  { id: 'marche-guerre', chapter: 3, theme: 'guerre', title: 'En marche', on: [], clock: 'run', targets: [t('#rtPlay')], focus: [TUTO_BATTLE.attackFrom, TUTO_BATTLE.province],
    until: s => Boolean(battleAt(s)) || ownedBy(s, TUTO_BATTLE.province) || !battleComing(s),
    text: 'Touchez ▶ jusqu’à l’arrivée de votre armée.' },
  { id: 'bataille', chapter: 3, theme: 'guerre', title: 'La bataille', on: 'battle-open', focus: [TUTO_BATTLE.province],
    targets: [t('#mapWorld .rt-battle.mine', 'Touchez ⚔ pour suivre la bataille.')],
    dynamic: s => battleAt(s) ? null : { text: 'La bataille est déjà finie.', targets: [], on: ['ok'], next: 'Suivant ›' },
    text: 'Touchez ⚔ pour suivre la bataille.', done: `Une bataille dure ${R.battle.assaults} assauts au plus.` },
  { id: 'assauts', chapter: 3, theme: 'guerre', title: 'Les assauts', on: [], clock: 'run', targets: [t('#rtPlay')], focus: [TUTO_BATTLE.province],
    until: s => !battleAt(s),
    text: 'Fermez la fiche, puis ▶ : regardez les assauts.' },
  { id: 'victoire', chapter: 3, theme: 'guerre', title: 'Fin de la bataille', on: 'ok', next: 'Suivant ›', focus: [TUTO_BATTLE.province],
    targets: [t(P(TUTO_BATTLE.province), null, { info: 'province-prise', province: TUTO_BATTLE.province })],
    dynamic: s => ownedBy(s, TUTO_BATTLE.province) ? { text: `${N(TUTO_BATTLE.province)} est à vous, avec ses bâtiments !` }
      : { text: 'La défense a tenu : vos survivants rentrent. Retentez plus fort.' },
    text: '' },
  // Chapitre 5 — Les Barbares
  { id: 'sauvage', chapter: 4, theme: 'barbares', title: 'Les Barbares', on: `select:${TUTO_WILD.province}`, focus: [TUTO_WILD.province],
    targets: [t(P(TUTO_WILD.province), `Touchez ${N(TUTO_WILD.province)}, une terre des Barbares.`, { province: TUTO_WILD.province })],
    text: `Touchez ${N(TUTO_WILD.province)}, une terre des Barbares.`, done: `Prise, une terre sauvage nourrit ${R.barbarians.foodFactor} fois plus.` },
  { id: 'attaque-barbare', chapter: 4, theme: 'barbares', title: 'Soumettre', on: `to:${TUTO_WILD.province}`, focus: [TUTO_WILD.province],
    targets: [t(CONFIRM, 'Touchez « Confirmer » : vos troupes partent.'), t('#confirmMove', 'Touchez « Envoyer maintenant ».'),
      t(SHEET(TUTO_WILD.province, 'attack'), 'Touchez « ⚔ Attaquer ».'), t(P(TUTO_WILD.province), `Touchez ${N(TUTO_WILD.province)}.`, { province: TUTO_WILD.province })],
    text: `Attaquez ${N(TUTO_WILD.province)}.`, done: 'Les Barbares ne rendent pas visite : à vous d’y aller.' },
  { id: 'soumise', chapter: 4, theme: 'barbares', title: 'L’assaut', on: [], clock: 'run', targets: [t('#rtPlay')], focus: [TUTO_WILD.province],
    until: s => ownedBy(s, TUTO_WILD.province) || (!movingTo(s, TUTO_WILD.province) && !battleAt(s, TUTO_WILD.province)),
    text: 'Touchez ▶ et regardez l’assaut.' },
  { id: 'toutes', chapter: 4, theme: 'barbares', title: 'Toutes les soumettre', on: 'ok', next: 'Suivant ›', focus: [TUTO_WILD.province, TUTO_WILD.other],
    targets: [t(P(TUTO_WILD.other), null, { info: 'barbares-restants', province: TUTO_WILD.other })],
    dynamic: s => ownedBy(s, TUTO_WILD.province) ? null : { text: 'Les Barbares ont tenu : revenez plus nombreux. Toutes doivent tomber.' },
    text: 'Pour gagner, aucune terre barbare ne doit rester.' },
  // Chapitre 6 — La mer et les alliés
  { id: 'alliance', chapter: 5, theme: 'mer', title: 'Une alliance', on: 'alliance-yes', setup: 'propose-alliance', focus: ['t08'],
    until: alliedWithAlly,
    targets: [t('[data-answer-from="roc-epine"][data-accept="1"]', 'Touchez « Oui » : Roc-Épine devient votre allié.'),
      t('#talkBtn', 'Touchez « Échanges » : Roc-Épine vous propose une alliance.')],
    text: 'Roc-Épine vous propose une alliance : ouvrez Échanges, touchez « Oui ».', done: 'Alliés : ni guerre entre vous, et passage libre chez lui.' },
  { id: 'navire', chapter: 5, theme: 'mer', title: 'Un navire', on: `recruit:${TUTO_SEA.from}`, targets: RECRUIT(TUTO_SEA.from, 'warship', 'Navire de guerre', 'duree-navire'), focus: [TUTO_SEA.from],
    text: `Construisez un navire de guerre à ${N(TUTO_SEA.from)}, votre port.`, done: 'Vos navires de guerre protègent vos convois en mer.' },
  { id: 'convoi', chapter: 5, theme: 'mer', title: 'Prendre la mer', setup: 'sea-troops', on: `move:${TUTO_SEA.from}-${TUTO_SEA.to}`, focus: [TUTO_SEA.from, TUTO_SEA.to],
    targets: MOVE(TUTO_SEA.from, TUTO_SEA.to, { dest: `Touchez ${N(TUTO_SEA.to)}, sur l’île de votre allié.`, confirm: 'Touchez « Confirmer » : vos troupes embarquent.' }),
    text: `Envoyez des troupes par la mer jusqu’à ${N(TUTO_SEA.to)}.`, done: 'Le convoi traverse, escorté par vos navires.' },
  { id: 'traversee', chapter: 5, theme: 'mer', title: 'La traversée', on: [], clock: 'run', targets: [t('#rtPlay')], focus: [TUTO_SEA.from, TUTO_SEA.to],
    until: s => !movingTo(s, TUTO_SEA.to),
    text: 'Touchez ▶ et suivez votre convoi ⛵.', done: 'Débarqués : vos troupes défendent votre allié.' },
  { id: 'bravo', chapter: 5, theme: 'fin', title: 'Tutoriel terminé !', on: 'ok', next: 'Terminer', action: 'finish', targets: [],
    text: 'Bravo, vous savez jouer ! À vous la vraie partie.' }
]);

/**
 * Bulles contextuelles de la VRAIE partie (2 premières parties) : une phrase + le point sur l'élément concerné (`target`),
 * montrées UNE fois, la première fois que la situation arrive (tip(id) dans l'interface).
 */
export const TUTORIAL_TIPS = Object.freeze({
  'construire': { title: 'Construire', text: 'Forteresse : vos défenseurs souffrent moins ; usine : de l’or, des blindés et le ballon.', target: '[data-build="fort"]' },
  'armee-en-route': { title: 'Une armée en route', text: 'Une armée en route peut être rappelée ou redirigée (🧭) à tout moment.', target: '#rtRedirect' },
  'famine': { title: 'Famine à venir', text: `À 0 vivres, ${R.food.famineDesertPct} % de l’armée déserte chaque jour : des fermes, vite !`, target: '#foodStat' },
  'commune': { title: 'Attaques groupées ⚑', text: 'Touchez vos provinces, puis « Destination » : tout le groupe arrive le même jour.', target: '#groupNext' },
  'aide-bloquee': { title: 'L’aide reste sur place', text: `Une aide envoyée chez un allié reste au moins ${R.helpMission.days} jours.`, target: null },
  'rupture': { title: 'Alliance rompue', text: `Les troupes chez l’ex-allié rentrent dans ${R.breakGrace.seconds} secondes (⏳ en haut).`, target: null },
  'barbares': { title: 'Les Barbares', text: 'Pour gagner, il faudra toutes les soumettre : revoyez le chapitre 5 du tutoriel 🎓.', target: '#provinceSheet [data-sheet-action="attack"]' },
  // V22 : les Gardiens de l'île mystérieuse (super-carte).
  'gardiens': { title: 'Les Gardiens de l’île', text: 'Muets, ils n’attaquent jamais mais se renforcent chaque année : débarquez tôt, depuis votre île.', target: '#provinceSheet [data-sheet-action="attack"]' },
  'mer': { title: 'La mer', text: 'Depuis votre port, vos troupes prennent la mer : revoyez le chapitre 6 du tutoriel 🎓.', target: '#provinceSheet [data-sheet-action="move"]' },
  'invasion': { title: 'Invasion barbare', text: `Une horde 🪓 frappe la nation en tête ${R.barbarians.invasion.noticeDays} jours après le préavis : renforcez-vous.`, target: null },
  'ile': { title: 'L’île mystérieuse', text: 'Sa garnison neutre garde une super banque, un 2e ballon et un phare 🗼.', target: null },
  'classement': { title: 'Le classement 🏆', text: `Provinces, capitales, troupes et trésor donnent des points, recomptés tous les ${R.ranking.refreshEveryDays} jours.`, target: null },
  'fin': { title: 'La fin de la partie', text: soloVictoryText(), target: null }, // V19.6 : tout le territoire ; alliance et 20 ans dans l'aide « Fin de partie »
  'cadeau': { title: 'La 🎁', text: 'La 🎁 : une pub facultative contre un bonus de votre choix pour cette partie.', target: '#giftBtn' }
});
/** Texte d'une étape ou d'une bulle contextuelle (tests, aide). */
export const tutorialText = id => TUTORIAL_STEPS.find(s => s.id === id)?.text || TUTORIAL_TIPS[id]?.text || '';
export const chapterOf = index => TUTORIAL_STEPS[index]?.chapter ?? null;
export const chapterStart = chapter => TUTORIAL_STEPS.findIndex(s => s.chapter === chapter);
export const chapterLength = chapter => TUTORIAL_STEPS.filter(s => s.chapter === chapter).length;
export const startsNewChapter = index => index > 0 && index < TUTORIAL_STEPS.length && chapterOf(index) !== chapterOf(index - 1);
/** Ordre pédagogique : chaque thème apparaît dans cet ordre, sans retour en arrière. */
export const TUTORIAL_THEMES = Object.freeze(['carte', 'temps', 'construire', 'bouger', 'guerre', 'barbares', 'mer', 'fin']);
export const isRunStep = index => TUTORIAL_STEPS[index]?.clock === 'run';
/** ▶ est-il accepté à cette étape ? (étapes « regarder », celle qui apprend ▶ et celle qui apprend ⏸) */
export const tutorialAllowsPlay = index => ['run', 'free'].includes(TUTORIAL_STEPS[index]?.clock) || TUTORIAL_STEPS[index]?.on === 'play';
export const tutorialPausesAt = index => TUTORIAL_STEPS[index]?.clock !== 'free';
const textOf = (v, state) => typeof v === 'function' ? v(state) : v;

/** Étape à afficher : textes, cibles et événements adaptés à ce qui s'est vraiment passé dans la partie. */
export function tutorialStepView(index, state = null) {
  const step = TUTORIAL_STEPS[index];
  if (!step) return null;
  const c = step.chapter, n = index - chapterStart(c) + 1, chap = TUTORIAL_CHAPTERS[c];
  const base = { ...step, index, total: TUTORIAL_STEPS.length, on: [].concat(step.on), chapterTitle: chap.title, mission: chap.mission,
    progress: `Chapitre ${c + 1}/${TUTORIAL_CHAPTERS.length}`, stepProgress: `${n}/${chapterLength(c)}` };
  const extra = state && step.dynamic ? step.dynamic(state) || {} : {};
  const v = { ...base, ...extra, on: extra.on ? [].concat(extra.on) : base.on };
  v.targets = (v.targets || []).map(x => ({ ...x, text: textOf(x.text, state) || (x.info ? v.text : null) }));
  return v;
}
/** Index suivant après l'événement `event` (inchangé s'il ne concerne pas l'étape ; null = tutoriel terminé). */
export function tutorialAdvance(index, event, state = null) {
  const step = TUTORIAL_STEPS[index];
  if (!step) return null;
  if (![].concat(step.on).includes(event) && !tutorialStepView(index, state).on.includes(event)) return index;
  return index + 1 < TUTORIAL_STEPS.length ? index + 1 : null;
}
/** Ce qu'on attendait dans la partie est-il arrivé ? (étapes « regarder », et l'alliance acceptée) */
export const tutorialWaitDone = (index, state) => Boolean(state && TUTORIAL_STEPS[index]?.until && (isRunStep(index) || TUTORIAL_STEPS[index].on !== 'ok') && TUTORIAL_STEPS[index].until(state));
/** Conseil (toast) quand le geste est presque le bon, sinon ''. */
export function tutorialHint(index, event) {
  const step = TUTORIAL_STEPS[index];
  if (!step || event === 'ok') return '';
  if (event === 'play' && !tutorialAllowsPlay(index)) return 'Tutoriel : le temps reste en pause pendant cette explication.';
  if (event === 'fast') return 'Ici, le temps va déjà en accéléré pendant les étapes à regarder.';
  if (/^move:/.test(event) && /^move:/.test([].concat(step.on)[0] || '') && event !== step.on) return 'Ce n’est pas le trajet demandé : suivez le point vert.';
  return '';
}
/** Événement(s) d'un ordre de déplacement confirmé : type de route, trajet exact, destination. */
export function moveEvents({ routeType, fromId, toId }) {
  return [routeType === 'sea' ? 'move-sea' : 'move-land', `move:${fromId}-${toId}`, `to:${toId}`];
}
/**
 * Cible à montrer : la PREMIÈRE cible visible (`isVisible(sel)`), en sautant les infos déjà montrées (`seenInfos`) — une info
 * (durée…) n'est entourée qu'UNE fois par partie d'entraînement.
 */
export function currentTarget(targets, isVisible, seenInfos = []) {
  for (const x of targets || []) {
    const item = typeof x === 'string' ? { sel: x } : x;
    if (item.info && seenInfos.includes(item.info)) continue;
    try { if (isVisible(item.sel)) return item; } catch { /* sélecteur non pris en charge */ }
  }
  return null;
}
/** Ancien nom (V18.3) : sélecteur seul. */
export const firstVisibleTarget = (targets, isVisible) => currentTarget(targets, isVisible)?.sel || null;
/** Bulle en haut ou en bas : jamais sur la cible (centre de la cible dans la moitié basse → bulle en haut). */
export const bubblePlacement = (rect, viewportHeight) => rect && rect.height > 0 && (rect.top + rect.height / 2) > viewportHeight * .5 ? 'top' : 'bottom';
/** Toutes les phrases que le joueur peut lire (tests : ≤ 15 mots chacune). */
export function tutorialPhrases(state = null) {
  const out = [];
  TUTORIAL_STEPS.forEach((s, i) => {
    const v = tutorialStepView(i, state);
    out.push([`${s.id}.text`, v.text], ...(s.done ? [[`${s.id}.done`, s.done]] : []), ...v.targets.filter(x => x.text).map((x, k) => [`${s.id}.cible${k}`, x.text]));
  });
  return out.filter(([, text]) => text);
}

// --- Caméra (pure : l'interface et les tests la calculent pareil) ----------------------------------------------------
/**
 * Cadrage de la caméra sur des provinces : zoom pour que leurs repères (avec une marge) tiennent dans la zone libre de
 * l'écran (`free` : rectangle hors de la bulle), puis translation qui place leur centre au milieu de cette zone.
 * `cover` = pixels par unité de carte au zoom 1 ; le résultat suit les conventions de map-view.js (tx, ty, scale).
 */
export function tutorialCamera({ map = tutoMap, ids, viewport, free = viewport, cover, minScale = .35, maxScale = 1.35, pad = 190 }) {
  const pts = (ids || []).map(id => map.provinces.find(p => p.id === id)?.markerAnchor).filter(Boolean);
  if (!pts.length) return null;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const fw = free.width ?? free.w, fh = free.height ?? free.h, fx = free.x ?? free.left ?? 0, fy = free.y ?? free.top ?? 0;
  const scale = Math.max(minScale, Math.min(maxScale, fw / ((x1 - x0) * cover), fh / ((y1 - y0) * cover)));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, W = map.frame.width, H = map.frame.height;
  return { scale, tx: fx + fw / 2 - viewport.width / 2 - (cx - W / 2) * cover * scale, ty: fy + fh / 2 - viewport.height / 2 - (cy - H / 2) * cover * scale };
}
/** Point de la carte → point de l'écran (même convention). */
export function projectMapPoint({ map = tutoMap, point, camera, viewport, cover }) {
  return { x: viewport.width / 2 + (point.x - map.frame.width / 2) * cover * camera.scale + camera.tx,
    y: viewport.height / 2 + (point.y - map.frame.height / 2) * cover * camera.scale + camera.ty };
}
