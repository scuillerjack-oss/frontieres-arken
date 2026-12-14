// V19.1.1 — Correctif « effectifs » (bêta de Jack du 14/12/2026, 22 h) : « Dans une de mes provinces, on m'annonce qu'il me reste
// 280 troupes alors qu'en réalité je n'en ai plus. Juste après […] on m'annonce toujours 280 troupes, et cette fois j'en ai 80. »
// Tolérance zéro : chaque chiffre de troupes montré au joueur pour SES provinces est exact et à jour.
// Cahier : docs/V19.1.1-correctif-effectifs.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { continentMapV191 as map } from '../src/map/maps.js';
import * as E from '../src/domain/game-engine.js';
import { LAND_UNIT_TYPES } from '../src/domain/constants.js';
import { perceivedForce } from '../src/domain/vision.js';
import { troopBadge, troopBadges } from '../src/presentation/map-am3-view.js';
import { departuresText, provinceTroopBreakdown, provinceTroopView } from '../src/presentation/vision-view.js';
import { totalArmy } from '../src/presentation/overview-view.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const ME = 'aurel', ALLY = 'oroel', NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const inf = n => ({ infantry: n, cavalry: 0, armor: 0, artillery: 0 });
const garrison = p => LAND_UNIT_TYPES.reduce((n, k) => n + (p.units[k] || 0), 0) + (p.warships || 0);
const freeOf = (s, id, who = ME) => Object.values(E.availableForces(s, id, who)).reduce((a, b) => a + b, 0);
function game(seed = 'v19-1-1') {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed, difficulty: 'normal' });
  for (const id of NATIONS) s.controllers[id] = 'human'; // personne ne décide de lui-même
  for (const id of NATIONS) s.nations[id].food = { ...(s.nations[id].food || {}), reserve: 1e8 };
  return s;
}
const allied = s => s.diplomacy.treaties.push({ id: 'al-test', type: 'alliance', parties: [ME, ALLY], active: true, started: 1 });
const station = (s, nationId, provinceId, n) => {
  s.stationed = (s.stationed || []).filter(e => !(e.nationId === nationId && e.provinceId === provinceId));
  if (n) s.stationed.push({ nationId, provinceId, units: inf(n), warships: 0, wounds: { infantry: 0, cavalry: 0, armor: 0, artillery: 0, warship: 0 } });
};

test('V19.1.1 — le cas de Jack : « 280 alors qu’il y en a 0, puis toujours 280 alors qu’il y en a 80 »', () => {
  const s = game(); allied(s);
  // Une province du joueur vidée de ses troupes, où l'allié a envoyé 280 troupes en aide.
  s.provinces.c18.units = inf(0); station(s, ALLY, 'c18', 280);
  let b = troopBadge(s, map, 'c18');
  assert.equal(b.tone, 'own');
  assert.equal(b.text, '0', 'pastille verte « vos troupes » : 0 (avant : 280, les troupes de l’allié comptées comme les siennes)');
  assert.equal(b.allies, 280, 'les 280 de l’allié sont montrées à part (🤝)');
  assert.equal(provinceTroopView(s, map, 'c18').text, 'Régiment : aucune troupe', 'la fiche disait déjà la vérité : les deux se contredisaient');
  // Juste après : 80 de ses troupes arrivent, une partie de l'aide repart (200 restent) — 280 au total.
  s.provinces.c18.units = inf(80); station(s, ALLY, 'c18', 200);
  b = troopBadge(s, map, 'c18');
  assert.equal(b.text, '80', 'avant : toujours « 280 »');
  assert.equal(b.allies, 200);
  assert.equal(b.count + b.allies, garrison(s.provinces.c18) + 200, 'rien n’est caché : le total reste celui de la force qui défend');
});

