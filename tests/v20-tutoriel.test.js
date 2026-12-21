// V20 — Tutoriel jouable sur sa propre mini-carte (docs/V20-tutoriel-carte-cahier-des-charges.md, demande de Jack du
// 15/12/2026 : « 90 % des joueurs ne liront pas ; le tutoriel MONTRE — un point, la carte qui bouge seule — et fait faire »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES } from '../src/domain/constants.js';
import { validateMapDefinition } from '../src/map/validate-map.js';
import { MAP_CHOICES, isKnownMapId, mapById, mapOfState, TUTO_MAP_ID, continentMapV191 } from '../src/map/maps.js';
import { arkenV9Map } from '../src/map/arken-v9-map.js';
import { tutoMap } from '../src/map/arken-tuto-map.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import * as E from '../src/domain/game-engine.js';
import { encodeSave, decodeRealtimeSave } from '../src/persistence/save-codec.js';
import { zoomOneScale } from '../src/presentation/map-am3-view.js';
import { createDayClock, daysPerSecond, setClockPaused } from '../src/presentation/realtime-clock.js';
import {
  TUTORIAL_STEPS, TUTORIAL_CHAPTERS, TUTORIAL_TIPS, TUTO_VERSION, TUTO_MAX_WORDS, TUTO_SAVE_KEY, TUTO_SPEED, TUTO_LAST_REQUIRED, TUTO_BATTLE, TUTO_WILD,
  createTutorialState, tutorialStepView, tutorialPhrases, wordCount, currentTarget, tutorialCamera, projectMapPoint, storeGame, loadTutorial,
  tutorialRequired, tutorialUpdatedSinceDone, markTutorialDoneVersion, TUTO_OFFER_KEY, TUTO_DONE_VERSION_KEY, tutorialSetup, chapterStart
} from '../src/presentation/tutorial.js';
import { SAVE_KEY } from '../src/presentation/guide-input.js';
import { readSource, flatSource, MAP_MODULES_V20 } from './helpers/sources.js';
import { playChapters } from './helpers/tutorial-play.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const R = RULES.realtime;
function memoryStorage() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), keys: () => [...m.keys()] }; }

test('V20 §1 : mini-carte dédiée — continent (Valmorne + voisin), bande barbare, île avec un port ; 3 nations, t01…t11', () => {
  assert.deepEqual(validateMapDefinition(tutoMap), { valid: true, errors: [] });
  assert.equal(tutoMap.id, 'arken-tuto'); assert.equal(TUTO_MAP_ID, 'arken-tuto');
  assert.deepEqual(tutoMap.nations.map(n => n.id), ['valmorne', 'oroel', 'roc-epine']);
  const ids = tutoMap.provinces.map(p => p.id);
  assert.deepEqual(ids, Array.from({ length: 11 }, (_, k) => `t${String(k + 1).padStart(2, '0')}`));
  for (const real of [arkenV9Map, continentMapV191]) assert.ok(real.provinces.every(p => !ids.includes(p.id)), 'jamais les identifiants des vraies cartes');
  assert.deepEqual(tutoMap.provinces.filter(p => p.wild).map(p => p.id), ['t10', 't11'], 'une bande barbare');
  assert.deepEqual(tutoMap.provinces.filter(p => p.port).map(p => p.id), ['t03', 't07'], 'un port de chaque côté du bras de mer');
  assert.deepEqual(tutoMap.maritimeRoutes, [['t03', 't07']]);
  const land = id => tutoMap.provinces.find(p => p.id === id).landmassId;
  assert.notEqual(land('t03'), land('t07'), 'l’île est de l’autre côté de la mer');
  assert.ok(tutoMap.provinces.find(p => p.id === 't04').landConnections.includes('t05'), 'Valmorne touche son voisin Oroël');
  assert.ok(tutoMap.provinces.find(p => p.id === 't10').landConnections.includes('t02'), 'et la bande barbare');
  assert.deepEqual(tutoMap.frame, arkenV9Map.frame, 'même cadre que les vraies cartes (même interface)');
  // Jamais proposée au menu, mais reconnue pour reprendre la partie d'entraînement.
  assert.ok(!MAP_CHOICES.some(c => c.id === TUTO_MAP_ID));
  assert.ok(isKnownMapId(TUTO_MAP_ID)); assert.equal(mapById(TUTO_MAP_ID), tutoMap); assert.equal(mapOfState({ mapId: TUTO_MAP_ID }), tutoMap);
  // La dérogation « tutorial » ne relâche pas les vraies cartes.
  assert.deepEqual(validateMapDefinition({ ...tutoMap, tutorial: false }).valid, false);
  assert.ok(validateMapDefinition(arkenV9Map).valid && validateMapDefinition(continentMapV191).valid);
  // Générée par les outils de la carte, dans le style des vraies cartes ; en cache hors ligne.
  assert.match(read('tools/carte/tuto-v20.py'), /même rendu/);
  const sw = read('sw.js');
  for (const f of [...MAP_MODULES_V20, 'assets/carte-arken-tuto.jpg']) assert.ok(sw.includes(`./${f}`), f);
});

