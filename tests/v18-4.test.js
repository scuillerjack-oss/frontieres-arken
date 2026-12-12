// V18.4 — bêta de Jack du 12/12/2026 : messages qui restent affichés, messages trop au milieu, « Grouper » refait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay, executePendingOrders } from '../src/domain/realtime/day.js';
import { planGroup, queueGroup } from '../src/domain/realtime/joint.js';
import { NOTE_MAX, incomingBanners, proposalBanners, visibleBanners, BANNER_MS } from '../src/presentation/realtime-view.js';
import { GROUP_SHARES, groupBannerText, groupSummary, halfPossible, shareLabel, shareUnits, skipReasonText, unitTotal } from '../src/presentation/group-view.js';
import { TUTORIAL_GUIDE } from '../src/presentation/guide-input.js';
import { PRESENTATION_MODULES_V18_4, readSource, root } from './helpers/sources.js';

const read = p => readFileSync(join(root, p), 'utf8');
const ME = 'valmorne';
const game = seed => { const s = createRealtimeGame({ map, playerNationId: ME, seed: `v18-4-${seed}` }); for (const id of Object.keys(s.nations)) s.controllers[id] = id === ME ? 'human' : 'human'; return s; };
const names = { nation: id => ({ oroel: 'Oroël', noireflamme: 'Noireflamme' })[id] || id, province: id => map.provinces.find(p => p.id === id)?.name || id };

// --- 1. Messages qui restent affichés -----------------------------------------------------------------------------------
test('V18.4 bug : le bandeau du haut (#liveBar) ne reste plus affiché en temps réel (pause en double, armées en route, proposition en double)', () => {
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /function drawTicker\(\) \{\n  const bar = \$\('#liveBar'\);\n  if \(!bar\) return;\n  if \(realtimeOn\(\)\) \{ if \(!bar\.hidden\) bar\.hidden = true; lastTicker = ''; return; \}/);
  assert.match(read('v5.css'), /body\.rt-on \.live-bar\{display:none!important\}/, 'même si un autre code le rouvrait');
});
test('V18.4 bug : une bulle d’aide des premières parties ne reste plus sur la carte (rangée seule après 15 s de temps qui tourne)', () => {
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /export const HINT_MS = 15000;/);
  assert.match(ui, /if \(!isClockRunning\(clock\) \|\| !last\) return; \/\/ en pause/, 'en pause, elle attend');
  assert.match(ui, /if \(hintShown >= HINT_MS\) \{ b\.hidden = true; hintShown = 0; \}/);
  assert.match(ui, /drawHud\(\); drawDock\(\); drawTicker\(\); drawAlerts\(\);\n  hintTimeout\(t\);/, 'vérifié à chaque battement');
  assert.match(ui, /if \(!b \|\| b\.hidden \|\| inTutorial\(\)\) \{ hintShown = 0; hintKey = ''; return; \}/, 'jamais pendant le tutoriel');
});

// --- 2. Notifications plus petites, à droite -----------------------------------------------------------------------------
test('V18.4 : 2 notifications au plus, une ligne courte, 240 px, contre le bord droit ; le message entier reste au toucher et au Journal', () => {
  assert.equal(NOTE_MAX, 2);
  const list = [{ key: 'a', at: 0 }, { key: 'b', at: 100 }, { key: 'c', at: 200 }];
  assert.deepEqual(visibleBanners(list, 300).map(x => x.key), ['b', 'c']);
  assert.deepEqual(visibleBanners(list, BANNER_MS + 300).map(x => x.key), [], 'disparaissent seules');
  const s = game('notes');
  const inc = incomingBanners(s, [{ relation: 'foreign', kind: 'convoy', id: 'c1', nationId: 'oroel', toId: 'p03', arriveDay: 40 }], ME, names);
  assert.equal(inc[0].short, 'Oroël → Branvale', 'une ligne courte');
  assert.match(inc[0].text, /Flotte de Oroël en route vers Branvale · arrivée le/, 'le message entier est gardé');
  const props = proposalBanners([{ from: 'oroel', to: ME, action: 'alliance', turn: 3 }], names);
  assert.equal(props[0].short, 'Oroël propose une alliance');
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /<span>\$\{a\.short \|\| a\.text\}<\/span>/, 'la notification montre la version courte');
  assert.match(ui, /\$\('#noteText'\)\.textContent = a\.text;/, 'le toucher : le message entier');
  const pay = read('paysage.css'), v5 = read('v5.css');
  assert.match(pay, /\.rt-alerts\{top:max\(8px,var\(--st\)\);left:auto;right:calc\(var\(--side\) \+ 6px\);width:240px;bottom:auto\}/);
  assert.match(v5, /\.rt-note \.rt-alert-main,\.rt-grace \.rt-alert-main\{min-height:26px;padding:2px 6px;gap:5px;font-size:\.68rem/);
  assert.match(TUTORIAL_GUIDE.find(g => g.id === 'history').text, /Deux petites notifications/);
});

