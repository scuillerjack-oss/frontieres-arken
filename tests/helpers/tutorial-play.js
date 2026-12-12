// V18.3 — joue le tutoriel comme un joueur, chapitre par chapitre, avec le VRAI moteur (tests v17-9 et v18-3).
import assert from 'node:assert/strict';
import { arkenV9Map as map } from '../../src/map/arken-v9-map.js';
import * as E from '../../src/domain/game-engine.js';
import { TUTORIAL_STEPS, TUTORIAL_CHAPTERS, TUTO_BATTLE, createTutorialState, tutorialAdvance, tutorialStepView, tutorialWaitDone, isRunStep, moveEvents, chapterStart } from '../../src/presentation/tutorial.js';
const ME = 'valmorne';
/**
 * Joue les chapitres `from`..`to` (inclus) comme un joueur, sur une partie d'entraînement démarrée au chapitre `from`.
 * Retourne la partie, l'index atteint et le journal des étapes validées.
 */
export function playChapters(from = 0, to = TUTORIAL_CHAPTERS.length - 1, { attackPct = 50 } = {}) {
  const s = createTutorialState({ map, chapter: from });
  let i = s.tutorialRun.step; const log = [], texts = {}, waited = {};
  const stop = to + 1 < TUTORIAL_CHAPTERS.length ? chapterStart(to + 1) : TUTORIAL_STEPS.length;
  const ev = e => { const n = tutorialAdvance(i, e, s); if (n !== i) log.push(TUTORIAL_STEPS[i].id); i = n ?? TUTORIAL_STEPS.length; };
  const go = () => E.executePendingOrders(s, map);
  const move = (fromId, toId, pct = 50, warships = 0) => {
    const a = E.availableForces(s, fromId, ME), part = k => Math.floor((a[k] || 0) * pct / 100);
    const r = E.queueMoveOrder(s, map, { nationId: ME, fromId, toId, units: { infantry: part('infantry'), cavalry: part('cavalry'), armor: part('armor'), artillery: part('artillery') }, warships });
    assert.equal(r.ok, true, r.error); go();
    const route = E.legalDestinations(map, s, fromId).find(x => x.id === toId);
    for (const e of moveEvents({ routeType: route.type, fromId, toId })) ev(e);
  };
  const run = () => { const id = TUTORIAL_STEPS[i].id, d0 = s.day; assert.ok(isRunStep(i), id);
    while (!tutorialWaitDone(i, s) && s.day - d0 < 80) E.advanceDay(s, map); assert.ok(tutorialWaitDone(i, s), `${id} : ce qu'on attend arrive`); waited[id] = s.day - d0; log.push(id); i++; };
  const build = type => { assert.equal(E.queueConstruction(s, { nationId: ME, provinceId: 'p01', type }).ok, true, type); go(); ev(`build:${type}`); };
  const gestures = {
    bienvenue: () => ev('ok'), defiler: () => ev('pan'), capitale: () => ev('select:p01'), date: () => ev('play'), pause: () => ev('pause'),
    'or-vivres': () => ev('food'), banque: () => build('bank'), ferme: () => build('farm'),
    recruter: () => { assert.equal(E.queueRecruitment(s, { nationId: ME, provinceId: 'p01', type: 'infantry', lots: 1 }).ok, true); go(); ev('recruit'); },
    attaquer: () => move(TUTO_BATTLE.attackFrom, TUTO_BATTLE.province, attackPct), renfort: () => move(TUTO_BATTLE.reinforceFrom, TUTO_BATTLE.province),
    marche: run, bataille: () => ev(tutorialStepView(i, s).on.includes('battle-open') && (s.battles || []).length ? 'battle-open' : 'ok'),
    assauts: run, issue: () => { texts.issue = tutorialStepView(i, s).text; ev('ok'); }, journal: () => ev('journal-closed'),
    port: () => ev('select:p03'), mer: () => move('p03', 'p13', 100, 3),
    ballon: () => { const b = s.balloons[0]; assert.equal(E.queueBalloonSend(s, map, { nationId: ME, balloonId: b.id, to: 'aurel' }).ok, true); go(); ev('balloon-open'); ev('balloon-send'); },
    diplomatie: () => { assert.equal(E.queueDiplomaticOrder(s, { nationId: ME, target: 'roc-epine', action: 'alliance' }).ok, true); go(); ev('alliance:roc-epine'); },
    reponse: run, 'reponse-lue': () => { texts.answer = tutorialStepView(i, s).text; ev('ok'); }, bravo: () => ev('ok')
  };
  let guard = 0;
  while (i < stop && guard++ < 100) { const id = TUTORIAL_STEPS[i].id; assert.ok(gestures[id], `geste connu pour ${id}`); gestures[id](); }
  return { s, i, log, texts, waited, stop };
}

