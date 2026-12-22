// V17.18.1 — trois bugs de la bêta de Jack (APK Android, Xiaomi, paysage), 01/12/2026.
// docs/V17-cahier-des-charges.md, section « V17.18.1 ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import {
  ZOOM_REFERENCE, mapScreenRect, seaBackdropMargin, wrapCopyCount, wrapMinZoom, wrapPeriod, wrapPeriodPx, wrapTransform, zoomOneScale
} from '../src/presentation/map-am3-view.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
// Marge de glisse de la carte (map-view.js, PAN_SLACK) : vérifiée plus bas pour rester en phase.
const PAN_SLACK_FOR_TESTS = .22;

// --- Bug 1 : voile noir sur la moitié de l'écran au dézoom ---------------------------------------------------------------
// Cause : au zoom minimal la carte n'occupe que 72 % de la hauteur et la marge de glisse verticale la laisse descendre ou
// monter : jusqu'à ~45 % du cadre n'était plus couvert (fond noir sur le téléphone). Le fond de mer autour de la carte couvre
// désormais tout l'écran à tous les zooms et à toutes les positions permises.
const FRAME = map.frame, PERIOD = wrapPeriod(FRAME), MAX_ZOOM = 3;
function geometry(viewport) {
  const cover = zoomOneScale(viewport, ZOOM_REFERENCE), content = { width: FRAME.width * cover, height: FRAME.height * cover };
  const minZoom = wrapMinZoom(viewport, FRAME, PERIOD, undefined, ZOOM_REFERENCE), periodPx = wrapPeriodPx(content.width);
  const copies = wrapCopyCount(viewport.width, periodPx * minZoom), margin = seaBackdropMargin(viewport, minZoom, cover);
  return { viewport, content, periodPx, copies, margin, pixelsPerUnit: cover, minZoom };
}
const covers = (r, v) => r.left <= 0.5 && r.top <= 0.5 && r.right >= v.width - 0.5 && r.bottom >= v.height - 0.5;

test('V17.18.1 bug 1 : la carte (fond de mer compris) couvre tout l’écran à tout zoom, carte poussée jusqu’aux bords et sur le raccord', () => {
  // Hauteurs du cadre de carte d'un téléphone couché (écran moins la barre système) et quelques autres formats.
  for (const viewport of [{ width: 915, height: 412 }, { width: 800, height: 360 }, { width: 1080, height: 480 }, { width: 740, height: 340 }, { width: 412, height: 860 }, { width: 1280, height: 800 }]) {
    const g = geometry(viewport);
    for (const z of [0, .02, .1, .3, .6, 1]) {
      const scale = g.minZoom + (MAX_ZOOM - g.minZoom) * z;
      for (const fx of [-.5, -.49, -.25, 0, .25, .49]) for (const fy of [-10, -1, 0, 1, 10]) {
        // Position extrême demandée par un glisser : wrapTransform la borne (vertical) et la boucle (horizontal).
        const t = wrapTransform({ scale, x: fx * g.periodPx * scale, y: fy * viewport.height }, viewport, g.content, MAX_ZOOM, g.minZoom, PAN_SLACK_FOR_TESTS, g.periodPx);
        const r = mapScreenRect(g, t);
        assert.ok(covers(r, viewport), `${viewport.width}×${viewport.height}, zoom ${t.scale.toFixed(3)}, x ${t.x.toFixed(0)}, y ${t.y.toFixed(0)} : ${JSON.stringify(r)}`);
      }
    }
  }
});

test('V17.18.1 bug 1 : AVANT (sans fond de mer), le bas ou le haut du cadre restait découvert au dézoom — le test ci-dessus le détecte', () => {
  const viewport = { width: 915, height: 412 }, g = { ...geometry(viewport), margin: 0 };
  const t = wrapTransform({ scale: g.minZoom, x: 0, y: 9999 }, viewport, g.content, MAX_ZOOM, g.minZoom, PAN_SLACK_FOR_TESTS, g.periodPx);
  const r = mapScreenRect(g, t);
  assert.ok(r.top > viewport.height * .4, `sans fond de mer, le haut de l'écran est découvert sur ${Math.round(r.top)} px`);
});

