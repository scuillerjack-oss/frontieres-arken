// V19.4 — Pastille de troupes touchable, provinces agrandies, PV et attaque en gros (docs/V19.4-cahier-des-charges.md).
// Bêta de Jack du 15/12/2026 : « En temps réel on n'a pas le temps : les PV et la puissance d'attaque sont trop petits […] on
// pourrait rendre la pastille de troupes cliquable […] la capitale de Valmorne est très petite ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import * as E from '../src/domain/game-engine.js';
import { RULES } from '../src/domain/constants.js';
import { regimentStats, provinceForce } from '../src/domain/combat.js';
import { continentMapV191, continentMapV19, mapById, mapOfState, CONTINENT_MAP_ID, ISLANDS_MAP_ID } from '../src/map/maps.js';
import { arkenV9Map } from '../src/map/arken-v9-map.js';
import { BADGE, badgeLayout, labelBoxes, measureTouch, referencePxPerUnit, touchFailures, TOUCH_EXEMPT, TOUCH_TARGET_PX, TOUCH_THRESHOLDS, viewScaleOf, ISLANDS_VIEW_SCALE } from '../src/presentation/map-touch.js';
import { troopSheetView, forceLines } from '../src/presentation/troop-sheet-view.js';
import { troopBadge } from '../src/presentation/map-am3-view.js';
import { recruitLotStatsHtml } from '../src/presentation/recruit-repair-view.js';
import { MAPS, capitalsOf, flagsOf } from '../tools/carte/mesure-touchable.mjs';
import { PRESENTATION_MODULES_V19_4, readSource, root } from './helpers/sources.js';

const read = p => readFileSync(join(root, p), 'utf8');
const continentV18 = mapById(CONTINENT_MAP_ID);
const K = referencePxPerUnit(); // px CSS par unité au zoom 1, paysage 915 × 412

