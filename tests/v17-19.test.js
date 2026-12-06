// V17.19 — décisions de Jack du 01/12/2026 : niveau Facile simplifié (Normal et Difficile inchangés), Conquérant agressif
// mais pas précipité, Traître qui trahit « de l'intérieur », renvoi des troupes après une rupture d'alliance sans guerre au
// bout d'une dizaine de secondes réelles (compte à rebours visible), durée de partie.
// docs/V17-cahier-des-charges.md, section « V17.19 ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay } from '../src/domain/realtime/day.js';
import { difficultyText, humanPeaceBonus, humanSpared, levelOf } from '../src/domain/difficulty.js';
import { updateCoalition } from '../src/domain/engine/coalition.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const ME = 'valmorne', AI = ['roc-epine', 'noireflamme', 'oroel', 'aurel'];
function game({ seed = 'v17-19', difficulty, human = true } = {}) {
  const s = createRealtimeGame({ map, playerNationId: ME, seed, difficulty });
  for (const id of AI) s.controllers[id] = 'ai';
  s.controllers[ME] = human ? 'human' : 'ai';
  return s;
}
const war = (s, a, b) => s.diplomacy.wars.push({ active: true, participants: [a, b], started: s.turn });

// --- 1. Facile simplifié, Normal et Difficile inchangés ---------------------------------------------------------------
test('V17.19 Facile : réglages réservés au Facile, neutres en Normal et en Difficile', () => {
  const neutral = { humanGraceDays: 0, humanDefense: 1, humanHeroChance: 1, coalitionHumanExtra: 0, humanPreyWeight: 1, humanPeaceBonus: 0 };
  for (const d of ['normal', 'difficile']) {
    const lvl = levelOf({ difficulty: d });
    for (const [k, v] of Object.entries(neutral)) assert.equal(lvl[k], v, `${d}.${k}`);
    assert.deepEqual(Object.keys(RULES.difficulty[d]).filter(k => k in neutral), [], `${d} ne règle aucun réglage du Facile`);
  }
  const easy = levelOf({ difficulty: 'facile' });
  assert.equal(easy.humanGraceDays, 365, 'un an de répit');
  assert.ok(easy.humanDefense > 1 && easy.humanHeroChance < 1 && easy.coalitionHumanExtra > 0 && easy.humanPreyWeight < 1 && easy.humanPeaceBonus > 0);
});

test('V17.19 Facile : la première année, le joueur n\'est la cible d\'aucune IA (sauf guerre ouverte)', () => {
  const s = game({ difficulty: 'facile' });
  s.day = 300;
  assert.equal(humanSpared(s, ME), true);
  assert.equal(humanSpared(s, ME, true), false, 'guerre ouverte : plus de répit');
  assert.equal(humanSpared(s, 'roc-epine'), false, 'une IA n\'est jamais épargnée');
  s.day = 366;
  assert.equal(humanSpared(s, ME), false, 'après un an');
  const n = game({ difficulty: 'normal' }); n.day = 1;
  assert.equal(humanSpared(n, ME), false, 'Normal : aucun répit');
});

test('V17.19 Facile : en un an de vraie partie, aucune IA n\'attaque le joueur qui ne fait pas la guerre', () => {
  for (const seed of ['f1', 'f2', 'f3']) {
    const s = game({ seed, difficulty: 'facile' });
    const attacks = [];
    while (s.day <= 365) {
      const from = s.events.length;
      advanceDay(s, map);
      for (const e of s.events.slice(from)) if ((e.type === 'march-departed' && e.hostile) || (e.type === 'convoy-departed' && !e.returning && !(s.transports || []).find(t => t.id === e.convoyId)?.passage)) {
        if (s.provinces[e.toId]?.ownerId === ME && e.nationId !== ME && !s.diplomacy.wars.some(w => w.active !== false && w.participants.includes(ME) && w.participants.includes(e.nationId))) attacks.push(`${seed} j${s.day} ${e.nationId}`);
      }
    }
    assert.deepEqual(attacks, [], 'aucune attaque contre le joueur la première année');
  }
});