test('V20 §1 : le vrai moteur tourne sur la mini-carte (Barbares, marches, mer)', () => {
  const s = createRealtimeGame({ map: tutoMap, playerNationId: 'valmorne', seed: 'v20' });
  assert.deepEqual(s.barbarians.wild, ['t10', 't11']);
  assert.ok(E.legalDestinations(tutoMap, s, 't03').some(x => x.id === 't07' && x.type === 'sea'));
  for (let d = 0; d < 60; d++) E.advanceDay(s, tutoMap);
  assert.equal(s.day, 61); assert.ok(!s.gameOver);
});

test('V20 §3 : six chapitres, obligatoires 1 à 4, chacun joué de bout en bout avec le vrai moteur', () => {
  assert.deepEqual(TUTORIAL_CHAPTERS.map(c => c.title), ['Premiers pas', 'Développer', 'Bouger', 'La guerre', 'Les Barbares', 'La mer et les alliés']);
  assert.equal(TUTO_LAST_REQUIRED, 3);
  for (let c = 0; c < TUTORIAL_CHAPTERS.length; c++) {
    const r = playChapters(c, c);
    assert.equal(r.i, r.stop, `chapitre ${c + 1} : ${r.log.join(' ')}`);
    assert.deepEqual(r.log, TUTORIAL_STEPS.filter(x => x.chapter === c).map(x => x.id));
    assert.ok(!r.s.gameOver);
  }
  const all = playChapters(0, 5);
  assert.equal(all.i, TUTORIAL_STEPS.length);
  const s = all.s, me = 'valmorne';
  assert.ok(s.provinces.t01.buildings.farm > 1 || s.productionQueue.some(q => q.type === 'farm'), 'ferme construite');
  assert.ok(s.rallies?.length || s.events.some(e => e.type === 'group-planned'), 'groupe ⚑ envoyé');
  assert.equal(s.provinces[TUTO_BATTLE.province].ownerId, me, 'guerre : Gué-du-Loup prise');
  assert.ok(s.diplomacy.wars.some(w => w.participants.includes(me) && w.participants.includes('oroel')) || s.events.some(e => e.type === 'war-declared' || e.war), 'guerre déclarée');
  assert.equal(s.provinces[TUTO_WILD.province].ownerId, me, 'terre barbare soumise');
  assert.ok(s.diplomacy.treaties.some(t => t.type === 'alliance' && t.parties.includes('roc-epine')), 'alliance par Oui');
  assert.ok(s.productionQueue.some(q => q.type === 'warship') || s.provinces.t03.warships > 2, 'navire commandé');
  assert.ok(Object.values(s.provinces).some((p, k) => p.stationed?.some?.(x => x.nationId === me)) || s.events.some(e => e.toId === 't07' || e.provinceId === 't07'), 'convoi arrivé sur l’île');
  assert.ok(all.waited.assauts >= 1, 'une vraie bataille (plusieurs assauts)');
});

