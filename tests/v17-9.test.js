// V17.9 — tutoriel refait pour le temps réel, aide réécrite, plus aucun « tour » à l'écran, retrait du tour par tour pour le
// joueur, reliquats des relectures (phare, bandeaux des ordres, ?pub-test, restauration de profil, Atouts).
// Le tutoriel est rejoué ici avec le VRAI moteur, geste par geste : chaque étape doit être réalisable et dire vrai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { encodeSave, decodeRealtimeSave } from '../src/persistence/save-codec.js';
import { createGameState } from '../src/state/create-game-state.js';
import { exportProfile, importProfile, createProfile, BOOST_INFO, MISSION_CATALOG, missionDeltas, HINT_GAMES } from '../src/domain/profile.js';
import { aiGoldPct } from '../src/domain/difficulty.js';
import { ensureWar } from '../src/domain/engine/diplomacy.js';
import { marchesOf } from '../src/domain/realtime/marches.js';
import { foodConsumption, foodProduction } from '../src/domain/realtime/food.js';
import { nationBonusInfo } from '../src/domain/nations.js';
import { lighthouseFleets } from '../src/domain/vision.js';
import { buildEndStory } from '../src/domain/story.js';
import { TUTORIAL_GUIDE } from '../src/presentation/guide-input.js';
import { MYSTERY_HELP, islandSheetView, islandMapBadge } from '../src/presentation/mystery-island-view.js';
import { recruitDetailHtml, SHIP_REPAIR_TEXT, shipRepairChip } from '../src/presentation/recruit-repair-view.js';
import { BOMBARD_RULE_TEXT, bombardPreviewText } from '../src/presentation/bombard-view.js';
import { missingUnitPrerequisites } from '../src/presentation/map-orders-view.js';
import { endStoryHtml } from '../src/presentation/end-view.js';
import { periodLabel } from '../src/presentation/ranking-view.js';
import { eventBanners, incomingBanners, unitTokens } from '../src/presentation/realtime-view.js';
import { forcedAdCheck, giftAvailable, createAdTimer } from '../src/presentation/ad-timer.js';
import {
  TUTORIAL_STEPS, TUTORIAL_THEMES, TUTORIAL_TIPS, TUTORIAL_CHAPTERS, tutorialText, TUTO_SAVE_KEY, TUTO_VERSION, TUTO_BATTLE, TUTO_SPEED, createTutorialState, isTutorial, isCurrentTutorial,
  loadTutorial, storeGame, tutorialAdvance, tutorialStepView, tutorialWaitDone, tutorialAllowsPlay, tutorialPausesAt, tutorialHint,
  moveEvents, isRunStep
} from '../src/presentation/tutorial.js';
import { readSource, flatSource } from './helpers/sources.js';
import { playChapters } from './helpers/tutorial-play.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const ME = 'valmorne';
const R = RULES.realtime;
/** « tour » au sens du tour par tour (« demi-tour », « le tour du monde » mis à part). */
const TOUR = /\btours?\b|inter-tour|Fin du tour/i;
const noTour = (text, where) => assert.doesNotMatch(String(text).replace(/demi-tour/g, ''), TOUR, `${where} : ${String(text).slice(0, 140)}`);
function memoryStorage() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }

// V18.3 : le tutoriel est joué chapitre par chapitre (tests/helpers/tutorial-play.js ; tests propres : tests/v18-3.test.js).
function playTutorial({ attackPct = 50 } = {}) {
  const r = playChapters(0, TUTORIAL_CHAPTERS.length - 1, { attackPct });
  return { ...r, issue: r.texts.issue, answer: r.texts.answer };
}