test('V17.19 Facile : coalition contre le joueur plus tardive ; trêve du joueur plus facile à obtenir', () => {
  const setup = difficulty => {
    const s = game({ difficulty });
    s.turn = 40;
    // Le joueur tient 7 provinces (3 d'avance sur la 2e) : coalition en Normal, pas en Facile (il en faut 9).
    for (const id of ['p05', 'p06', 'p07']) s.provinces[id].ownerId = ME;
    return s;
  };
  const n = setup('normal'); updateCoalition(n);
  const f = setup('facile'); updateCoalition(f);
  assert.equal(n.coalition?.target, ME, 'Normal : coalition contre le joueur');
  assert.equal(f.coalition, null, 'Facile : pas encore de coalition');
  const f2 = setup('facile');
  for (const id of ['p09', 'p10']) f2.provinces[id].ownerId = ME;
  updateCoalition(f2);
  assert.equal(f2.coalition?.target, ME, 'Facile : coalition à 9 provinces');
  assert.equal(humanPeaceBonus(game({ difficulty: 'facile' }), ME, 'oroel'), .3);
  assert.equal(humanPeaceBonus(game({ difficulty: 'normal' }), ME, 'oroel'), 0);
  assert.equal(humanPeaceBonus(game({ difficulty: 'facile' }), 'oroel', ME), 0, 'seulement les trêves proposées par le joueur');
});

test('V17.19 Facile : le texte du niveau l\'annonce ; empreintes Normal et Difficile gardées', () => {
  assert.match(difficultyText('facile'), /première année, aucune IA ne vous attaque/);
  assert.match(difficultyText('facile'), /trêves/);
  const ref = JSON.parse(read('tools/v17/empreintes-niveaux-v17.18.1.json'));
  assert.equal(Object.keys(ref.empreintes).length, 40, '10 graines × 2 niveaux × (IA seules, joueur)');
  assert.match(read('tools/v17/empreintes-niveaux.mjs'), /--verifier=/);
});

// --- Relecture V17.18.1 (chef de projet) : message #toast et navires restés dans un port conquis ------------------------
import { toastHost } from '../src/presentation/ui/base.js';
import { showGameStartAd } from '../src/presentation/ads.js';
import { createProfile } from '../src/domain/profile.js';
import { aiNavalOrders, regroupIdleFleets } from '../src/domain/engine/ai-naval.js';
import { isPortPoint, seaDestinations } from '../src/domain/engine/sea-routes.js';

test('V17.19 relecture : le message #toast ne va jamais dans la fenêtre de pub (supprimée à sa fermeture)', async () => {
  const dlg = id => ({ id, tagName: 'DIALOG' });
  const settings = dlg('settingsDialog'), ad = dlg('adOverlay'), shell = { id: 'mapShell' };
  const doc = { querySelectorAll: () => [settings, ad], querySelector: sel => sel === '#mapShell' ? shell : null };
  assert.equal(toastHost(doc), settings, 'la pub ouverte par-dessus est ignorée');
  const onlyAd = { querySelectorAll: () => [ad], querySelector: sel => sel === '#mapShell' ? shell : null };
  assert.notEqual(toastHost(onlyAd), ad);
  // Pub de test : un #toast qui s'y trouverait est remis sur la carte avant la suppression de la fenêtre.
  const toastNode = { id: 'toast' }, moved = [];
  const mapShell = { append: n => moved.push(n) };
  const fake = { body: { append() {} }, querySelector: sel => sel === '#mapShell' ? mapShell : null,
    createElement: () => ({ style: { setProperty() {} }, setAttribute() {}, addEventListener() {}, showModal() {}, close() {}, remove() { this.removed = true; },
      querySelector: sel => sel === '#toast' ? toastNode : null }) };
  const r = await showGameStartAd({ profile: createProfile(), doc: fake, ms: 5, enabled: false });
  assert.equal(r.shown, true);
  assert.deepEqual(moved, [toastNode], '#toast remis sur la carte');
  assert.match(read('src/presentation/ads.js'), /querySelector\('#toast'\)/);
});