// --- 3. Grouper ----------------------------------------------------------------------------------------------------------
test('V18.4 Grouper : parts « Tout » / « 50 % », résumé et textes du bandeau à chaque phase', () => {
  assert.deepEqual([...GROUP_SHARES], [100, 50]);
  assert.equal(shareLabel(100), 'Tout'); assert.equal(shareLabel(50), '50 %');
  assert.deepEqual(shareUnits({ infantry: 101, cavalry: 1 }, 50), { infantry: 50, cavalry: 0, armor: 0, artillery: 0 });
  assert.equal(unitTotal(shareUnits({ infantry: 101, cavalry: 1 }, 100)), 102);
  assert.equal(halfPossible({ cavalry: 1 }), false, '50 % d’un seul cavalier : rien');
  const sum = groupSummary([{ type: 'province', fromId: 'p01' }, { type: 'province', fromId: 'p02' }, { type: 'province', fromId: 'p03' }], () => 80);
  assert.deepEqual(sum, { provinces: 3, armies: 0, troops: 240, count: 3 });
  assert.equal(groupBannerText('pick', sum), '⚑ Groupe : 3 provinces, 240 troupes · touchez-en d’autres');
  assert.equal(groupBannerText('dest', sum), '⚑ Touchez la destination · 240 troupes');
  assert.match(groupBannerText('pick', groupSummary([], () => 0)), /Touchez les provinces d’où partent vos troupes/);
  assert.equal(skipReasonText('route'), 'ne peut pas y aller');
});

test('V18.4 Grouper (moteur) : une seule armée suffit ; une armée qui ne peut pas y aller est mise de côté, les autres partent', () => {
  const s = game('partial');
  s.provinces.p02.units.infantry = 200;
  const one = planGroup(s, map, { nationId: ME, toId: 'p13', members: [{ type: 'province', fromId: 'p02', units: { infantry: 100 } }] });
  assert.equal(one.ok, true, one.error);
  // La destination elle-même et une province vide sont mises de côté, sans bloquer le groupe.
  const members = [{ type: 'province', fromId: 'p01', units: { infantry: 50 } }, { type: 'province', fromId: 'p02', units: { infantry: 100 } },
    { type: 'province', fromId: 'p04', units: {} }, { type: 'province', fromId: 'p03', units: { infantry: 10 } }];
  const plan = planGroup(s, map, { nationId: ME, toId: 'p03', members, partial: true });
  assert.equal(plan.ok, true, plan.error);
  assert.deepEqual(plan.legs.map(l => l.member.fromId).sort(), ['p01', 'p02']);
  assert.deepEqual(plan.skipped.map(x => [x.member.fromId, x.reason]).sort(), [['p03', 'here'], ['p04', 'empty']]);
  // Province sans trajet : sans `partial`, tout le groupe est refusé (comme avant) ; avec, elle reste et les autres partent.
  s.provinces.p20.ownerId = ME; s.provinces.p20.units.infantry = 30;
  const far = [...members.slice(0, 2), { type: 'province', fromId: 'p20', units: { infantry: 30 } }];
  const strict = planGroup(s, map, { nationId: ME, toId: 'p04', members: far });
  const loose = planGroup(s, map, { nationId: ME, toId: 'p04', members: far, partial: true });
  if (!strict.ok) {
    assert.equal(loose.ok, true, loose.error);
    assert.ok(loose.skipped.some(x => x.member.fromId === 'p20' && x.reason === 'route'));
  }
  const empty = planGroup(s, map, { nationId: ME, toId: 'p13', members: [], partial: true });
  assert.equal(empty.ok, false);
});

test('V18.4 Grouper (moteur) : 3 provinces, Tout et 50 %, vers une province ennemie → même jour d’arrivée, une seule attaque', () => {
  const s = game('trois');
  s.provinces.p01.units.infantry = 200; s.provinces.p02.units.infantry = 200; s.provinces.p04.units.infantry = 200;
  const members = [{ type: 'province', fromId: 'p01', units: shareUnits(s.provinces.p01.units, 100) }, { type: 'province', fromId: 'p02', units: shareUnits(s.provinces.p02.units, 50) },
    { type: 'province', fromId: 'p04', units: shareUnits(s.provinces.p04.units, 50) }];
  const r = queueGroup(s, map, { nationId: ME, toId: 'p13', members, mode: 'rally', partial: true });
  assert.equal(r.ok, true, r.error);
  assert.equal(new Set(r.legs.map(l => l.arriveDay)).size, 1, 'toutes arrivent le même jour');
  executePendingOrders(s, map);
  assert.ok(s.provinces.p02.units.infantry >= 100, '50 % : la moitié reste');
  while (s.day < r.arriveDay + 1) advanceDay(s, map);
  assert.ok(s.events.some(e => e.type === 'group-gathered' && e.provinceId === 'p13'));
  assert.ok(s.events.some(e => e.provinceId === 'p13' && ['assault', 'battle-start', 'conquest'].includes(e.type)), 'attaque à Oroël');
});