test('V19.1.1 — troupes engagées dans un groupe ⚑ qui attend son départ : pastille = libres, « ➜ » = en partance, fiche explicite', () => {
  const s = game();
  s.provinces.c19.units = inf(280); s.provinces.c20.units = inf(40);
  const r = E.queueGroup(s, map, { nationId: ME, toId: 'b05', members: [{ type: 'province', fromId: 'c19', units: inf(280) }, { type: 'province', fromId: 'c20', units: inf(40) }], mode: 'rally', partial: true });
  assert.equal(r.ok, true, r.error);
  E.executePendingOrders(s, map);
  const o = s.orders.find(x => x.fromId === 'c20');
  assert.ok(o && o.departDay > s.day, 'Mirevent (plus proche) attend son jour de départ');
  assert.equal(s.provinces.c20.units.infantry, 40, 'ses 40 troupes sont encore sur place (elles défendent)');
  assert.equal(freeOf(s, 'c20'), 0, '« Déplacer » : 0 disponible');
  const b = troopBadge(s, map, 'c20');
  assert.equal(b.text, '0', 'pastille : 0 libre (avant : « 40 », alors que « Déplacer » en donnait 0)');
  assert.equal(b.leaving, 40);
  const t = provinceTroopBreakdown(s, 'c20', ME);
  assert.deepEqual({ mine: t.mine, free: t.free, leaving: t.leaving, others: t.others }, { mine: 40, free: 0, leaving: 40, others: 0 });
  const txt = departuresText(t, { province: id => map.provinces.find(p => p.id === id).name }, d => `jour ${d}`);
  assert.match(txt, new RegExp(`^➜ 40 troupes partent le jour ${o.departDay} vers Brumefange \\(groupe ⚑\\) · elles défendent la province d’ici là · libres ici : 0$`));
  assert.equal(departuresText(provinceTroopBreakdown(s, 'c17', ME), { province: String }, String), '', 'rien en partance : pas de ligne');
  // Le jour du départ, l'armée part : la pastille suit (plus rien en partance).
  while (s.orders.some(x => x.fromId === 'c20')) E.advanceDay(s, map);
  const after = troopBadge(s, map, 'c20');
  assert.equal(after.text, String(garrison(s.provinces.c20)));
  assert.equal(after.leaving, undefined);
});

test('V19.1.1 — chez un allié, mes troupes stationnées sont à part (vert), la pastille bleue ne compte que les siennes', () => {
  const s = game(); allied(s);
  const id = Object.keys(s.provinces).find(k => s.provinces[k].ownerId === ALLY);
  station(s, ME, id, 150);
  const b = troopBadge(s, map, id), total = Object.values(perceivedForce(s, map, ME, id).units).reduce((a, n) => a + n, 0);
  assert.equal(b.tone, 'ally');
  assert.equal(b.count, garrison(s.provinces[id]), 'bleu : troupes de l’allié seulement (avant : + mes 150)');
  assert.equal(b.mine, 150);
  assert.equal(b.count + b.mine, total);
});

test('V19.1.1 — sans renfort ni départ, la pastille ne change pas (format d’avant)', () => {
  const s = game();
  const b = troopBadges(s, map).c17;
  assert.deepEqual(b, { text: String(garrison(s.provinces.c17)), tone: 'own', known: true, count: garrison(s.provinces.c17) });
});

test('V19.1.1 — « Armée » (total en haut) : une armée qui prend la route ou qui monte à l’assaut compte toujours', () => {
  const s = game();
  s.provinces.c19.units = inf(280);
  const before = totalArmy(s, ME).total;
  const r = E.queueRouteOrder(s, map, { nationId: ME, fromId: 'c19', toId: 'b06', units: inf(280), warships: 0 });
  assert.equal(r.ok, true, r.error);
  E.executePendingOrders(s, map);
  assert.ok(s.marches.some(m => m.nationId === ME), 'l’armée est en marche');
  assert.equal(totalArmy(s, ME).total, before, 'avant : le total perdait les 280 troupes en marche');
  // Arrivée chez les Barbares : bataille en 3 assauts, l'armée est dans b.attackers.
  let guard = 0;
  while (!(s.battles || []).some(b => b.attackers.some(e => e.nationId === ME)) && s.marches.some(m => m.nationId === ME) && guard++ < 80) E.advanceDay(s, map);
  const battle = (s.battles || []).find(b => b.attackers.some(e => e.nationId === ME));
  assert.ok(battle, 'bataille ouverte en Terre barbare');
  {
    const engaged = battle.attackers.filter(e => e.nationId === ME).reduce((n, e) => n + LAND_UNIT_TYPES.reduce((a, k) => a + (e.units[k] || 0), 0), 0);
    const home = Object.values(s.provinces).filter(p => p.ownerId === ME).reduce((n, p) => n + garrison(p), 0);
    assert.equal(totalArmy(s, ME).total, home + engaged + (s.marches || []).filter(m => m.nationId === ME).reduce((n, m) => n + LAND_UNIT_TYPES.reduce((a, k) => a + (m.units[k] || 0), 0), 0),
      'les troupes à l’assaut comptent');
  }
});