function fleetGame() {
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'flotte' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'ai';
  for (const n of Object.values(s.nations)) n.treasury = 0;
  return s;
}
/** Un point de port de `owner` (sans port construit) face à un port d'une autre nation. */
function harborPair(s, owner) {
  for (const p of map.provinces.filter(x => s.provinces[x.id].ownerId === owner && isPortPoint(map, x.id))) {
    const d = seaDestinations(map, p.id).find(x => { const o = s.provinces[x.via]?.ownerId; return o && o !== owner && x.via === x.id; });
    if (d) return { p, d, foe: s.provinces[d.via].ownerId };
  }
  return null;
}
test('V17.19 relecture : une flotte IA restée dans un point de port sans port construit frappe encore (et intercepte)', () => {
  const s = fleetGame(), owner = 'roc-epine', pair = harborPair(s, owner);
  assert.ok(pair, 'paire de ports trouvée');
  const { p, d, foe } = pair;
  for (const prov of map.provinces) if (s.provinces[prov.id].ownerId === owner) { s.provinces[prov.id].buildings.port = 0; s.provinces[prov.id].warships = 0; }
  s.provinces[p.id].warships = 10;
  s.provinces[d.via].buildings.port = 1; s.provinces[d.via].warships = 1;
  war(s, owner, foe);
  const owned = map.provinces.filter(x => s.provinces[x.id].ownerId === owner);
  aiNavalOrders(s, map, owner, owned, owned.find(x => x.id !== p.id && isPortPoint(map, x.id)) || p, 1, () => true);
  const strike = s.orders.find(o => o.nationId === owner && o.navalStrike);
  assert.ok(strike, 'frappe navale lancée depuis le point de port sans port construit');
  assert.equal(strike.fromId, p.id);
});
test('V17.19 relecture : navires sans usage dans un port conquis non construit → retour vers la base navale', () => {
  const s = fleetGame(), owner = 'roc-epine';
  const owned = map.provinces.filter(x => s.provinces[x.id].ownerId === owner);
  // Un point de port étranger « conquis » relié par la mer à la base navale de Roc-Épine.
  const base = owned.find(x => isPortPoint(map, x.id));
  const taken = seaDestinations(map, base.id).map(d => map.provinces.find(x => x.id === d.id)).find(x => s.provinces[x.id].ownerId !== owner && isPortPoint(map, x.id) && seaDestinations(map, x.id).some(d => d.id === base.id));
  assert.ok(taken);
  s.provinces[base.id].buildings.port = 1;
  s.provinces[taken.id].ownerId = owner; s.provinces[taken.id].buildings.port = 0; s.provinces[taken.id].warships = 6;
  const mine = [...owned, taken];
  const orders = regroupIdleFleets(s, map, owner, mine, base, () => false);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].fromId, taken.id); assert.equal(orders[0].toId, base.id); assert.equal(orders[0].warships, 6);
  // Une côte en guerre au bout de ses routes : les navires restent (ils servent là).
  const s2 = fleetGame();
  s2.provinces[base.id].buildings.port = 1;
  s2.provinces[taken.id].ownerId = owner; s2.provinces[taken.id].buildings.port = 0; s2.provinces[taken.id].warships = 6;
  const foes = [...new Set(seaDestinations(map, taken.id).map(d => s2.provinces[d.id].ownerId).filter(o => o && o !== owner))];
  for (const f of foes) war(s2, owner, f);
  assert.equal(regroupIdleFleets(s2, map, owner, mine, base, () => false).length, 0);
});

// --- 4. Rupture d'alliance sans guerre : renvoi après ~10 secondes réelles -------------------------------------------
import { addStationed, graceDaysLeft, graceDaysOf, graceSecondsLeft, stationGraces, stationedOf } from '../src/domain/passage.js';
import { queueDiplomaticOrder } from '../src/domain/engine/diplomacy.js';
import { executePendingOrders } from '../src/domain/realtime/day.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { graceRows } from '../src/presentation/realtime-view.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { aiMemory, conquerorTired, planAIOrders } from '../src/domain/engine/ai.js';

const HOST = 'roc-epine';
const hostProvince = (s, id = HOST) => map.provinces.find(p => s.provinces[p.id].ownerId === id && s.nations[id].capitalId !== p.id).id;
function graceGame({ speed = 1, guest = ME, host = HOST, units = { infantry: 60 } } = {}) {
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'grace' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'human'; // personne ne décide tout seul pendant le test
  if (speed === 2) s.rt.speed = 2;
  s.diplomacy.treaties.push({ type: 'alliance', parties: [guest, host], active: true, started: s.turn });
  const where = hostProvince(s, host);
  addStationed(s, guest, where, { units });
  return { s, where };
}
const breakNow = (s, a = ME, b = HOST, extra = {}) => { assert.equal(queueDiplomaticOrder(s, { nationId: a, target: b, action: 'break', ...extra }).ok, true); executePendingOrders(s, map); };