test('V17.18.1 bug 1 : le dessin pose le fond de mer sous la carte, et will-change n’est plus permanent sur la carte', () => {
  const view = read('src/presentation/ui/map-view.js'), css = read('v5.css'), app = read('app.js');
  assert.match(view, /PAN_SLACK = \.22\b/);
  assert.match(view, /svg\.replaceChildren\(defs,seaBackdrop\(\),base,/);
  assert.match(view, /svg\.replaceChildren\(d,seaBackdrop\(\),b,/, 'recalcul des copies (rotation de l’écran) : le fond de mer reste');
  assert.match(view, /seaMargin=seaBackdropMargin\(frameSize,minZoom,cover\)/);
  assert.match(view, /'pointer-events':'none'/, 'le fond de mer ne capte pas les touchers');
  assert.match(css, /#map\{overflow:visible\}/, 'le SVG laisse déborder son fond de mer');
  assert.doesNotMatch(css, /#map\{[^}]*will-change:transform/, 'will-change permanent : Chrome garderait l’échelle d’avant le dézoom');
  assert.match(css, /#map\.pinching\{will-change:transform\}/);
  assert.match(app, /classList\.add\('pinching'\)/);
  assert.equal((app.match(/classList\.remove\('pinching'\)/g) || []).length, 2);
});

// --- Bug 2 : ordres qui « ne passent pas » --------------------------------------------------------------------------------
// Causes : (a) un refus donné pendant qu'une fenêtre est ouverte s'affichait SOUS la fenêtre modale (invisible) ;
// (b) la fiche et la carte étaient redessinées chaque jour (1 s) : le bouton touché pouvait être remplacé sous le doigt ;
// (c) une commande de plusieurs troupes pouvait être payée à moitié avant un refus.
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { queueRecruitment, recruitmentBatchRefusal, recruitmentRefusal } from '../src/domain/game-engine.js';
import { UNDER_ATTACK_RECRUIT_REFUSAL } from '../src/domain/engine/orders.js';
import { PRESS_GUARD, refreshAllowed } from '../src/presentation/realtime-view.js';

const rtGame = () => createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v17-18-1' });

test('V17.18.1 bug 2 : commande de recrutement vérifiée en entier avant de payer (aucun or pris en cas de refus)', () => {
  const s = rtGame(), me = 'valmorne', cap = s.nations[me].capitalId;
  s.nations[me].treasury = 50;
  // 2 lots de fantassins (40 or) + 1 lot de cavaliers (20 or) = 60 or > 50 : refus AVANT tout paiement, avec la troupe en cause.
  const why = recruitmentBatchRefusal(s, { nationId: me, provinceId: cap, lotsByType: { infantry: 2, cavalry: 1 } });
  assert.match(why, /^Cavalerie : Trésor insuffisant/);
  assert.equal(s.nations[me].treasury, 50, 'rien n’est payé');
  assert.equal(recruitmentBatchRefusal(s, { nationId: me, provinceId: cap, lotsByType: { infantry: 2 } }), null);
  // Blindés sans usine : refus expliqué.
  assert.equal(recruitmentBatchRefusal(s, { nationId: me, provinceId: cap, lotsByType: { armor: 1 } }), 'Blindés : Usine requise');
  // Province assiégée : refus expliqué (et le même texte que le moteur).
  s.battles.push({ id: 'bx', provinceId: cap, defenderId: me, startDay: s.day, assaults: 1, nextAssaultDay: 1e9, attackers: [], totals: {} });
  assert.equal(recruitmentRefusal(s, { nationId: me, provinceId: cap, type: 'infantry', lots: 1 }), UNDER_ATTACK_RECRUIT_REFUSAL);
  const r = queueRecruitment(s, { nationId: me, provinceId: cap, type: 'infantry', lots: 1 });
  assert.equal(r.ok, false); assert.equal(r.error, UNDER_ATTACK_RECRUIT_REFUSAL); assert.equal(s.nations[me].treasury, 50);
  s.battles.length = 0;
  const ok = queueRecruitment(s, { nationId: me, provinceId: cap, type: 'infantry', lots: 2 });
  assert.equal(ok.ok, true); assert.equal(s.nations[me].treasury, 10, 'recrutement accepté : payé comme avant');
});

test('V17.18.1 bug 2 : le redessin quotidien attend que le doigt soit levé (et le clic qui suit), jamais plus de 2,5 s', () => {
  const t = 10000;
  assert.equal(refreshAllowed({ down: 0, lastDown: 0, lastUp: 0 }, t), true);
  assert.equal(refreshAllowed({ down: 1, lastDown: t - 200, lastUp: 0 }, t), false, 'doigt posé : on attend');
  assert.equal(refreshAllowed({ down: 0, lastDown: t - 300, lastUp: t - 50 }, t), false, 'doigt levé à l’instant : le clic arrive');
  assert.equal(refreshAllowed({ down: 0, lastDown: t - 400, lastUp: t - PRESS_GUARD.settleMs }, t), true);
  assert.equal(refreshAllowed({ down: 1, lastDown: t - PRESS_GUARD.maxHoldMs, lastUp: 0 }, t), true, 'doigt fantôme : on redessine quand même');
  const rt = read('src/presentation/ui/realtime-ui.js');
  assert.match(rt, /if \(days \|\| changed\) refreshDue = true;/);
  assert.match(rt, /if \(refreshDue && refreshAllowed\(press, t\)\) \{ refreshDue = false; refresh\(\); \}/);
  assert.match(rt, /trackPress\(\); \/\/ V17\.18\.1/);
});

test('V17.18.1 bug 2 : refus visibles dans la fenêtre ouverte ; fiche non remplacée si rien n’a changé ; province fixée à l’ouverture', () => {
  const base = read('src/presentation/ui/base.js'), sheet = read('src/presentation/ui/province-sheet.js'), css = read('v5.css');
  assert.match(base, /querySelectorAll\('dialog\[open\]'\)/);
  assert.match(base, /host\.append\(node\)/);
  assert.match(css, /#toast\.in-dialog\{position:fixed!important/);
  assert.match(sheet, /export function setSheetHtml\(node,html\)\{if\(!node\)return false;if\(node\.dataset\.html===html&&node\.childNodes\.length\)return false;/);
  assert.match(sheet, /setSheetHtml\(\$\('#sheetActions'\),/);
  assert.match(sheet, /setSheetHtml\(\$\('#sheetInfo'\),/);
  assert.doesNotMatch(sheet, /\$\('#sheetActions'\)\.innerHTML=/);
  const recruit = sheet.slice(sheet.indexOf('function openRecruit(){'), sheet.indexOf('function openBuild(){'));
  assert.match(recruit, /const where=selected;/);
  assert.doesNotMatch(recruit.replace('const where=selected;', ''), /\bselected\b/, 'la commande ne relit jamais la sélection au moment de confirmer');
  assert.match(recruit, /recruitmentBatchRefusal\(state,\{nationId:state\.playerNationId,provinceId:where,lotsByType:lots\}\)/);
  assert.match(recruit, /recruit-siege/);
  const build = sheet.slice(sheet.indexOf('function openBuild(){'));
  assert.match(build, /provinceId:where,type/);
});

// --- Bug 3 : navires de guerre qui repartent après une victoire ------------------------------------------------------------
// Cause : dockEscort (convoys.js) renvoyait l'escorte vers son port de départ dès que le point de port conquis n'avait pas de
// port CONSTRUIT (règle V10 / V13). En temps réel, l'escorte reste désormais sur place ; défaite : retour comme avant.
import { advanceDay, executePendingOrders } from '../src/domain/realtime/day.js';
import { queueMoveOrder } from '../src/domain/engine/orders.js';

const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
function naval({ attacker = 'valmorne', defender = 'roc-epine', from = 'p03', to = 'p07', garrison = 20, troops = 600, ships = 3 } = {}) {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v17-18-1-mer' });
  for (const id of NATIONS) { s.controllers[id] = 'human'; s.nations[id].food = { reserve: 1e12 }; }
  const a = s.provinces[from], d = s.provinces[to];
  a.ownerId = attacker; a.buildings.port = 1; a.warships = ships; a.units = { infantry: troops + 50, cavalry: 0, armor: 0, artillery: 0 }; a.wounds = {};
  d.ownerId = defender; d.buildings.port = 0; d.buildings.fort = 0; d.warships = 0; d.units = { infantry: garrison, cavalry: 0, armor: 0, artillery: 0 }; d.wounds = {};
  s.diplomacy.wars.push({ participants: [attacker, defender], active: true, started: s.turn });
  const r = queueMoveOrder(s, map, { nationId: attacker, fromId: from, toId: to, units: { infantry: troops }, warships: ships });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  return { s, attacker, from, to };
}
const playUntil = (s, done, max = 400) => { const d0 = s.day; while (!done() && s.day - d0 < max) advanceDay(s, map); return done(); };
const shipsHome = (s, nationId, to) => (s.transports || []).filter(t => t.nationId === nationId && t.returning && t.fromId === to && (t.warships || 0) > 0);

for (const who of ['valmorne', 'aurel']) {
  test(`V17.18.1 bug 3 : victoire par la mer (${who === 'valmorne' ? 'joueur' : 'IA'}) — les navires de guerre restent dans le port conquis, sans port construit`, () => {
    const { s, attacker, to } = naval({ attacker: who });
    const won = playUntil(s, () => s.provinces[to].ownerId === attacker && !(s.battles || []).some(b => b.provinceId === to));
    assert.ok(won, 'la province est prise');
    assert.equal(s.provinces[to].buildings.port, 0, 'aucun port construit');
    assert.ok(s.provinces[to].warships > 0, `les navires sont restés à quai (${s.provinces[to].warships})`);
    assert.equal(shipsHome(s, attacker, to).length, 0, 'aucun convoi de retour avec les navires');
    // Ils restent disponibles pour repartir tout de suite par mer depuis ce point de port.
    advanceDay(s, map); advanceDay(s, map);
    assert.ok(s.provinces[to].warships > 0);
  });
}

test('V17.18.1 bug 3 : défaite par la mer — les survivants (navires compris) rentrent à leur port de départ comme avant', () => {
  const { s, attacker, from, to } = naval({ garrison: 600, troops: 300, ships: 3 });
  const e0 = s.events.length;
  assert.ok(playUntil(s, () => s.events.slice(e0).some(e => e.type === 'convoy-arrived' && e.nationId === attacker && e.returning)), 'le convoi de retour arrive');
  assert.notEqual(s.provinces[to].ownerId, attacker, 'la défense a tenu');
  assert.ok(s.events.slice(e0).some(e => e.type === 'battle-retreat' && e.nationId === attacker && e.reason === 'repelled' && e.toId === from));
  assert.ok(s.provinces[from].warships > 0, 'les navires sont rentrés au port de départ');
  assert.equal(s.provinces[to].warships || 0, 0);
});

test('V17.18.1 bug 3 : règle écrite dans dockEscort (temps réel seulement ; tour par tour inchangé)', () => {
  const src = read('src/domain/engine/convoys.js');
  assert.match(src, /export function dockEscort\(state, map, provinceId, nationId, homeId, lane, turns\) \{[\s\S]{0,700}if \(state\.mode === 'realtime'\) return;/);
});

// --- Signalé par l'équipe V17.18 : la bulle d'aide cachait le bandeau « Rediriger » / déplacement / groupe --------------------
test('V17.18.1 : la bulle d’aide se place sous le bandeau de déplacement quand il est affiché', () => {
  const tuto = read('src/presentation/ui/tutorials.js'), css = read('v5.css');
  assert.match(tuto, /bubble\.classList\.toggle\('below-banner',Boolean\(under\)\)/);
  assert.match(tuto, /mo\.observe\(banner,\{attributes:true,attributeFilter:\['hidden'\]\}\)/);
  assert.match(css, /#tutorialBubble\.below-banner\{top:var\(--below\)!important;bottom:auto!important/);
});

// --- Relecture de la V17.18 (ajoutée à la V17.18.1) ------------------------------------------------------------------------
test('V17.18.1 : textes d’itinéraire cohérents (repart le jour même) ; V20 : « ＋ Grouper » appris dans le tutoriel', () => {
  const tuto = read('src/presentation/tutorial.js'), journal = read('src/domain/engine/journal.js'), ui = read('src/presentation/ui/realtime-ui.js');
  assert.doesNotMatch(tuto, /1 jour d’escale/);
  assert.doesNotMatch(journal, /repartent demain/);
  assert.match(journal, /vos troupes repartent aussitôt vers/);
  // V20 : « ＋ Grouper » s'apprend dans le tutoriel (chapitre « Bouger ») : il n'y est plus masqué.
  assert.match(ui, /\$\{token\.own \? '<button class="cancel" id="rtGroup">＋ Grouper<\/button>' : ''\}/);
});

test('V17.18.1 : version 17.18.1, cahier et retours de bêta à jour', () => {
  assert.equal(JSON.parse(read('package.json')).version, '23.0.0');
  assert.match(read('docs/V17-cahier-des-charges.md'), /## V17\.18\.1 — voile noir, ordres fiables, navires qui restent au port/);
  assert.match(read('docs/BETA-V17-retours-Jack.md'), /trois bugs urgents \(traités en V17\.18\.1\)/);
});