// --- Étapes ---------------------------------------------------------------------------------------------------------
test('tutoriel : étapes courtes, une idée chacune, dans l’ordre des thèmes, tout le programme demandé par Jack', () => {
  const ids = TUTORIAL_STEPS.map(s => s.id);
  // V18.3 : le programme « je fais » reste dans le tutoriel ; les étapes de lecture sont des bulles contextuelles (TUTORIAL_TIPS).
  for (const id of ['defiler', 'date', 'pause', 'or-vivres', 'banque', 'ferme', 'port', 'recruter',
    'attaquer', 'renfort', 'bataille', 'assauts', 'mer', 'ballon', 'diplomatie', 'reponse']) assert.ok(ids.includes(id), id);
  for (const id of ['famine', 'ile', 'classement', 'fin', 'cadeau', 'armee-en-route', 'construire']) assert.ok(TUTORIAL_TIPS[id], `bulle ${id}`);
  assert.equal(new Set(ids).size, ids.length);
  let last = 0;
  for (const st of TUTORIAL_STEPS) {
    const k = TUTORIAL_THEMES.indexOf(st.theme); assert.ok(k >= last, `${st.id} : thème dans l’ordre`); last = k;
    assert.ok(st.title.length <= 32, `${st.id} : titre court`);
    if (st.text) assert.ok(st.text.length <= 125, `${st.id} : ${st.text.length} caractères`);
    if (st.goal) assert.ok(st.goal.length <= 125, `${st.id} : objectif court`);
    const gesture = ![].concat(st.on).includes('ok');
    if (gesture) assert.ok(st.goal, `${st.id} : un geste demandé = un objectif « 👉 » écrit`);
  }
  // Les textes nomment les vrais boutons et les vraies règles.
  const text = tutorialText;
  assert.match(text('date'), /▶/); assert.match(text('pause'), /⏸/);
  assert.match(text('bataille'), new RegExp(`${R.battle.assaults} assauts`)); assert.match(text('bataille'), /Retraite/);
  assert.match(text('renfort'), /rejoint au prochain assaut/);
  assert.match(text('famine'), new RegExp(`${R.food.famineDesertPct} % de l’armée déserte chaque jour`));
  assert.match(text('ile'), /phare 🗼/);
  assert.match(text('classement'), new RegExp(`${R.ranking.province} par province, \\+${R.ranking.capital} par capitale`));
  assert.match(text('fin'), /31 décembre 2046/); assert.match(text('fin'), /tout le territoire/); /* V19.6 */ assert.match(text('fin'), /victoire en alliance/); // V17.20
  assert.match(text('cadeau'), /🎁/); assert.match(text('cadeau'), /Jamais pendant le tutoriel/);
});

test('tutoriel : jamais de conseil de stratégie, jamais de « tour » (les joueurs découvrent les stratégies eux-mêmes)', () => {
  const all = [...TUTORIAL_STEPS.flatMap(s => [s.title, s.text, s.goal || '']), ...Object.values(TUTORIAL_TIPS).flatMap(t => [t.title, t.text])];
  const s = createTutorialState({ map });
  for (const st of TUTORIAL_STEPS) if (st.dynamic) { const v = tutorialStepView(TUTORIAL_STEPS.indexOf(st), s); all.push(v.text); }
  for (const t of all) {
    noTour(t, 'tutoriel');
    assert.doesNotMatch(t, /\b(conseil|astuce|pensez à|n’oubliez|il vaut mieux|mieux vaut|le plus efficace|stratégie gagnante|il faut (construire|recruter|attaquer))/i, t);
  }
  assert.match(TUTORIAL_STEPS.at(-1).text, /Les stratégies, c’est à vous de les trouver/);
});