test('V17.19 rupture sans guerre : les troupes restent 10 jours (10 s en ×1) puis rentrent, avec un événement de chaque côté', () => {
  const { s, where } = graceGame();
  breakNow(s);
  const ev = s.events.find(e => e.type === 'station-grace');
  assert.ok(ev, 'événement « station-grace »');
  assert.deepEqual([ev.nationId, ev.target, ev.days, ev.seconds, ev.provinceIds[0], ev.amount], [ME, HOST, 10, RULES.realtime.breakGrace.seconds, where, 60]);
  assert.equal(graceDaysLeft(s, ME, HOST), 10);
  assert.equal(graceSecondsLeft(s, ME, HOST), 10);
  let left = [];
  for (let i = 0; i < 9; i++) { advanceDay(s, map); left.push(graceSecondsLeft(s, ME, HOST)); assert.equal(stationedOf(s, ME).length, 1, `encore là au jour ${s.day}`); }
  assert.deepEqual(left, [9, 8, 7, 6, 5, 4, 3, 2, 1], 'le compte à rebours descend d\'une seconde par jour');
  advanceDay(s, map); advanceDay(s, map);
  assert.equal(stationedOf(s, ME).length, 0, 'renvoyées au bout du délai');
  const back = s.events.find(e => e.type === 'stationed-recalled' && e.afterGrace);
  assert.ok(back);
  assert.match(journalEntry(back, map, ME).text, /Fin du délai après la rupture avec Roc-Épine/);
  assert.match(journalEntry(ev, map, ME).text, /rentreront dans 10 secondes/);
  assert.match(journalEntry(ev, map, HOST).text, /quitteront vos terres dans 10 secondes/);
  assert.equal(s.stationGrace.length, 0, 'renvoi différé terminé, effacé');
});

test('V17.19 rupture sans guerre : en ×2, 20 jours (toujours ~10 secondes réelles)', () => {
  const { s } = graceGame({ speed: 2 });
  assert.equal(graceDaysOf(s), 20);
  breakNow(s);
  assert.equal(graceDaysLeft(s, ME, HOST), 20);
  assert.equal(graceSecondsLeft(s, ME, HOST, 2), 10);
  assert.equal(graceSecondsLeft(s, ME, HOST, 1), 20, 'repassé en ×1 : il reste 20 secondes');
  for (let i = 0; i < 19; i++) advanceDay(s, map);
  assert.equal(stationedOf(s, ME).length, 1);
  advanceDay(s, map); advanceDay(s, map);
  assert.equal(stationedOf(s, ME).length, 0);
});

test('V17.19 rupture sans guerre : déclarer la guerre pendant le compte à rebours → les troupes attaquent sur place (même au dernier jour)', () => {
  for (const wait of [3, 10]) {
    const { s, where } = graceGame({ units: { infantry: 400, armor: 30 } });
    breakNow(s);
    for (let i = 0; i < wait; i++) advanceDay(s, map);
    assert.equal(stationedOf(s, ME).length, 1, `encore là au jour ${s.day}`);
    assert.equal(queueDiplomaticOrder(s, { nationId: ME, target: HOST, action: 'war' }).ok, true);
    executePendingOrders(s, map);
    assert.ok(s.events.some(e => e.type === 'stationed-betrayal' && e.provinceId === where), `attaque sur place (attente ${wait} jours)`);
    assert.ok(!s.events.some(e => e.type === 'stationed-recalled' && e.afterGrace), 'pas renvoyées');
  }
});

test('V17.19 rupture sans guerre : vaut aussi pour les troupes de l\'IA chez le joueur ; alliance renouée = elles restent', () => {
  const { s, where } = graceGame({ guest: HOST, host: ME });
  breakNow(s, HOST, ME);
  assert.equal(graceDaysLeft(s, HOST, ME), 10);
  const mine = stationGraces(s, ME);
  assert.deepEqual(mine.map(g => [g.other, g.mine, g.amount, g.provinceIds[0]]), [[HOST, false, 60, hostProvince(s, ME)]]);
  assert.equal(where, hostProvince(s, ME));
  advanceDay(s, map);
  s.diplomacy.treaties.push({ type: 'alliance', parties: [HOST, ME], active: true, started: s.turn }); // alliance renouée
  for (let i = 0; i < 15; i++) advanceDay(s, map);
  assert.equal(stationedOf(s, HOST).length, 1, 'alliées de nouveau : elles restent');
  assert.equal((s.stationGrace || []).length, 0);
});

