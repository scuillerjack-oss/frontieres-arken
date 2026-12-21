// V18.3 — Tutoriel jouable en chapitres (docs/V18.3-cahier-des-charges.md ; demande de Jack du 12/12/2026 : « c'est comme
// lire un bout de livre avant même de pouvoir jouer »). Chaque chapitre est rejoué ici avec le VRAI moteur, geste par geste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { encodeSave, decodeRealtimeSave } from '../src/persistence/save-codec.js';
import {
  TUTORIAL_STEPS, TUTORIAL_CHAPTERS, TUTORIAL_TIPS, TUTO_LAST_REQUIRED, TUTO_VERSION, TUTO_BATTLE, createTutorialState, tutorialAdvance,
  tutorialStepView, tutorialWaitDone, isRunStep, moveEvents, chapterStart, chapterLength, chapterOf, startsNewChapter, tutorialText
} from '../src/presentation/tutorial.js';
import { readSource, flatSource } from './helpers/sources.js';
import { playChapters } from './helpers/tutorial-play.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const ME = 'valmorne';
const R = RULES.realtime;

test('V18.3 → V20 : chapitres courts avec une mission ; obligatoires = chapitres 1 à 4', () => {
  assert.equal(TUTORIAL_CHAPTERS.length, 6);
  assert.deepEqual(TUTORIAL_CHAPTERS.map(c => c.required), [true, true, true, true, false, false]);
  assert.equal(TUTO_LAST_REQUIRED, 3);
  for (const [k, c] of TUTORIAL_CHAPTERS.entries()) {
    assert.ok(c.title && c.mission, c.id);
    const n = chapterLength(k); assert.ok(n >= 3 && n <= 6, `${c.id} : ${n} étapes`);
  }
  let last = 0; for (const st of TUTORIAL_STEPS) { assert.ok(st.chapter === last || st.chapter === last + 1, st.id); last = st.chapter; }
  assert.ok(TUTO_VERSION >= 200);
  assert.equal(startsNewChapter(0), false);
  assert.equal(startsNewChapter(chapterStart(1)), true);
});

test('V18.3 → V20 : progression « Chapitre X/6 » et mission dans chaque bulle', () => {
  const v = tutorialStepView(chapterStart(1) + 1);
  assert.equal(v.progress, 'Chapitre 2/6');
  assert.match(tutorialText('bienvenue'), /conquérir tout Arken/); // V19.6 : victoire solo = tout le territoire
  assert.equal(v.stepProgress, `2/${chapterLength(1)}`);
  assert.equal(v.mission, TUTORIAL_CHAPTERS[1].mission);
});

test('V18.3 → V20 : chaque chapitre se rejoue seul (partie réglée pour lui)', () => {
  for (let c = 0; c < TUTORIAL_CHAPTERS.length; c++) {
    const r = playChapters(c, c);
    assert.equal(r.i, r.stop, `chapitre ${c + 1} jouable seul : ${r.log.join(' ')}`);
    assert.equal(r.log[0], TUTORIAL_STEPS[chapterStart(c)].id);
    assert.equal(createTutorialState({ chapter: c }).tutorialRun.chapter, c);
  }
  assert.equal(createTutorialState({ chapter: 9 }).tutorialRun.chapter, 5, 'chapitre hors limites ramené au dernier');
  assert.equal(chapterOf(chapterStart(3)), 3);
});

test('V18.3 : les étapes de lecture sont devenues des bulles contextuelles de la vraie partie, une fois chacune', () => {
  for (const id of ['construire', 'armee-en-route', 'famine', 'commune', 'aide-bloquee', 'rupture', 'ile', 'classement', 'fin', 'cadeau'])
    assert.ok(TUTORIAL_TIPS[id]?.title && TUTORIAL_TIPS[id]?.text, id);
  assert.equal(TUTORIAL_TIPS.continent, undefined, 'relecture : « Deux cartes » = bulle « continent » existante (game-flow.js)');
  assert.match(readSource('app.js'), /if\(rtOn\(\)\)\{if\(!state\.tutorial\?\.seen\?\.includes\('build'\)\)tip\('construire'\);\}/, 'ancienne bulle « build » déjà vue : pas remontrée');
  assert.match(readSource('app.js'), /if\(!r\.ok\)return toast\(r\.error\);tip\('aide-bloquee'\);/, 'au 1er envoi d’une demande d’aide, pas à l’ouverture');
  const ids = TUTORIAL_STEPS.map(s => s.id);
  for (const id of ['forteresse', 'usine', 'rappel', 'rediriger', 'itineraire', 'famine', 'detecte', 'commune', 'aide-bloquee', 'rupture', 'ile', 'classement', 'continent', 'cadeau'])
    assert.ok(!ids.includes(id), `${id} n’est plus une étape du tutoriel`);
  const all = readSource('app.js');
  for (const id of ['construire', 'armee-en-route', 'famine', 'commune', 'aide-bloquee', 'rupture', 'ile', 'classement', 'fin', 'cadeau'])
    assert.match(all, new RegExp(`tip\\('${id}'\\)`), `bulle « ${id} » déclenchée dans l’interface`);
  // Une seule fois : tip() passe par tutorial(id,…), qui retient les bulles déjà vues (state.tutorial.seen).
  const tu = flatSource('src/presentation/ui/tutorials.js');
  // V22 : le texte de la bulle « fin » suit la carte jouée (super-carte), toujours via tutorial(`tip-${id}`, …).
  assert.match(tu, /export function tip\(id\)\{const t=TUTORIAL_TIPS\[id\];if\(!t\)return false;const shown=tutorial\(`tip-\$\{id\}`,t\.title,.*?t\.text\)===true;/);
  assert.match(tu, /state\.tutorial\.seen\.includes\(id\)\) return;/);
});