test('tutoriel : partie d’entraînement en temps réel, scénario fixe, sauvegarde à part, sans pub ni atouts', () => {
  const s = createTutorialState({ map });
  assert.equal(s.mode, 'realtime'); assert.equal(s.day, 1); assert.ok(isTutorial(s) && isCurrentTutorial(s));
  assert.equal(s.tutorialRun.version, TUTO_VERSION);
  assert.deepEqual(Object.entries(s.controllers).filter(([, c]) => c === 'ai').map(([id]) => id), ['roc-epine'], 'une seule IA : le futur allié');
  assert.equal(s.provinces[TUTO_BATTLE.province].ownerId, 'oroel');
  assert.equal(s.provinces.p03.buildings.port, 1); assert.equal(s.provinces.p03.warships, 3);
  assert.equal(s.balloons.length, 1); assert.equal(s.settings.hints, false);
  assert.ok(foodProduction(s, ME) >= foodConsumption(s, ME), 'vivres à l’équilibre ou positifs au départ (pas de « −25/j »)');
  // V19.5 (1 vivre pour 7 or au lieu de 6, 3 blindés de départ) : +21,9 / jour au lieu de +5 environ ; le tutoriel (équipe V20) n'est pas touché ici.
  assert.ok(foodProduction(s, ME) - foodConsumption(s, ME) <= 25 * R.food.hundredths, 'légèrement positifs');
  assert.equal(aiGoldPct(s), 0);
  // Une ancienne partie de tutoriel au tour par tour (V14.3) n'est jamais reprise.
  const store = memoryStorage(), old = createGameState({ map, playerNationId: ME, seed: 'x' }); old.tutorialMode = true;
  store.setItem(TUTO_SAVE_KEY, encodeSave(old));
  assert.equal(loadTutorial(t => decodeRealtimeSave(t).state, store), null);
  storeGame(s, encodeSave, store); assert.ok(loadTutorial(t => decodeRealtimeSave(t).state, store));
  // Pas de pub, pas de 🎁, pas de mission pendant le tutoriel.
  const t = createAdTimer({ seed: 'x', now: 0 }); t.playMs = 3600e3; t.giftAtMs = 0;
  assert.equal(giftAvailable(t, { tutorial: true }), false);
  assert.equal(forcedAdCheck(t, { moment: 'pause', tutorial: true }).ok, false);
  const ad = readSource('src/presentation/ui/ad-ui.js');
  assert.match(ad, /export const inTutorialNow = \(\) => isTutorial\(state\) \|\| tutoStep !== null;/);
});

test('tutoriel : parcours complet joué avec le vrai moteur — bataille en 3 assauts avec renfort, réponse de l’allié, aucune étape bloquée', () => {
  const r = playTutorial();
  assert.equal(r.i, TUTORIAL_STEPS.length, `toutes les étapes : ${r.log.join(' ')}`);
  assert.deepEqual(r.log, TUTORIAL_STEPS.map(x => x.id), 'chaque étape une fois, dans l’ordre');
  const s = r.s, b = s.events.filter(e => e.provinceId === TUTO_BATTLE.province);
  const assaults = b.filter(e => e.type === 'assault').map(e => e.assault);
  assert.deepEqual(assaults, [1, 2, 3], '3 assauts');
  assert.ok(b.some(e => e.type === 'battle-reinforced'), 'le renfort de Sylvaren rejoint la bataille');
  assert.equal(s.provinces[TUTO_BATTLE.province].ownerId, ME, 'prise au 3e assaut');
  assert.match(r.issue, /Haut-Bois est à vous/);
  assert.match(r.answer, /Roc-Épine accepte/);
  assert.ok(r.waited.reponse >= 1 && r.waited.reponse <= R.diplomacy.aiAnswerMaxDays, `réponse en ${r.waited.reponse} jours`);
  assert.ok(s.day < 60, `entraînement court : ${s.day} jours`);
  assert.ok(!s.gameOver);
  assert.ok(!s.nations[ME].food.famine);
  assert.ok(s.transports.some(t => t.nationId === ME && t.toId === 'p13'), 'le convoi est parti');
  assert.ok(s.balloons[0].to === 'aurel' || s.balloons[0].over === 'aurel');
  // Sauvegarde du tutoriel au milieu : relue telle quelle.
  assert.deepEqual(decodeRealtimeSave(encodeSave(s)).state.tutorialRun, s.tutorialRun);
});