test('V20 §2 : chaque bulle tient en une phrase de 15 mots au plus (étapes, cibles, ✓, variantes, bulles de vraie partie)', () => {
  const s = createTutorialState();
  const phrases = tutorialPhrases(s);
  // Variantes dynamiques : province prise / défense qui tient, terre barbare prise / tenue.
  const won = playChapters(0, 4).s;
  for (const [i, st] of TUTORIAL_STEPS.entries()) if (st.dynamic) for (const g of [s, won]) phrases.push([`${st.id}.variante`, tutorialStepView(i, g).text]);
  for (const t of Object.values(TUTORIAL_TIPS)) phrases.push([t.title, t.text]);
  assert.ok(phrases.length > 60);
  for (const [where, text] of phrases) assert.ok(wordCount(text) <= TUTO_MAX_WORDS, `${where} : ${wordCount(text)} mots — ${text}`);
  assert.equal(TUTO_MAX_WORDS, 15);
  assert.equal(wordCount('Touchez « Vérifier » sur la ligne Ferme 🌾.'), 6);
});

test('V20 §3 bis : une info utile (durée de construction / de recrutement) entourée UNE fois, lue dans les règles, avec « Suivant »', () => {
  const s = createTutorialState();
  const infos = TUTORIAL_STEPS.flatMap((st, i) => tutorialStepView(i, s).targets.filter(x => x.info && /duree/.test(x.info)).map(x => ({ st, x })));
  assert.deepEqual([...new Set(infos.map(({ x }) => x.info))].sort(), ['duree-construction', 'duree-navire', 'duree-recrutement']);
  const farm = infos.find(({ st }) => st.id === 'ferme').x, rec = infos.find(({ st }) => st.id === 'recruter').x;
  assert.match(farm.text, new RegExp(`${R.food.farmDays} jours`)); assert.match(rec.text, new RegExp(`${R.durations.units.infantry} jours`));
  assert.match(infos.find(({ st }) => st.id === 'banque').x.text, new RegExp(`${R.durations.buildings.bank} jours`));
  // Montrée une fois : déjà vue → la cible suivante (« Vérifier ») prend sa place.
  const targets = tutorialStepView(TUTORIAL_STEPS.findIndex(x => x.id === 'banque'), s).targets, visible = () => true;
  assert.equal(currentTarget(targets.slice(1), visible).info, 'duree-construction');
  assert.match(currentTarget(targets.slice(1), visible, ['duree-construction']).sel, /data-build="bank"/);
  // L'interface : élément de la fenêtre marqué, « Suivant » enregistre l'info vue dans la partie d'entraînement.
  const sheet = readSource('src/presentation/ui/province-sheet.js'), tu = flatSource('src/presentation/ui/tutorials.js');
  assert.match(sheet, /<span data-duration="farm">/); assert.match(sheet, /<span data-duration="\$\{key\}">/);
  assert.match(tu, /infos:\[\.\.\.seenInfos\(\),tutoItem\.info\]/);
});