test('V18.3 → V20 : interface — écran de fin de chapitre (Continuer / Plus tard), fin du chapitre 4 = tutoriel terminé, choix du chapitre', () => {
  const tu = flatSource('src/presentation/ui/tutorials.js'), html = read('index.html'), app = readSource('app.js');
  assert.match(tu, /if\(startsNewChapter\(i\)&&!fromResume\)return chapterDone\(i\);/);
  assert.match(tu, /label:'Plus tard'/); assert.match(tu, /label:'Continuer ›'/);
  assert.match(tu, /label:'Jouer une vraie partie'/); assert.match(tu, /label:`Chapitre \$\{done\+2\} ›`/);
  assert.match(tu, /if\(last\)markDoneIfEarned\(\);/); // relecture : seulement si commencé au chapitre 1
  assert.match(tu, /export async function openTutorialMenu\(\)/);
  assert.match(app, /\$\('#replayTutorial'\)\.onclick=\(\)=>\{\$\('#settingsDialog'\)\.close\(\);openTutorialMenu\(\);\}/);
  assert.match(app, /\$\('#welcomeTutorial'\)\.onclick=\(\)=>openTutorialMenu\(\)/);
  assert.match(html, /id="miniTutoMission"/);
  assert.match(tu, /classList\.add\('tuto-success'\)/, '✓ à chaque geste réussi');
  assert.match(read('v5.css'), /#miniTuto\.tuto-success #miniTutoTitle::after/, 'dans la ligne du titre, jamais sur les boutons');
});

test('V18.3 relecture : un chapitre joué seul ne lève jamais l’obligation ; menu limité tant que le tutoriel est obligatoire', async () => {
  const tu = flatSource('src/presentation/ui/tutorials.js');
  // Pure : terminé seulement si la partie d'entraînement a commencé au chapitre 1, ou si c'était déjà terminé.
  const earns = new Function('run', 'offerState', `return (${tu.match(/export const earnsCompletion=(\(run,offerState\)=>[^;]+);/)[1]})(run, offerState);`);
  assert.equal(earns({ chapter: 0 }, 'obligatoire'), true);
  assert.equal(earns({ chapter: 2 }, 'obligatoire'), false, 'chapitre 3 seul : reste obligatoire');
  assert.equal(earns({ chapter: 3 }, 'obligatoire'), false, 'chapitre 4 seul : reste obligatoire');
  assert.equal(earns({ chapter: 3 }, 'termine'), true, 'déjà terminé : rien ne change');
  assert.equal(earns({}, 'propose'), true, 'ancienne partie sans chapitre = partie complète');
  assert.equal(createTutorialState({ chapter: 2 }).tutorialRun.chapter, 2);
  // Les deux endroits qui écrivent « termine » passent par cette règle.
  assert.match(tu, /last=done===TUTO_LAST_REQUIRED/); assert.match(tu, /if\(last\)markDoneIfEarned\(\);/);
  assert.match(tu, /function finishTutorial\(\)\{markDoneIfEarned\(\);/);
  assert.equal((tu.match(/markTutorialOffered\(undefined,'termine'\)/g) || []).length, 1, 'un seul endroit écrit « termine »');
  // Menu : pendant l'obligation, seulement « Reprendre » et le chapitre 1.
  assert.match(tu, /required=tutorialOfferState\(\)===TUTO_REQUIRED;/);
  assert.match(tu, /TUTORIAL_CHAPTERS\.slice\(0,required\?1:undefined\)/);
});