test('tutoriel : ce que dit la bulle suit ce qui s’est vraiment passé (attaque à 100 %, province pas prise, pas de bataille)', () => {
  const full = playTutorial({ attackPct: 100 });
  assert.equal(full.i, TUTORIAL_STEPS.length);
  assert.match(full.issue, /est à vous/, 'prise dès le 1er assaut : la bulle le dit');
  const s = createTutorialState({ map });
  const k = TUTORIAL_STEPS.findIndex(x => x.id === 'issue');
  assert.match(tutorialStepView(k, s).text, /La défense a tenu/, 'province pas prise : la bulle le dit');
  const kb = TUTORIAL_STEPS.findIndex(x => x.id === 'bataille');
  assert.deepEqual(tutorialStepView(kb, s).on, ['ok'], 'pas de bataille : explication, pas de geste impossible');
});

test('tutoriel : le temps est en pause pendant les explications, ▶ seulement aux étapes « regarder », à 1 jour par seconde', () => {
  for (const [i, st] of TUTORIAL_STEPS.entries()) {
    if (st.clock === 'run') { assert.ok(tutorialAllowsPlay(i) && typeof st.until === 'function' && /▶/.test(st.goal), st.id); continue; }
    if (st.id === 'date' || st.id === 'pause') { assert.ok(tutorialAllowsPlay(i), st.id); continue; }
    assert.equal(tutorialAllowsPlay(i), false, `${st.id} : ▶ refusé (explication en pause)`);
    assert.equal(tutorialPausesAt(i), true, `${st.id} : le temps s'arrête en arrivant`);
  }
  assert.equal(tutorialPausesAt(TUTORIAL_STEPS.findIndex(x => x.id === 'pause')), false, 'l’étape « pause » laisse tourner le temps jusqu’à ⏸');
  assert.match(tutorialHint(TUTORIAL_STEPS.findIndex(x => x.id === 'banque'), 'play'), /en pause pendant cette explication/);
  assert.match(tutorialHint(0, 'fast'), /réservé au Premium/);
  assert.equal(TUTO_SPEED, 1); // V17.15 : 1 jour par seconde, comme avant (c'est aussi la vitesse normale)
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /if \(inTutorial\(\) && mode !== 'pause'\) \{/);
  assert.match(ui, /tuto\(mode === 'fast' \? 'fast' : 'play'\);\n    if \(!tutorialAllowsPlay\(tutoStep\)\) return true;\n    setClockSpeed\(clock, TUTO_SPEED, t\)/, '⏩ n’ouvre jamais l’offre Premium dans le tutoriel');
  assert.ok(ui.indexOf("if (inTutorial() && mode !== 'pause')") < ui.indexOf("openPremium({ from: 'fast' })"));
  assert.match(ui, /export function pauseRealtime\(\)/);
  const tu = readSource('src/presentation/ui/tutorials.js');
  assert.match(tu, /if\(tutorialWaitDone\(tutoStep,state\)\)return setTutoStep\(tutoStep\+1\);/);
  assert.match(tu, /if\(tutorialPausesAt\(i\)\)pauseRealtime\(\);/);
});

test('tutoriel : chaque geste réel est émis par l’interface (glisser, ▶ ⏸, vivres, construire, armée, rappel, bataille, ballon, 🏆)', () => {
  const app = readSource('app.js');
  for (const re of [/tuto\('pan'\)/, /tuto\('pause'\)/, /tuto\('food'\)/, /tuto\(`build:\$\{type\}`\)/, /for\(const ev of moveEvents\(\{routeType:route\?\.type,fromId,toId\}\)\)tuto\(ev\)/,
    /tuto\('unit-open'\)/, /tuto\('recall'\)/, /tuto\('battle-open'\)/, /tuto\('balloon-send'\)/, /tuto\('ranking'\)/, /tuto\(`select:\$\{id\}`\)/, /tuto\('recruit'\)/,
    /tuto\(`\$\{action\}:\$\{target\}`\)/, /tuto\('journal-closed'\)/]) assert.match(app, re);
  assert.deepEqual(moveEvents({ routeType: 'land', fromId: 'p01', toId: 'p02' }), ['move-land', 'move:p01-p02']);
  assert.deepEqual(moveEvents({ routeType: 'sea', fromId: 'p03', toId: 'p13' }), ['move-sea', 'move:p03-p13']);
});