test('V17.19 rupture sans guerre : sauvegarde au milieu du compte à rebours (au bit près), anciennes sauvegardes', () => {
  const { s } = graceGame({ speed: 2 });
  breakNow(s);
  for (let i = 0; i < 4; i++) advanceDay(s, map);
  const copy = decodeRealtimeSave(encodeSave(s)).state, twin = structuredClone(s);
  for (let i = 0; i < 25; i++) { advanceDay(copy, map); advanceDay(twin, map); }
  assert.equal(encodeSave(copy), encodeSave(twin));
  const old = JSON.parse(encodeSave(createRealtimeGame({ map, playerNationId: ME, seed: 'old' })));
  assert.equal('stationGrace' in decodeRealtimeSave(JSON.stringify(old)).state, false, 'champ absent des anciennes sauvegardes');
  const bad = decodeRealtimeSave(JSON.stringify({ ...old, stationGrace: [{ nationId: ME }, null, { nationId: ME, host: HOST, until: 9 }], rt: { ...old.rt, speed: 7 } })).state;
  assert.deepEqual(bad.stationGrace.map(g => [g.nationId, g.host, g.until, g.days]), [[ME, HOST, 9, 10]]);
  assert.equal(bad.rt.speed, undefined);
});

test('V17.19 rupture sans guerre : compte à rebours affiché (texte, secondes selon la vitesse, interface branchée)', () => {
  const names = id => ({ [HOST]: 'Roc-Épine' })[id] || id, prov = id => `P(${id})`;
  const [mine] = graceRows([{ nationId: ME, host: HOST, other: HOST, mine: true, amount: 60, provinceIds: ['p05'], daysLeft: 8 }], names, prov, 1);
  assert.equal(mine.seconds, 8);
  assert.match(mine.text, /vos 60 troupes à P\(p05\) rentrent dans 8 s/);
  assert.match(mine.text, /déclarer la guerre/);
  const [theirs] = graceRows([{ nationId: HOST, host: ME, other: HOST, mine: false, amount: 60, provinceIds: ['p02'], daysLeft: 16 }], names, prov, 2);
  assert.equal(theirs.seconds, 8);
  assert.match(theirs.text, /quittent vos terres dans 8 s/);
  assert.match(graceRows([{ nationId: ME, host: HOST, other: HOST, mine: true, amount: 1, provinceIds: [], daysLeft: 0 }], names, prov)[0].text, /dans un instant/);
  const ui = read('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /stationGraces\(state, state\.playerNationId\)/);
  assert.match(ui, /data-grace/);
  assert.match(ui, /visibleBanners, graceRows\n\} from '\.\.\/realtime-view\.js'/, 'graceRows bien importé (sinon l\'écran plante à chaque battement)');
  assert.match(read('src/presentation/ui/diplomacy-screen.js'), /rentrent au bout de \$\{RULES\.realtime\.breakGrace\.seconds\} secondes/);
  assert.match(ui, /openDiplomacy\(b\.dataset\.grace\)/);
  assert.match(ui, /rt\.speed = 2/, 'la vitesse du joueur est donnée au moteur');
  assert.match(read('src/presentation/ui/province-sheet.js'), /grace-chip/);
});

test('V17.19 rupture sans guerre : un Conquérant IA dont les troupes prendraient la province déclare la guerre pendant le compte à rebours', () => {
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'grace-ai' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'ai';
  const ai = 'oroel', host = 'aurel';
  s.leaders[ai].archetype = 'conquerant';
  s.diplomacy.treaties.push({ type: 'alliance', parties: [ai, host], active: true, started: s.turn });
  const where = hostProvince(s, host);
  addStationed(s, ai, where, { units: { infantry: 600, armor: 60 } });
  breakNow(s, host, ai);
  assert.ok(graceDaysLeft(s, ai, host) > 0);
  planAIOrders(s, map, { only: ai });
  assert.ok(s.orders.some(o => o.kind === 'diplomacy' && o.action === 'war' && o.nationId === ai && o.target === host), 'guerre déclarée');
  executePendingOrders(s, map);
  assert.ok(s.events.some(e => e.type === 'stationed-betrayal' && e.nationId === ai && e.provinceId === where));
});