test('V19.1.1 — fenêtres ouvertes : les effectifs suivent le moteur chaque jour (choix des forces, groupe, bataille, armée en route)', () => {
  const sheet = read('src/presentation/ui/province-sheet.js'), rt = read('src/presentation/ui/realtime-ui.js'), battles = read('src/presentation/ui/realtime-battles-ui.js');
  assert.match(sheet, /export function actionModal\(title,kicker,html\)\{const dialog=\$\('#actionDialog'\);if\(dialog\.open\)dialog\.close\(\);liveUpdate=null;/, 'une nouvelle fenêtre efface la mise à jour de la précédente');
  assert.match(sheet, /let available=availableForces\(state,fromId,state\.playerNationId\);/);
  assert.match(sheet, /setLiveUpdate\(\(\)=>\{if\(!box\.contains\(\$\('#confirmMove'\)\)\)return;const now=availableForces\(state,fromId,state\.playerNationId\);/, '« Préparer une attaque » : disponibles recalculés');
  assert.match(sheet, /<b data-avail="\$\{key\}">/);
  assert.match(rt, /function refresh\(\) \{[\s\S]*?refreshActionDialog\(\);[\s\S]*?if \(groupSel\) groupBanner\(\);/, 'redessin quotidien : fenêtre ouverte et bandeau du groupe');
  assert.match(rt, /setLiveUpdate\(\(\) => \{ if \(groupSel && unitTotal\(availableAt\(id\)\) !== total\) askShare\(id\); \}\);/);
  assert.match(rt, /<span id="rtUnitComp">/);
  assert.match(rt, /comp\.textContent = `\$\{tok\.known \? '👁' : '❔'\} \$\{tokenSheet\(tok, state\.day, names\)\.composition\}`/, 'fiche d’une armée en route : composition du jour');
  assert.match(battles, /if \(JSON\.stringify\(battleSummary\(state, now\)\) !== shown\) openBattle\(id, refresh\);/);
  // Aide envoyée chez un allié : le nombre de la fiche est celui de CETTE province (le verrou couvre toutes ses provinces).
  assert.match(sheet, /Aide envoyée à \$\{nation\(p\.ownerId\)\.short\} : \$\{Math\.min\(lock\.locked,landCount\(mineHere\)\)\} troupes/);
  // Pastilles secondaires dessinées sur la carte, et fiche « en partance ».
  assert.match(read('src/presentation/ui/map-view.js'), /\['leaving','leaving','➜','de vos troupes partent \(ordre donné, départ à venir\)'\]/);
  assert.match(sheet, /\$\{forcesHtml\}\$\{leavingChip\}/);
});

test('V19.1.1 — vérification générique : sur des parties simulées, pour chaque province du joueur, chaque jour, chiffre affiché = effectif réel', () => {
  let checked = 0;
  for (const [seed, me] of [['eff-a', 'aurel'], ['eff-b', 'oroel']]) {
    const s = E.createRealtimeGame({ map, playerNationId: me, seed, difficulty: 'normal' });
    for (const id of NATIONS) s.controllers[id] = 'ai'; // le joueur aussi joue seul : départs, aides, batailles, famine
    // Une alliance dès le départ (aides et troupes stationnées chez le joueur) et une guerre (batailles chez lui).
    const friend = me === 'aurel' ? 'oroel' : 'aurel', foe = 'valmorne';
    s.diplomacy.treaties.push({ id: 'al-gen', type: 'alliance', parties: [me, friend], active: true, started: 1 });
    s.diplomacy.wars.push({ participants: [foe, me], active: true, started: 1 });
    for (let d = 0; d < 700 && !s.gameOver; d++) {
      E.advanceDay(s, map);
      const badges = troopBadges(s, map, me);
      for (const id of Object.keys(s.provinces)) {
        const p = s.provinces[id];
        if (p.ownerId !== me) continue;
        const b = badges[id], own = garrison(p), others = (s.stationed || []).filter(e => e.provinceId === id && e.nationId !== me)
          .reduce((n, e) => n + LAND_UNIT_TYPES.reduce((a, k) => a + (e.units?.[k] || 0), 0) + (e.warships || 0), 0);
        const free = freeOf(s, id, me);
        assert.equal(b.count, free, `jour ${s.day}, ${id} : pastille = troupes libres`);
        assert.equal(b.count + (b.leaving || 0), own, `jour ${s.day}, ${id} : libres + en partance = garnison`);
        assert.equal(b.allies || 0, others, `jour ${s.day}, ${id} : alliés stationnés à part`);
        const v = provinceTroopView(s, map, id, me);
        const shown = (v.composition.match(/\d+/g) || []).reduce((n, x) => n + Number(x), 0);
        assert.equal(shown, own, `jour ${s.day}, ${id} : fiche = garnison`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000, `${checked} vérifications`);
});