// --- 1. Pastille plus grosse, zone tactile ≥ 44 px ------------------------------------------------------------------------
test('V19.4 : la pastille est un peu plus grosse (50 unités de haut contre 42, texte 36 contre 30)', () => {
  assert.equal(BADGE.height, 50); assert.equal(BADGE.font, 36);
  assert.ok(BADGE.height > 42 && BADGE.height <= 56, 'un peu plus grosse, pas trop');
  assert.match(read('v5.css'), /\.province-label \.troop-badge text\{fill:var\(--tone\);font:800 36px/);
});

test('V19.4 : zone tactile de la pastille ≥ 44 px CSS au zoom 1 en paysage 915 × 412, quels que soient le texte et les petites pastilles', () => {
  for (const text of ['0', '7', '40', '218', '≈250', '1,2k', '?'])
    for (const minis of [[], ['➜40'], ['🤝280'], ['80', '➜40', '🤝1,2k']]) {
      const L = badgeLayout(text, minis);
      assert.ok(L.hit.width * K >= TOUCH_TARGET_PX && L.hit.height * K >= TOUCH_TARGET_PX, `${text} ${minis}`);
      // la zone couvre la pastille et les petites pastilles (tout ce qui se voit se touche)
      for (const r of [L.pill, ...L.minis]) {
        assert.ok(r.x >= L.hit.x - 1e-9 && r.x + r.width <= L.hit.x + L.hit.width + 1e-9, `largeur ${text} ${minis}`);
        assert.ok(r.y >= L.hit.y - 1e-9 && r.y + r.height <= L.hit.y + L.hit.height + 1e-9, `hauteur ${text} ${minis}`);
      }
      // mais pas trop grande : au plus ~1,6 × la cible minimale en hauteur (le territoire doit rester touchable)
      assert.ok(L.hit.height * K <= 1.6 * TOUCH_TARGET_PX);
    }
});

// --- 2. Surface touchable de chaque province, sur les 4 cartes --------------------------------------------------------------
for (const [label, m] of MAPS) {
  test(`V19.4 : ${label} — chaque province reste touchable hors pastilles et hors étiquettes (seuils ${JSON.stringify(TOUCH_THRESHOLDS)})`, () => {
    const r = measureTouch(m, { capitals: capitalsOf(m), flags: flagsOf(m) });
    const bad = Object.values(r).filter(x => !TOUCH_EXEMPT.includes(x.id) && touchFailures(x).length).map(x => `${x.id} ${x.name} : ${touchFailures(x).join(', ')} ${JSON.stringify(x)}`);
    assert.deepEqual(bad, []);
  });
}

test('V19.4 : seuils — un vrai doigt (36 px d\'épaisseur, 4 cibles de 44 px hors pastille, 2 cibles libres) ; seule exception, l\'îlot mystérieux', () => {
  assert.equal(TOUCH_THRESHOLDS.touchSquare, 36);
  assert.equal(TOUCH_THRESHOLDS.touchable, 4 * 44 * 44);
  assert.equal(TOUCH_THRESHOLDS.free, 2 * 44 * 44);
  assert.deepEqual([...TOUCH_EXEMPT], ['p21']);
  // la mesure détecte bien une province trop petite : un carré de 30 px sous une pastille échoue
  const tiny = { provinces: [{ id: 'x', name: 'X', markerAnchor: { x: 100, y: 100 }, geometry: { points: [[75, 75], [125, 75], [125, 125], [75, 125]] } }] };
  assert.deepEqual(touchFailures(measureTouch(tiny, { viewScale: 1 }).x).sort(), ['free', 'touchSquare', 'touchable']);
});

test('V19.4 : AVANT, la capitale de Valmorne (super-continent) échouait ; après agrandissement, elle passe largement', () => {
  const r = measureTouch(continentMapV191, { capitals: capitalsOf(continentMapV191), flags: flagsOf(continentMapV191) }).c01;
  // mesures d'avant (V19.1.1, docs/V19.4-cahier-des-charges.md) : aire 8 474 px², carré inscrit 61 px.
  assert.ok(r.area >= 2 * 8474, `aire ${r.area}`);
  assert.ok(r.square >= 85, `carré ${r.square}`);
  assert.deepEqual(touchFailures(r), []);
});

// --- 3. Provinces agrandies : capitales du super-continent, carte entière des îles ----------------------------------------
const polyArea = pts => Math.abs(pts.reduce((n, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return n + x * y2 - x2 * y; }, 0)) / 2;
for (const [label, m] of [['V19.1', continentMapV191], ['V19', continentMapV19], ['V18.1', continentV18]]) {
  test(`V19.4 : super-continent ${label} — plus aucune province de nation sous 70 % de l'aire médiane (capitales agrandies)`, () => {
    const nat = m.provinces.filter(p => !p.wild), areas = nat.map(p => polyArea(p.geometry.points)).sort((a, b) => a - b), med = areas[Math.floor(areas.length / 2)];
    for (const p of nat) assert.ok(polyArea(p.geometry.points) >= .7 * med, `${p.id} ${p.name} : ${Math.round(polyArea(p.geometry.points))} < 70 % de ${Math.round(med)}`);
    // le repère (ville, cible des marches) reste dans la province
    for (const p of m.provinces) assert.ok(inside([p.markerAnchor.x, p.markerAnchor.y], p.geometry.points), p.id);
  });
}
function inside([x, y], pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }

test('V19.4 : même carte LOGIQUE qu\'avant sur les 4 cartes (identifiants, propriétaires, voisinages, repères, référence des marches)', () => {
  const fp = m => createHash('sha256').update(JSON.stringify(m.provinces.map(p => [p.id, p.initialOwner, p.markerAnchor.x, p.markerAnchor.y, [...p.landConnections].sort(), p.wild || false])
    .concat([[m.landDistanceReference ?? null]]))).digest('hex').slice(0, 16);
  // empreintes calculées sur main avant la V19.4 (commit 70b084ef) : seules les formes ont changé.
  assert.deepEqual({ v18: fp(continentV18), v19: fp(continentMapV19), v191: fp(continentMapV191), iles: fp(arkenV9Map) },
    { v18: '3ece8fea289af0af', v19: '3a7bed3cd335e5ec', v191: 'b4c00003386ebe76', iles: '26a556e0453a2ca8' });
});

test('V19.4 : les vieilles sauvegardes se rechargent sur la même carte logique (V18, V19, V19.1, îles)', () => {
  for (const [mapId, mapVersion, expected] of [[CONTINENT_MAP_ID, undefined, continentV18], [CONTINENT_MAP_ID, 19, continentMapV19], [CONTINENT_MAP_ID, 20, continentMapV191], [ISLANDS_MAP_ID, undefined, arkenV9Map]]) {
    const m = mapOfState({ mapId, mapVersion });
    assert.equal(m, expected);
  }
  // une partie V19.1 continue normalement après rechargement (durées de marche identiques : repères inchangés)
  const s = E.createRealtimeGame({ map: continentMapV191, playerNationId: 'valmorne', seed: 'v194-reload', difficulty: 'normal' });
  E.advanceDays(s, continentMapV191, 20);
  assert.ok(s.day >= 20);
});

test('V19.4 : toute la carte des îles est agrandie (× 1,6), icônes à taille inchangée ; le super-continent garde 1', () => {
  assert.equal(ISLANDS_VIEW_SCALE, 1.6);
  assert.equal(viewScaleOf(arkenV9Map), 1.6);
  for (const m of [continentMapV191, continentMapV19, continentV18]) assert.equal(viewScaleOf(m), 1);
  const src = read('src/presentation/ui/map-view.js');
  assert.match(src, /viewScale=viewScaleOf\(map\)/);
  assert.match(src, /'--ui',\(iconScale\(scale\)\/viewScale\)/);
});

// --- 4. Fiche « Troupes » ----------------------------------------------------------------------------------------------------
const ME = 'valmorne';
const game = () => {
  const s = E.createRealtimeGame({ map: continentMapV191, playerNationId: ME, seed: 'v194-troupes', difficulty: 'normal' });
  s.provinces.c01.units = { infantry: 200, cavalry: 10, armor: 2, artillery: 0 }; s.provinces.c01.wounds = { infantry: 300 };
  return s;
};
test('V19.4 : fiche Troupes d\'une de ses provinces — PV et attaque = ceux du combat (regimentStats), détail par type, blessés', () => {
  const s = game(), v = troopSheetView(s, continentMapV191, 'c01');
  const reg = regimentStats(provinceForce(s.provinces.c01));
  assert.equal(v.kind, 'own'); assert.equal(v.known, true);
  assert.equal(v.total.hp, reg.hp); assert.equal(v.total.damage, reg.damage); assert.equal(v.total.count, 212);
  assert.deepEqual(v.rows.map(r => [r.key, r.count]), [['infantry', 200], ['cavalry', 10], ['armor', 2]]);
  assert.equal(v.rows.reduce((n, r) => n + r.hp, 0), v.total.hp);
  assert.equal(v.total.wounded, reg.maxHp - reg.hp); assert.ok(v.total.wounded > 0);
  assert.equal(v.free, 212); assert.equal(v.leaving, 0);
});

test('V19.4 : fiche Troupes — renforts alliés (🤝) à part, jamais comptés comme les vôtres ; chez l\'allié, vos troupes (pastille verte) à part', () => {
  const s = game();
  s.diplomacy.treaties.push({ id: 'al-194', type: 'alliance', parties: [ME, 'roc-epine'], active: true, started: 1 });
  (s.stationed ||= []).push({ nationId: 'roc-epine', provinceId: 'c01', units: { infantry: 80, cavalry: 0, armor: 0, artillery: 0 }, warships: 0, wounds: {} });
  const v = troopSheetView(s, continentMapV191, 'c01');
  assert.equal(v.total.count, 212);
  assert.deepEqual(v.allies.map(a => [a.nationId, a.count]), [['roc-epine', 80]]);
  // chez l'allié : sa garnison d'un côté, vos troupes stationnées de l'autre
  s.stationed.push({ nationId: ME, provinceId: 'c06', units: { infantry: 60, cavalry: 0, armor: 0, artillery: 0 }, warships: 0, wounds: {} });
  const w = troopSheetView(s, continentMapV191, 'c06');
  assert.equal(w.kind, 'ally');
  assert.equal(w.mine.count, 60);
  assert.equal(w.total.count, forceLines(provinceForce(s.provinces.c06)).total.count);
  const b = troopBadge(s, continentMapV191, 'c06');
  assert.equal(b.mine, 60);
});

test('V19.4 : fiche Troupes ennemie — rien de caché ne fuite (hors de vue : inconnue, aucun chiffre) ; visible : mêmes chiffres que la fiche', () => {
  const s = game();
  const far = continentMapV191.provinces.find(p => p.initialOwner === 'oroel').id;
  const v = troopSheetView(s, continentMapV191, far);
  const badge = troopBadge(s, continentMapV191, far);
  if (!badge.known) {
    assert.equal(v.known, false); assert.deepEqual(v.rows, []); assert.equal(v.total.hp, 0); assert.equal(v.total.damage, 0);
    assert.match(v.note, /Hors de vue|retranchées/);
  }
  // une province ennemie voisine (visible, sans forteresse) : chiffres réels
  const near = continentMapV191.provinces.find(p => p.id === 'c01').landConnections.flatMap(id => continentMapV191.provinces.find(q => q.id === id).landConnections)
    .find(id => s.provinces[id].ownerId && s.provinces[id].ownerId !== ME && !s.provinces[id].buildings?.fort);
  if (near) {
    const n = troopSheetView(s, continentMapV191, near), nb = troopBadge(s, continentMapV191, near);
    assert.equal(n.known, nb.known);
    if (n.known) assert.equal(n.total.hp, regimentStats(provinceForce(s.provinces[near])).hp);
  }
  // retranchée dans une forteresse : inconnue
  const enemy = Object.keys(s.provinces).find(id => s.provinces[id].ownerId === 'roc-epine');
  s.provinces[enemy].buildings.fort = 1;
  const f = troopSheetView(s, continentMapV191, enemy);
  if (!troopBadge(s, continentMapV191, enemy).known) assert.equal(f.known, false);
});

test('V19.4 : fiche Troupes barbare — chiffres arrondis comme la pastille (jamais l\'effectif exact)', () => {
  const s = game(), id = Object.keys(s.barbarians.lands)[0];
  s.provinces[id].units = { infantry: 263, cavalry: 47, armor: 0, artillery: 0 };
  const v = troopSheetView(s, continentMapV191, id);
  assert.equal(v.kind, 'barbarian'); assert.equal(v.approx, true);
  for (const r of v.rows) { assert.equal(r.count % 5, 0); assert.equal(r.hp % 50, 0); assert.equal(r.damage % 10, 0); }
  assert.notEqual(v.rows.find(r => r.key === 'infantry').count, 263);
  assert.equal(v.total.hp % 50, 0);
});

// --- 5. Menu Recruter : PV et dégâts par lot, en gros, lus dans les règles ---------------------------------------------------
test('V19.4 : menu Recruter — chaque ligne montre en gros les PV, les dégâts et le prix d\'un lot, lus dans RULES (suit la V19.5)', () => {
  for (const k of ['infantry', 'cavalry', 'armor', 'artillery']) {
    const r = RULES.units[k], c = RULES.combat.units[k], html = recruitLotStatsHtml(k);
    assert.match(html, new RegExp(`${String(c.hp * r.amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} <small>PV</small>`));
    assert.match(html, new RegExp(`${String(c.damage * r.amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} <small>dégâts</small>`));
    assert.match(html, new RegExp(`${r.cost} <small>or</small>`));
  }
  const save = RULES.units.cavalry.cost; RULES.units.cavalry.cost = 25;
  try { assert.match(recruitLotStatsHtml('cavalry'), /25 <small>or<\/small>/); } finally { RULES.units.cavalry.cost = save; }
  const src = read('src/presentation/ui/province-sheet.js');
  assert.match(src, /\$\{recruitLotStatsHtml\(key\)\}<small>\$\{r\.amount\} par lot/);
  assert.match(read('v5.css'), /\.recruit-row \.lot-stats\{[^}]*font:800 1\.05rem/);
});

// --- 6. Branchements de l'interface (lus dans le code) --------------------------------------------------------------------
test('V19.4 : la pastille est touchable et ouvre la fiche Troupes ; le reste de la province ouvre toujours la fiche du territoire', () => {
  const mv = read('src/presentation/ui/map-view.js'), ps = read('src/presentation/ui/province-sheet.js'), css = read('v5.css');
  assert.match(mv, /class:'troop-hit',role:'button'/);
  assert.match(mv, /hitBox\.addEventListener\('click',event=>\{event\.stopPropagation\(\);if\(Date\.now\(\)<ignoreClickUntil\)return;troopTap\(d\.id\);\}\)/);
  assert.match(mv, /const troopTap = id => selectTroops\(id\)/);
  assert.match(mv, /group\.addEventListener\('click',\(\)=>\{if\(Date\.now\(\)<ignoreClickUntil\)return;selectProvince\(d\.id\);\}\)/);
  assert.match(css, /\.labels \.troop-hit\{pointer-events:auto/);
  assert.match(css, /\.troop-hit-area\{fill:#000;fill-opacity:0;pointer-events:all\}/);
  // en choix de destination (déplacer, grouper, rediriger), toucher la pastille = toucher la province
  assert.match(ps, /if\(\(redirecting&&redirectPick\)\|\|\(groupSel&&groupHooks\)\|\|moveSource\)return selectProvince\(id\);/);
  assert.match(ps, /if\(sheetMode==='troops'\)return showTroopSheet\(\);/);
  assert.match(ps, /sheetMode='province';setSelected\(id\)/);
  assert.match(ps, /territory:\(\)=>selectProvince\(id\)/);
  assert.match(ps, /move:startMove,group:\(\)=>groupHooks\?\.start\(\{type:'province',fromId:id\}\)/);
});

test('V19.4 : modules purs déclarés (cache hors ligne, liste des sources) et sans DOM', () => {
  const sw = read('sw.js');
  for (const p of PRESENTATION_MODULES_V19_4) {
    assert.ok(sw.includes(`'./${p}'`), p);
    assert.doesNotMatch(read(p), /document\.|window\.|querySelector/);
  }
  assert.ok(readSource('app.js').includes('showTroopSheet'));
});

// --- 7. Bêta du 20/12 : ce qui est EN COURS dans la province, bouton 🎯 Missions -------------------------------------------
import { provinceProjects, projectsChipsHtml } from '../src/presentation/projects-view.js';
import { missionsPanelHtml, missionsBadge, missionState } from '../src/presentation/missions-view.js';
import { createProfile as freshProfile, addMissionProgress, dailyMissions } from '../src/domain/profile.js';

test('V19.4 (20/12) : la fiche d\'une province montre les recrutements et constructions EN COURS (quantité, niveau, jours restants sur la durée)', () => {
  const s = game(), D = RULES.realtime.durations;
  s.provinces.c01.buildings.fort = 1;
  s.productionQueue.push({ kind: 'unit', type: 'armor', provinceId: 'c01', nationId: ME, amount: 2, remaining: 41, cost: 0, startDay: s.day });
  s.productionQueue.push({ kind: 'unit', type: 'infantry', provinceId: 'c01', nationId: ME, amount: 40, remaining: 12, cost: 0, startDay: s.day });
  s.productionQueue.push({ kind: 'building', type: 'fort', provinceId: 'c01', nationId: ME, amount: 1, remaining: 25, cost: 0, startDay: s.day });
  s.productionQueue.push({ kind: 'unit', type: 'infantry', provinceId: 'c01', nationId: 'roc-epine', amount: 99, remaining: 5, cost: 0 }); // pas à moi : jamais montré
  const list = provinceProjects(s, 'c01', ME);
  assert.deepEqual(list.map(x => x.text), [
    `⏳ 40 fantassins en formation : encore 12 j sur ${D.units.infantry} j`,
    `🏗 Forteresse niveau 2 en construction : encore 25 j sur ${D.buildings.fort} j`,
    `⏳ 2 blindés en formation : encore 41 j sur ${D.units.armor} j`]);
  assert.match(projectsChipsHtml(list), /<b>En cours<\/b>/);
  assert.equal(projectsChipsHtml([]), '');
  // une commande du jour pas encore mise en chantier est annoncée aussi
  s.orders.push({ id: 'o-194', kind: 'construction', type: 'farm', provinceId: 'c02', nationId: ME, status: 'pending', duration: 1 });
  assert.deepEqual(provinceProjects(s, 'c02', ME).map(x => x.text), [`🏗 Ferme niveau ${(s.provinces.c02.buildings.farm || 0) + 1} en construction : commandé, démarre au prochain jour (${D.buildings.farm} j)`]);
  // suit le moteur : un jour plus tard, un jour de moins
  E.advanceDays(s, continentMapV191, 1);
  assert.match(provinceProjects(s, 'c01', ME)[0].text, /encore 11 j sur/);
  const ps = read('src/presentation/ui/province-sheet.js');
  assert.match(ps, /\$\{mine\?safeEngine\(\(\)=>projectsChipsHtml\(provinceProjects\(state,selected\)\),''\):''\}/);
  assert.match(ps, /projectsChipsHtml\(provinceProjects\(state,id\)\.filter\(x=>x\.kind==='unit'\)\)/); // fiche Troupes : recrues en formation
});

test('V19.4 (20/12) : bouton 🎯 Missions comme Journal — les 5 missions du jour, état (à faire / en cours / réussie) et progression', () => {
  const date = '2026-12-20', p = freshProfile(), list = dailyMissions(date);
  assert.equal(list.length, 5);
  let html = missionsPanelHtml(p, date);
  assert.equal((html.match(/data-mission=/g) || []).length, 5);
  assert.equal((html.match(/data-mission-state="todo"/g) || []).length, 5);
  assert.equal(missionsBadge(p, date).text, '0/5');
  const first = list.find(m => !m.ad);
  addMissionProgress(p, date, { [first.metric]: first.target });
  const second = list.find(m => !m.ad && m.metric !== first.metric && m.target > 1);
  if (second) addMissionProgress(p, date, { [second.metric]: 1 });
  html = missionsPanelHtml(p, date);
  assert.match(html, new RegExp(`data-mission="${first.id}" data-mission-state="done"`));
  assert.match(html, /✔ Réussie/);
  if (second) assert.match(html, new RegExp(`data-mission="${second.id}" data-mission-state="progress"`));
  assert.equal(missionsBadge(p, date).text, '1/5');
  assert.equal(missionState({ done: false, progress: 0 }), 'todo');
  const index = read('index.html'), ui = read('src/presentation/ui/boosts-ui.js');
  assert.match(index, /<button id="missionsBtn" aria-label="Missions de la partie"><i aria-hidden="true">🎯<\/i><span>Missions<\/span>/);
  assert.ok(index.indexOf('id="missionsBtn"') < index.indexOf('id="journalBtn"'), 'à côté du Journal');
  assert.match(index, /<dialog id="missionsDialog"/);
  assert.match(ui, /\$\('#missionsBtn'\)\?\.addEventListener\('click',openMissions\)/);
  assert.match(ui, /syncMissionsButton\(\);\n\}/); // le compteur suit chaque mission accomplie
});

test('V19.4 : régression — la fiche du territoire s\'ouvre après la fiche Troupes (la ligne de dispatch ne mange pas les déclarations)', () => {
  assert.match(read('src/presentation/ui/province-sheet.js'), /if\(sheetMode==='troops'\)return showTroopSheet\(\);[^\n]*\n  const definition=province\(selected\),p=state\.provinces\[selected\]/);
});