// --- 3. Traître : l'aide piégée, puis la guerre de l'intérieur ----------------------------------------------------------
test('V17.19 Traître : allié de sa marque, il envoie des troupes chez elle puis frappe de l\'intérieur', () => {
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'traitre' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'ai';
  const tr = 'oroel', mark = 'aurel';
  s.leaders[tr].archetype = 'traitre';
  s.turn = 20; s.day = 571;
  s.diplomacy.treaties.push({ type: 'alliance', parties: [tr, mark], active: true, started: 15 });
  for (const p of map.provinces) if (s.provinces[p.id].ownerId === tr) s.provinces[p.id].units.infantry += 400;
  const mem = aiMemory(s, tr); mem.mark = mark; mem.strikeTurn = 40;
  planAIOrders(s, map, { only: tr });
  const aid = s.orders.find(o => o.kind === 'move' && o.nationId === tr && s.provinces[o.toId]?.ownerId === mark);
  assert.ok(aid, 'troupes envoyées chez sa marque');
  assert.equal(aid.passage, true, 'par le droit de passage (comme une vraie aide)');
  assert.ok(!s.orders.some(o => o.kind === 'diplomacy' && o.nationId === tr && o.target === mark), 'il garde son masque');
  // Ses troupes sont en place depuis longtemps et prendraient la province : il rompt et déclare la guerre.
  s.orders = [];
  const where = hostProvince(s, mark);
  addStationed(s, tr, where, { units: { infantry: 900, armor: 80 } });
  mem.plantedDay = s.day - 200;
  s.day += 10;
  planAIOrders(s, map, { only: tr });
  const strike = s.orders.find(o => o.kind === 'diplomacy' && o.action === 'break' && o.nationId === tr && o.target === mark);
  assert.ok(strike && strike.war, 'rupture + guerre dans le même ordre');
  executePendingOrders(s, map);
  assert.ok(s.events.some(e => e.type === 'betrayal' && e.nationId === tr && e.target === mark));
  assert.ok(s.events.some(e => e.type === 'stationed-betrayal' && e.nationId === tr && e.provinceId === where), 'guerre de l\'intérieur');
});

test('V17.19 Traître : plus de fausses alliances ; caractères secrets et tirés au hasard par nation', () => {
  const T = RULES.realtime.ai.personality.traitre;
  assert.ok(T.maxAllies >= 3 && T.courtChance >= .5 && T.plant && T.plantWaitDays[1] < RULES.realtime.helpMission.days, 'il frappe avant la fin du verrou d\'aide');
  const seen = {};
  for (let i = 0; i < 12; i++) {
    const s = createRealtimeGame({ map, playerNationId: ME, seed: `car-${i}` });
    for (const [id, l] of Object.entries(s.leaders)) { assert.equal(l.revealed, false, 'secret au départ'); (seen[id] ||= new Set()).add(l.archetype); }
  }
  for (const id of AI) assert.ok(seen[id].size >= 3, `${id} change de caractère d'une partie à l'autre`);
});