test('tutoriel : rejouable depuis ⚙ et depuis l’accueil, proposé au premier lancement, remplace l’ancien tutoriel et le mini tuto', () => {
  const app = readSource('app.js'), html = read('index.html');
  assert.match(html, /id="replayTutorial">🎓 Jouer le tutoriel</); assert.match(html, /id="welcomeTutorial"/);
  assert.match(app, /\$\('#replayTutorial'\)\.onclick=\(\)=>\{\$\('#settingsDialog'\)\.close\(\);openTutorialMenu\(\);\}/); // V18.3 : choix du chapitre
  assert.match(app, /\$\('#welcomeTutorial'\)\.onclick=\(\)=>openTutorialMenu\(\)/);
  assert.match(app, /async function offerTutorial\(\)\{if\(tutorialOffered\(\)\)return;markTutorialOffered\(\);/);
  assert.match(app, /setup\(\)\{[^\n]*tutorialGate\(Boolean\(raw\)\);\}/); // V17.17 : obligatoire au premier lancement (sinon proposé)
  assert.match(app, /createTutorialState\(\{map,chapter\}\)/);
  // Relecture : ⚙ → Jouer le tutoriel pendant une vraie partie : la partie est écrite avant d'être remplacée (aucun jour perdu).
  const tu = flatSource('src/presentation/ui/tutorials.js');
  const saveAt = tu.indexOf('if(state&&!isTutorial(state))save();'), replaceAt = tu.indexOf('setState(saved?hydrateState(saved):createTutorialState({map,chapter}))');
  assert.ok(saveAt > 0 && saveAt < replaceAt, 'sauvegarde de la vraie partie avant setState');
  assert.doesNotMatch(app, /MINI_TUTO|startMiniTuto|replayMiniTuto|miniStep/, 'plus de mini tuto');
  assert.doesNotMatch(html, /replayMiniTuto|Relancer le mini tuto/);
  assert.doesNotMatch(read('src/presentation/tutorial.js'), /createGameState|end-turn|Fin du tour/, 'plus rien du tutoriel au tour par tour');
});

// --- Aide (?) et textes affichés : plus aucun « tour » ---------------------------------------------------------------
test('aide (?) réécrite pour le temps réel : règles lues dans RULES.realtime, aucun « tour »', () => {
  for (const x of TUTORIAL_GUIDE) { noTour(x.text, `aide « ${x.id} »`); assert.ok(x.text.length <= 280, x.id); }
  const g = id => TUTORIAL_GUIDE.find(x => x.id === id).text;
  assert.match(g('time'), /1 jour par seconde/); // V17.15
  assert.match(g('move'), new RegExp(`${R.durations.land * R.durations.landDistance.min} à ${R.durations.land * R.durations.landDistance.max} jours`));
  assert.match(g('food'), new RegExp(`${R.food.provinceDaily} vivres par jour`));
  assert.match(g('battle'), new RegExp(`${R.battle.assaults} assauts, un tous les ${R.battle.assaultEveryDays} jours`));
  assert.match(g('build'), /\+3 or \/ mois/); // V17.9b : banque 5 or par tour d'économie (50 jours) = 3 or par mois
  assert.match(g('balloon'), new RegExp(`${R.durations.balloonHop} jours par île`));
  assert.match(g('ranking'), new RegExp(`${R.ranking.province} points par province`));
  assert.match(MYSTERY_HELP.text, new RegExp(`${RULES.mysteryIsland.routeTurns * R.durations.landPerSeaTurn} jours de mer`));
  for (const id of ['time', 'food', 'battle', 'ranking', 'gift']) assert.ok(TUTORIAL_GUIDE.some(x => x.id === id), id);
  // Bulles d'explication : seulement les 2 premières parties (règle de Jack d'octobre), jamais pendant le tutoriel.
  const tu = readSource('src/presentation/ui/tutorials.js');
  assert.match(tu, /export function hintsOn\(\)\{return hintsActive\(profile\)/);
  assert.match(tu, /if \(tutoStep!==null\) return; \/\/ jamais pendant le tutoriel/);
  assert.equal(HINT_GAMES, 2);
});

test('plus aucun « tour » visible : recrutement, réparation, bombardement, Atouts, nations, accueil, île, prérequis, récit de fin', () => {
  for (const k of Object.keys(RULES.units)) { const h = recruitDetailHtml(k).replace(/<[^>]+>/g, ' '); noTour(h, `recrutement ${k}`); assert.match(h, new RegExp(`${R.durations.units[k]} jours de recrutement`)); }
  noTour(SHIP_REPAIR_TEXT, 'réparation'); assert.match(SHIP_REPAIR_TEXT, /90, 120 ou 150 jours/);
  noTour(shipRepairChip({ ships: 2, hp: 500, maxHp: 1400, wounded: true, inPort: true, turnsLeft: 4, daysLeft: 40 }), 'pastille des navires');
  assert.match(shipRepairChip({ ships: 2, hp: 500, maxHp: 1400, wounded: true, inPort: true, turnsLeft: 4, daysLeft: 40 }), /100 % dans 40 jours/);
  noTour(BOMBARD_RULE_TEXT(), 'bombardement'); assert.match(BOMBARD_RULE_TEXT(), new RegExp(`tous les ${R.bombard.everyDays} jours`));
  // Aperçu du bombardement en temps réel (règles en jours de la V17.2) : « au prochain tir », plafond par tir.
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'bomb' });
  s.provinces.p03.buildings.port = 1; s.provinces.p03.warships = 4; s.provinces.p14.buildings.fort = 2;
  ensureWar(s, ME, 'oroel');
  const v = bombardPreviewText(s, { fromId: 'p03', toId: 'p14', warships: 4, name: id => id });
  if (v) { noTour(v.text, 'aperçu du bombardement'); assert.match(v.text, /au prochain tir/); assert.match(v.text, new RegExp(`plafond : ${R.bombard.maxPerTick} points par tir`)); }
  for (const b of Object.values(BOOST_INFO)) noTour(b.text, 'Atouts');
  for (const m of MISSION_CATALOG) noTour(m.label, 'missions');
  for (const n of map.nations) noTour(nationBonusInfo(n.id).text, `bonus ${n.id}`);
  noTour(missingUnitPrerequisites(RULES.units.armor, {}, { factory: 45 }).join(), 'prérequis');
  const html = read('index.html'), welcome = html.match(/<section id="welcomeScreen"[\s\S]*?<\/section>/)[0];
  noTour(welcome.replace(/<[^>]+>/g, ' '), 'accueil'); assert.match(welcome, /STRATÉGIE EN TEMPS RÉEL/);
  noTour(JSON.parse(read('manifest.webmanifest')).description, 'manifeste');
  assert.doesNotMatch(html, /<title>[^<]*tour/i);
  // Fiche de l'île en temps réel : revenus par mois (V17.9b : 10 or par 50 jours = 6 par mois), partage compris (+3 chacun).
  const chips = islandSheetView(s, map, ME, id => id, id => id).chips.join(' | ');
  assert.match(chips, /\+6 or \/ mois à son propriétaire \(\+3 chacun/);
  assert.equal(islandMapBadge(s), '🏦+6/mois', 'badge de l’île sur la carte : par mois');
  // Récit de fin d'une vraie partie temps réel (V17.8) : daté au mois, sans « tour ».
  const g = createRealtimeGame({ map, playerNationId: ME, seed: 'recit' });
  for (const id of Object.keys(g.nations)) g.controllers[id] = 'ai';
  for (let d = 0; d < 400; d++) E.advanceDay(g, map);
  const story = endStoryHtml(buildEndStory(g, map), { when: periodLabel, realtime: true, rule: 'x' }).replace(/<[^>]+>/g, ' ');
  noTour(story, 'récit de fin');
  // Missions des Atouts en temps réel : un mois de jeu compte (« Jouer 3 mois de jeu »).
  assert.equal(missionDeltas([{ type: 'month-played' }, { type: 'month-played' }], ME).turns, 2);
  assert.match(readSource('src/presentation/ui/realtime-ui.js'), /for \(let d = dayBefore \+ 1; d <= state\.day; d\+\+\) if \(\(d - 1\) % 30 === 0\) months\+\+;/);
});

// --- Retrait du tour par tour -----------------------------------------------------------------------------------------
test('retrait du tour par tour : plus de « Classique », plus de ?tour-par-tour, toute nouvelle partie est en temps réel', () => {
  const app = readSource('app.js'), flow = flatSource('src/presentation/ui/game-flow.js'), html = read('index.html');
  assert.doesNotMatch(app, /turnBasedTest|tour-par-tour/);
  assert.doesNotMatch(flow, /createGameState/);
  assert.match(flow, /setState\(applyBoosts\(createRealtimeGame\(\{map,/);
  assert.doesNotMatch(html, /flowChoices|speedChoices|DÉROULÉ DU TOUR|VITESSE \(PAR NATION\)/);
  assert.doesNotMatch(app, /renderLiveSettings/);
  // Une partie tour par tour enregistrée n'est jamais reprise (message du §11 conservé).
  const old = createGameState({ map, playerNationId: ME, seed: 'old' });
  assert.equal(decodeRealtimeSave(encodeSave(old)).refused, 'turn-based');
  assert.match(readSource('src/presentation/ui/session.js'), /const r = decodeRealtimeSave\(raw\);/);
});

// --- Reliquats des relectures -----------------------------------------------------------------------------------------
function islandGame() {
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'phare-179' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'human';
  return s;
}
const oroelPort = s => map.provinces.find(d => s.provinces[d.id].ownerId === 'oroel' && E.legalDestinations(map, s, d.id).some(x => x.id === 'p21'));
test('phare : un seul bandeau par flotte, rien pour une flotte alliée, alerte pour les flottes déjà en route quand on prend l’île', () => {
  const names = { nation: id => id, province: id => id };
  // 1) L'île est à moi ; Oroël (étranger) et Aurel (allié) embarquent vers l'île.
  const s = islandGame(); s.provinces.p21.ownerId = ME;
  s.diplomacy.treaties.push({ type: 'alliance', parties: [ME, 'aurel'], active: true, started: s.turn });
  const from = oroelPort(s); s.provinces[from.id].units.infantry = 300;
  const aurelFrom = map.provinces.find(d => s.provinces[d.id].ownerId === 'aurel' && E.legalDestinations(map, s, d.id).some(x => x.id === 'p21'));
  assert.ok(E.queueMoveOrder(s, map, { nationId: 'oroel', fromId: from.id, toId: 'p21', units: { infantry: 100 } }).ok);
  assert.ok(E.queueMoveOrder(s, map, { nationId: 'aurel', fromId: aurelFrom.id, toId: 'p21', units: { infantry: 30 } }).ok);
  const ev0 = s.events.length; E.executePendingOrders(s, map);
  let alerts = s.events.slice(ev0).filter(e => e.type === 'lighthouse');
  assert.deepEqual(alerts.map(e => e.target), ['oroel'], 'pas d’avis pour la flotte alliée');
  // Un seul bandeau pour la flotte d'Oroël (🗼), pas de « ⛵ Flotte en route » en double ; rien pour la flotte alliée.
  const tokens = unitTokens(s, map, ME, E.visibleProvinces(s, map, ME));
  assert.deepEqual(incomingBanners(s, tokens, ME, names).filter(b => b.text.includes('p21')), [], 'pas de bandeau ⛵ en double');
  assert.equal(eventBanners(alerts, ME, names).filter(b => b.icon === '🗼').length, 1);
  // Pas d'avis répété les jours suivants.
  const ev1 = s.events.length; for (let d = 0; d < 5; d++) E.advanceDay(s, map);
  assert.equal(s.events.slice(ev1).filter(e => e.type === 'lighthouse').length, 0, 'une seule fois par flotte');
  // Fiche de l'île : la flotte alliée n'y est pas signalée.
  const chips = islandSheetView(s, map, ME, id => id, id => id).chips.filter(c => c.startsWith('🗼 Flotte'));
  assert.equal(chips.length, 1); assert.match(chips[0], /oroel/);
  // 2) Une flotte part vers l'île neutre ; je prends l'île ensuite : elle est signalée à ce moment-là.
  const t = islandGame(); const f2 = oroelPort(t); t.provinces[f2.id].units.infantry = 300;
  assert.ok(E.queueMoveOrder(t, map, { nationId: 'oroel', fromId: f2.id, toId: 'p21', units: { infantry: 100 } }).ok);
  E.executePendingOrders(t, map);
  assert.equal(t.events.filter(e => e.type === 'lighthouse').length, 0, 'île neutre : personne ne veille');
  t.provinces.p21.ownerId = ME; t.provinces.p21.units = { infantry: 50, cavalry: 0, armor: 0, artillery: 0 };
  const ev2 = t.events.length; E.advanceDay(t, map);
  alerts = t.events.slice(ev2).filter(e => e.type === 'lighthouse');
  assert.equal(alerts.length, 1, 'flotte déjà en route signalée quand on tient l’île');
  assert.equal(alerts[0].nationId, ME); assert.equal(alerts[0].target, 'oroel');
  assert.equal(lighthouseFleets(t, map, ME).length, 1);
});

test('bandeaux : les ordres exécutés par l’interface passent eux aussi par collectBanners', () => {
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  const start = ui.indexOf('const eventStart = state.events.length;'), exec = ui.indexOf('executePendingOrders(state, map); changed = true;');
  assert.ok(start > 0 && exec > start, 'le début des événements est pris avant les ordres de l’interface');
  assert.match(ui, /collectBanners\(state\.events\.slice\(eventStart\)\)/);
});

test('?pub-test est ignoré dans le build Google Play ; l’écran Atouts n’est jamais recouvert par une pub imposée', () => {
  const ad = readSource('src/presentation/ui/ad-ui.js');
  assert.match(ad, /const speedup = \(\(\) => \{ try \{ if \(PLAY_CONFIG\.play\) return 1;/);
  assert.match(ad, /import \{ PLAY_CONFIG \} from '\.\.\/play-config\.js';/);
  assert.match(ad, /const ACTION_DIALOGS = \[[^\]]*'#boostDialog'[^\]]*\]/);
  assert.doesNotMatch(readSource('src/presentation/ui/realtime-ui.js'), /CALM_MENUS = \[[^\]]*#boostDialog/);
});

test('restauration de profil : « premium: true » sans achat n’est pas accepté', () => {
  const forged = { ...createProfile(), premium: true, adsRemoved: true, starterPack: true, purchases: [] };
  const r = importProfile(exportProfile(forged));
  assert.equal(r.ok, true); assert.equal(r.profile.premium, false); assert.equal(r.profile.adsRemoved, false);
  // Une ligne d'achat collée (fausse ou non) ne donne aucun droit : seuls les achats confirmés par le magasin comptent.
  for (const productId of ['premium', 'pack_debutant']) {
    const p = importProfile(exportProfile({ ...createProfile(), purchases: [{ productId, date: '2026-11-20', test: true }] })).profile;
    assert.equal(p.premium, false, productId); assert.equal(p.starterPack, false, productId); assert.deepEqual(p.purchases, []);
  }
  assert.match(readSource('src/presentation/ui/boosts-ui.js'), /r\.profile\.purchases=profile\.purchases;if\(profile\.premium\)\{r\.profile\.premium=true;/);
});

test('V17.10.1 : fenêtre d’introduction — boutons toujours visibles (collés en bas), ouverture en haut', async () => {
  const { readSource } = await import('./helpers/sources.js');
  assert.match(readSource('v5.css'), /dialog section > \.confirm-actions\{position:sticky/);
  assert.match(readSource('src/presentation/ui/event-popups.js'), /sec\.scrollTop=0/);
});