test('V20 §2 : point pulsant, voile, seul l’élément visé est touchable, caméra qui glisse toute seule', () => {
  const html = read('index.html'), css = read('v5.css'), tu = flatSource('src/presentation/ui/tutorials.js'), mv = readSource('src/presentation/ui/map-view.js');
  assert.match(html, /<div id="tutoShade" hidden popover="manual"/); assert.match(html, /<div id="tutoDot" hidden popover="manual"/);
  assert.match(css, /#tutoDot\{[^}]*animation:tutoDot/); assert.match(css, /#tutoShade\{box-shadow:0 0 0 200vmax rgba\(4,12,20,\.42\)/);
  assert.match(tu, /document\.addEventListener\('click',guardTouch,true\);/);
  assert.match(tu, /event\.preventDefault\(\);event\.stopPropagation\(\);event\.stopImmediatePropagation\(\);/);
  assert.match(mv, /export function glideTo\(ids,free\)/); assert.match(mv, /svg\.style\.transition='transform \.9s/);
  assert.match(tu, /glideTo\(v\.focus,freeArea\(\)\)/);
});

test('V20 §6 : chaque étape a une cible visible à l’écran (915 × 412) après le mouvement de caméra', () => {
  const viewport = { width: 915, height: 412 }, cover = zoomOneScale(viewport), free = { x: 20, y: 150, width: 875, height: 412 - 150 - 48 };
  const inside = p => p.x >= free.x && p.x <= free.x + free.width && p.y >= free.y && p.y <= free.y + free.height;
  const anchor = id => tutoMap.provinces.find(p => p.id === id).markerAnchor;
  let checked = 0;
  for (const st of TUTORIAL_STEPS) {
    if (st.id === 'bienvenue') continue; // vue d'ensemble
    if (st.focus?.length) {
      const cam = tutorialCamera({ ids: st.focus, viewport, free, cover });
      for (const id of st.focus) { assert.ok(inside(projectMapPoint({ point: anchor(id), camera: cam, viewport, cover })), `${st.id} : ${id} à l’écran`); checked++; }
    }
    for (const t of st.targets.filter(x => x.province)) {
      const cam = tutorialCamera({ ids: [t.province], viewport, free, cover });
      assert.ok(inside(projectMapPoint({ point: anchor(t.province), camera: cam, viewport, cover })), `${st.id} : cible ${t.province}`); checked++;
    }
    const gesture = ![].concat(st.on).includes('ok') && st.clock !== 'run' && !st.until;
    if (gesture) assert.ok(st.targets.length, `${st.id} : un point à toucher`);
  }
  assert.ok(checked > 30, `${checked} positions vérifiées`);
});

test('V20 §5 : sauvegarde à part, la vraie partie jamais touchée ; TUTO_VERSION monte ; ancien tutoriel fini = pas forcé', () => {
  assert.ok(TUTO_VERSION >= 200);
  const store = memoryStorage(), s = createTutorialState();
  store.setItem(SAVE_KEY, 'VRAIE-PARTIE');
  assert.ok(storeGame(s, encodeSave, store));
  assert.equal(store.getItem(SAVE_KEY), 'VRAIE-PARTIE', 'la vraie partie reste intacte');
  const back = loadTutorial(t => decodeRealtimeSave(t).state, store);
  assert.equal(back.mapId, 'arken-tuto'); assert.equal(back.tutorialRun.version, TUTO_VERSION);
  assert.ok(store.getItem(TUTO_SAVE_KEY));
  // Ancien tutoriel terminé (version 198) : jamais forcé, l'accueil dit « Tutoriel (nouveau) ».
  const old = memoryStorage(); old.setItem(TUTO_OFFER_KEY, 'termine'); old.setItem(TUTO_DONE_VERSION_KEY, '198');
  assert.equal(tutorialRequired(old, false), false);
  assert.equal(tutorialUpdatedSinceDone(old), true);
  markTutorialDoneVersion(old); assert.equal(tutorialUpdatedSinceDone(old), false);
  assert.equal(tutorialRequired(memoryStorage(), false), true, 'premier lancement : obligatoire');
  assert.match(flatSource('src/presentation/ui/tutorials.js'), /Tutoriel \(nouveau\)/);
});

test('V20 §5 : aucune pub, Premium ni 🎁 dans le tutoriel ; ▶ en accéléré (vitesse réservée au tutoriel)', () => {
  assert.equal(TUTO_SPEED, 4);
  const c = createDayClock({ speed: 4 }); setClockPaused(c, false, 0);
  assert.equal(daysPerSecond(c), 4);
  assert.equal(daysPerSecond(Object.assign(createDayClock({ speed: 3 }), { paused: false })), 1, 'une autre vitesse retombe sur ×1');
  const ad = readSource('src/presentation/ui/ad-ui.js'), rt = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ad, /export const inTutorialNow = \(\) => isTutorial\(state\) \|\| tutoStep !== null;/);
  assert.ok(rt.indexOf("if (inTutorial() && mode !== 'pause')") < rt.indexOf("openPremium({ from: 'fast' })"));
  assert.doesNotMatch(TUTORIAL_STEPS.map(x => x.text).join(' '), /🎁|Premium|pub/);
});

test('V20 : scénario réglé pour réussir — garnison adaptée à l’armée, proposition de Roc-Épine, troupes au port', () => {
  const s = createTutorialState({ chapter: 3 });
  s.provinces.t04.units.infantry = 600;
  assert.ok(tutorialSetup(chapterStart(3), s));
  assert.ok(s.provinces.t05.units.infantry < 300 && s.provinces.t05.units.infantry > 200, 'environ 85 % de la moitié de l’armée');
  const a = createTutorialState({ chapter: 5 });
  assert.ok(tutorialSetup(chapterStart(5), a));
  assert.deepEqual(E.proposalsToAnswer(a, 'valmorne').map(p => [p.from, p.action]), [['roc-epine', 'alliance']]);
  assert.equal(tutorialSetup(chapterStart(5), a), false, 'pas deux fois');
  const k = TUTORIAL_STEPS.findIndex(x => x.id === 'convoi'); a.provinces.t03.units.infantry = 0;
  assert.ok(tutorialSetup(k, a)); assert.ok(a.provinces.t03.units.infantry > 0);
});

test('V20 §4 : les bulles de vraie partie gardent le même format (une phrase + le point) ; Barbares et mer renvoient aux chapitres 5 et 6', () => {
  assert.match(TUTORIAL_TIPS.barbares.text, /chapitre 5 du tutoriel/); assert.match(TUTORIAL_TIPS.mer.text, /chapitre 6 du tutoriel/);
  for (const [id, t] of Object.entries(TUTORIAL_TIPS)) assert.ok((t.text.match(/[.!?](\s|$)/g) || []).length <= 1, `${id} : une phrase`);
  const tu = flatSource('src/presentation/ui/tutorials.js'), sheet = readSource('src/presentation/ui/province-sheet.js');
  assert.match(tu, /if\(shown&&t\.target\)\{const el=document\.querySelector\(t\.target\)/);
  assert.match(sheet, /tip\('mer'\)/); assert.match(sheet, /tip\('barbares'\)/);
});

test('V20 : version 20.0.0, cahier rempli', () => {
  assert.equal(JSON.parse(read('package.json')).version, '21.0.2');
  assert.match(read('docs/V20-tutoriel-carte-cahier-des-charges.md'), /## Réalisé\n- /);
});

test('V20 relecture : vraie vitesse du tutoriel au bandeau ; rien de perdu des anciennes bulles (aide « ? ») ; point de bulle retiré à la fermeture', async () => {
  const rt = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(rt, /inTutorial\(\) \? `TUTORIEL · \$\{daysPerSecond\(clock\)\} J\/S`/); assert.doesNotMatch(rt, /TUTORIEL · 1 J\/S/);
  const { TUTORIAL_GUIDE } = await import('../src/presentation/guide-input.js');
  const g = id => TUTORIAL_GUIDE.find(x => x.id === id)?.text || '';
  assert.match(g('build-more'), /payé tout de suite et livré après sa durée/); assert.match(g('build-more'), /cache aussi vos troupes/); assert.match(g('build-more'), /artillerie/);
  assert.match(g('help-lock'), new RegExp(`${R.helpMission.days} jours`)); assert.match(g('help-lock'), /Trahir/);
  assert.match(g('joint'), /Attaque avec moi/); assert.match(g('joint'), /le même jour/);
  assert.match(g('rupture'), new RegExp(`${R.breakGrace.seconds} secondes`)); assert.match(g('rupture'), /combattre sur place/); assert.match(g('rupture'), /Traître/);
  assert.match(g('endgame'), /20 ans/); assert.match(g('endgame'), /victoire en alliance/);
  const tu = flatSource('src/presentation/ui/tutorials.js');
  assert.match(tu, /export function clearTipTarget\(\)\{clearTimeout\(tipTimer\);tipEl\?\.classList\.remove\('tuto-target'\);tipEl=null;\}/);
  assert.match(tu, /if\(b\.hidden\)clearTipTarget\(\);/);
});