// --- 2. Conquérant : agressif mais pas précipité, il souffle s'il s'épuise ------------------------------------------------
test('V17.19 Conquérant : épuisé, il souffle (pas de nouvelle proie, trêve proposée), puis repart', () => {
  const s = createRealtimeGame({ map, playerNationId: ME, seed: 'conq' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'ai';
  const c = 'oroel';
  s.leaders[c].archetype = 'conquerant';
  s.turn = 30; s.day = 871;
  assert.equal(conquerorTired(s, c), false);
  const owned = map.provinces.filter(p => s.provinces[p.id].ownerId === c);
  const keep = owned.map(p => ({ ...s.provinces[p.id].units }));
  for (const p of owned) for (const k of Object.keys(s.provinces[p.id].units)) s.provinces[p.id].units[k] = Math.floor(s.provinces[p.id].units[k] * .4);
  s.day += 1;
  assert.equal(conquerorTired(s, c), true, 'force tombée à 40 % : épuisé');
  war(s, c, 'aurel'); s.diplomacy.wars.at(-1).started = 25;
  planAIOrders(s, map, { only: c });
  assert.ok(s.orders.some(o => o.kind === 'diplomacy' && o.action === 'ceasefire' && o.nationId === c && o.target === 'aurel'), 'il propose la trêve');
  assert.ok(!s.orders.some(o => o.kind === 'diplomacy' && o.action === 'war' && o.nationId === c), 'aucune nouvelle guerre');
  owned.forEach((p, i) => { s.provinces[p.id].units = { ...keep[i] }; });
  s.day += 1;
  assert.equal(conquerorTired(s, c), false, 'reposé : il repart');
  const P = RULES.realtime.ai.personality.conquerant;
  assert.ok(P.margin > .85 && P.warMargin > .78 && P.maxFronts === 2 && P.anyPrey, 'pas précipité, mais toujours toute la carte pour proie');
});

// --- 5 et 6. Durée de partie, tutoriel ---------------------------------------------------------------------------------
test('V17.19 tutoriel : étape « Rompre une alliance », durée de partie juste (1 h 30), version montée', async () => {
  const { TUTORIAL_STEPS, TUTO_VERSION } = await import('../src/presentation/tutorial.js');
  assert.ok(TUTO_VERSION >= 192);
  const ids = TUTORIAL_STEPS.map(x => x.id), step = TUTORIAL_STEPS.find(x => x.id === 'rupture');
  assert.ok(step && ids.indexOf('rupture') === ids.indexOf('aide-bloquee') + 1);
  assert.match(step.text, new RegExp(`${RULES.realtime.breakGrace.seconds} secondes`));
  assert.match(step.text, /Traître/);
  assert.match(TUTORIAL_STEPS.find(x => x.id === 'fin').text, /environ 2 h/); // V17.20 : 20 ans (≈ 2 h ; 1 h 30 en 15 ans)
  assert.doesNotMatch(TUTORIAL_STEPS.find(x => x.id === 'fin').text, /3 h/);
});

// Relecture PR #64 (bloquant) : en Facile, le Traître ne trahit pas le joueur pendant l'année de répit, par aucun chemin
// (marque « mûre », aide piégée, rupture préparée, compte à rebours après rupture).
function weakAllyOfTraitor(seed, difficulty) {
  const s = createRealtimeGame({ map, playerNationId: ME, seed, difficulty });
  for (const id of AI) s.controllers[id] = 'ai';
  s.controllers[ME] = 'human';
  const tr = 'roc-epine';
  s.leaders[tr].archetype = 'traitre';
  s.diplomacy.treaties.push({ type: 'alliance', parties: [ME, tr], active: true, started: 0 });
  for (const p of map.provinces) if (s.provinces[p.id].ownerId === ME) for (const k of Object.keys(s.provinces[p.id].units)) s.provinces[p.id].units[k] = Math.floor(s.provinces[p.id].units[k] * .4);
  return { s, tr };
}
const betrayalsOfPlayer = (s, tr, upTo) => {
  const out = [];
  while (s.day <= upTo && !s.gameOver) {
    const from = s.events.length;
    advanceDay(s, map);
    for (const e of s.events.slice(from)) if ((e.type === 'betrayal' && e.nationId === tr && e.target === ME) || (e.type === 'stationed-betrayal' && e.nationId === tr && e.defender === ME)
      || (e.type === 'alliance-broken' && e.nationId === tr && e.target === ME)) out.push(`j${s.day} ${e.type}`);
  }
  return out;
};
test('V17.19 Facile : le Traître allié d\'un joueur faible ne le trahit pas avant le jour 365', () => {
  for (let i = 0; i < 6; i++) {
    const { s, tr } = weakAllyOfTraitor(`repit-${i}`, 'facile');
    assert.deepEqual(betrayalsOfPlayer(s, tr, 365), [], `graine repit-${i}`);
  }
  // Contre-épreuve : en Normal, la même situation finit souvent en trahison la première année (mesuré : 26 parties sur 30).
  let normal = 0;
  for (let i = 0; i < 6; i++) { const { s, tr } = weakAllyOfTraitor(`repit-${i}`, 'normal'); if (betrayalsOfPlayer(s, tr, 365).length) normal++; }
  assert.ok(normal >= 3, `Normal : ${normal} trahisons sur 6`);
});
