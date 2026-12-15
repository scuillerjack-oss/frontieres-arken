// V20 — joue le tutoriel comme un joueur, chapitre par chapitre, avec le VRAI moteur, sur la mini-carte (tests v20, v17-9).
import assert from 'node:assert/strict';
import { tutoMap as map } from '../../src/map/arken-tuto-map.js';
import * as E from '../../src/domain/game-engine.js';
import {
  TUTORIAL_STEPS, TUTORIAL_CHAPTERS, TUTO_BATTLE, TUTO_MOVE, TUTO_WILD, TUTO_SEA, createTutorialState, tutorialAdvance, tutorialStepView,
  tutorialWaitDone, isRunStep, moveEvents, chapterStart, proposeTutorialAlliance, tutorialSetup
} from '../../src/presentation/tutorial.js';
const ME = 'valmorne';
export { map as tutoMap };
/**
 * Joue les chapitres `from`..`to` (inclus) comme un joueur, sur une partie d'entraînement démarrée au chapitre `from`.
 * Retourne la partie, l'index atteint, le journal des étapes validées, les textes dynamiques et les jours attendus.
 */
export function playChapters(from = 0, to = TUTORIAL_CHAPTERS.length - 1, { pct = 50 } = {}) {
  const s = createTutorialState({ map, chapter: from });
  let i = s.tutorialRun.step; const log = [], texts = {}, waited = {};
  const stop = to + 1 < TUTORIAL_CHAPTERS.length ? chapterStart(to + 1) : TUTORIAL_STEPS.length;
  const ev = e => { const n = tutorialAdvance(i, e, s); if (n !== i) { log.push(TUTORIAL_STEPS[i].id); if (n !== null) tutorialSetup(n, s); } i = n ?? TUTORIAL_STEPS.length; };
  const go = () => E.executePendingOrders(s, map);
  const part = (a, k, p) => Math.floor((a[k] || 0) * p / 100);
  const move = (fromId, toId, p = pct, warships = 0) => {
    const a = E.availableForces(s, fromId, ME);
    const r = E.queueRouteOrder(s, map, { nationId: ME, fromId, toId, units: { infantry: part(a, 'infantry', p), cavalry: part(a, 'cavalry', p), armor: part(a, 'armor', p), artillery: part(a, 'artillery', p) }, warships });
    assert.equal(r.ok, true, r.error); go();
    const route = E.legalDestinations(map, s, fromId).find(x => x.id === toId);
    for (const e of moveEvents({ routeType: route?.type, fromId, toId })) ev(e);
  };
  const run = () => { const id = TUTORIAL_STEPS[i].id, d0 = s.day; assert.ok(isRunStep(i), id);
    while (!tutorialWaitDone(i, s) && s.day - d0 < 120) E.advanceDay(s, map); assert.ok(tutorialWaitDone(i, s), `${id} : ce qu'on attend arrive`); waited[id] = s.day - d0; log.push(id); i++; tutorialSetup(i, s); };
  const build = type => { assert.equal(E.queueConstruction(s, { nationId: ME, provinceId: 't01', type }).ok, true, type); go(); ev(`build:${type}`); };
  const recruit = (where, type) => { const r = E.queueRecruitment(s, { nationId: ME, provinceId: where, type, lots: 1 }); assert.equal(r.ok, true, r.error); go(); ev(`recruit:${where}`); };
  const gestures = {
    bienvenue: () => ev('ok'), capitale: () => ev('select:t01'), date: () => ev('play'), pause: () => ev('pause'), or: () => ev('ok'), vivres: () => ev('food'),
    ferme: () => build('farm'), banque: () => build('bank'), recruter: () => recruit('t02', 'infantry'),
    deplacer: () => move(TUTO_MOVE.from, TUTO_MOVE.to), marche: run,
    grouper: () => {
      const members = TUTO_MOVE.group.map(id => ({ type: 'province', fromId: id, units: { ...E.availableForces(s, id, ME), warships: undefined } }));
      for (const m of members) delete m.units.warships;
      const r = E.queueGroup(s, map, { nationId: ME, toId: TUTO_MOVE.to, members, mode: 'rally', partial: true });
      assert.equal(r.ok, true, r.error); go(); ev(`group:${TUTO_MOVE.to}`);
    },
    'rendez-vous': run,
    attaquer: () => move(TUTO_BATTLE.attackFrom, TUTO_BATTLE.province), 'marche-guerre': run,
    bataille: () => ev(tutorialStepView(i, s).on.includes('battle-open') ? 'battle-open' : 'ok'), assauts: run,
    victoire: () => { texts.victoire = tutorialStepView(i, s).text; ev('ok'); },
    sauvage: () => ev(`select:${TUTO_WILD.province}`),
    'attaque-barbare': () => { const from = map.provinces.find(p => p.id === TUTO_WILD.province).landConnections.filter(id => s.provinces[id].ownerId === ME)
      .sort((a, b) => E.availableForces(s, b, ME).infantry - E.availableForces(s, a, ME).infantry)[0]; move(from, TUTO_WILD.province); },
    soumise: run, toutes: () => { texts.toutes = tutorialStepView(i, s).text; ev('ok'); },
    alliance: () => { assert.ok(s.diplomacy.proposals.some(p => p.from === 'roc-epine'), 'proposition faite'); assert.equal(E.respondToProposal(s, { from: 'roc-epine', accept: true }).ok, true); assert.ok(tutorialWaitDone(i, s), 'alliance conclue'); log.push('alliance'); i++; tutorialSetup(i, s); },
    navire: () => recruit(TUTO_SEA.from, 'warship'),
    convoi: () => move(TUTO_SEA.from, TUTO_SEA.to, 50, 2), traversee: run,
    bravo: () => ev('ok')
  };
  tutorialSetup(i, s);
  let guard = 0;
  while (i < stop && guard++ < 100) { const id = TUTORIAL_STEPS[i].id; assert.ok(gestures[id], `geste connu pour ${id}`); gestures[id](); }
  return { s, i, log, texts, waited, stop };
}