test('V18.4 Grouper (interface) : choisir les provinces et leur part → « Destination › » → n’importe quelle province → « Envoyer le groupe d’armées ici ? » Oui / Non', () => {
  const ui = readSource('src/presentation/ui/realtime-ui.js'), mv = read('src/presentation/ui/map-view.js');
  assert.match(ui, /function askShare\(id\)/); assert.match(ui, /data-gshare="\$\{sh\}"/); assert.match(ui, /id="gshareRemove">Retirer du groupe/);
  assert.match(ui, /if \(member\?\.type === 'province'\) askShare\(member\.fromId\);/, '« ＋ Grouper » sur une province : sa part est demandée tout de suite');
  assert.match(ui, /next\.textContent = 'Destination ›'/); assert.match(ui, /next\.disabled = !summary\.count \|\| !summary\.troops/);
  assert.match(ui, /highlight: \(\) => groupSel\.phase === 'pick' \? groupCandidates\(\) : groupDestinations\(\)/, 'phase 1 : vos provinces ; phase 2 : les destinations');
  assert.match(ui, /atteignables par AU MOINS une armée du groupe/, 'avant : seulement les provinces atteignables par TOUTES (souvent presque rien)');
  assert.match(ui, /Envoyer le groupe d’armées à \$\{province\(toId\)\.name\} \?/);
  assert.match(ui, /<button class="cancel" id="groupNo">Non<\/button><button class="primary" id="confirmGroup">Oui, envoyer<\/button>/);
  assert.match(ui, /id="groupRally" \$\{mode === 'rally' \? 'checked' : ''\}/, 'toutes le même jour, coché par défaut');
  assert.match(ui, /if \(groupSel && groupSel\.phase === 'dest'\) \{ openGroupDialog\(token\.toId\); return; \}/, 'en phase destination, toucher des troupes ne les ajoute plus');
  assert.match(mv, /groupSel&&groupHooks\?\.member\?\.\(d\.id\)\?'destination group-member'/, 'provinces du groupe en doré, toujours touchables');
  assert.match(TUTORIAL_GUIDE.find(g => g.id === 'group').text, /« Tout » ou « 50 % »[\s\S]*« Destination »[\s\S]*« Oui, envoyer »/);
});

test('V18.4 : module pur group-view.js (sans DOM, en cache hors ligne), version 18.4.0, cahier', () => {
  for (const f of PRESENTATION_MODULES_V18_4) {
    const src = read(f);
    assert.doesNotMatch(src, /document\.|window\.|localStorage|Math\.random|Date\.now/);
    assert.ok(read('sw.js').includes(`'./${f}'`), `${f} hors ligne`);
  }
  assert.equal(JSON.parse(read('package.json')).version, '18.4.0');
  assert.match(read('docs/V18.4-cahier-des-charges.md'), /## Réalisé/);
});

// --- Relecture indépendante (PR #70) --------------------------------------------------------------------------------------
import { journalEntry } from '../src/domain/engine/journal.js';
test('V18.4 relecture : une nouvelle bulle d’aide repart de 0 s (titre ou texte changé)', () => {
  const ui = readSource('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /const key = `\$\{\$\('#tutorialTitle'\)\?\.textContent \|\| ''\}\|\$\{\$\('#tutorialText'\)\?\.textContent \|\| ''\}`;\n  if \(key !== hintKey\) \{ hintKey = key; hintShown = 0; \}/);
});
test('V18.4 relecture : groupe d’une seule armée → journal au singulier (« Votre armée… »), plusieurs → « Vos armées… »', () => {
  const s = game('singulier');
  s.provinces.p02.units.infantry = 200;
  const r = queueGroup(s, map, { nationId: ME, toId: 'p03', members: [{ type: 'province', fromId: 'p02', units: { infantry: 100 } }], mode: 'rally' });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  assert.equal(s.rallies.at(-1).armies, 1);
  const planned = s.events.find(e => e.type === 'group-planned');
  assert.match(journalEntry(planned, map, ME).text, /^⚑ Votre armée est en route vers/);
  while (s.day < r.arriveDay + 1) advanceDay(s, map);
  const g = s.events.find(e => e.type === 'group-gathered');
  assert.equal(g.armies, 1);
  assert.match(journalEntry(g, map, ME).text, /^⚑ Votre armée est arrivée à .* lancez l’attaque/);
  assert.doesNotMatch(journalEntry(g, map, ME).text, /Vos armées/);
  assert.match(journalEntry({ ...g, armies: 3 }, map, ME).text, /^⚑ Vos armées sont réunies/);
  assert.match(journalEntry({ ...g, armies: undefined }, map, ME).text, /^⚑ Vos armées sont réunies/, 'ancienne sauvegarde : comme avant');
});
