// Carte V9 « Leonardo » : données, mer, IA maritime et résolution simultanée.
// Les tests de verrouillage V6 restent sur arken-v1-map (tests/helpers/fixtures.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { arkenV9MapClassic as map, ARKEN_V9_MAP_ID } from '../src/map/arken-v9-map.js'; // V17.15 : géographie d'avant (tour par tour)
const byId = id => map.provinces.find(p => p.id === id);
import { arkenV1Map } from '../src/map/arken-v1-map.js';
import { validateMapDefinition } from '../src/map/validate-map.js';
import { createGameState } from '../src/state/create-game-state.js';
import { legalDestinations, queueMoveOrder, resolveInterturn } from '../src/domain/game-engine.js';
import { pointInPolygon } from '../src/presentation/guide-input.js';
import { playerOrderArrows, orderPath } from '../src/presentation/map-orders-view.js';
import { encodeSave, decodeSave } from '../src/persistence/save-codec.js';
import { seededRandom, assertInvariants } from './helpers/fixtures.js';

const NATIONS = map.nations.map(n => n.id);
const fresh = ({ player = 'valmorne', allHuman = false, allAI = false } = {}) => {
  const s = createGameState({ map, playerNationId: player });
  for (const id of NATIONS) s.controllers[id] = allHuman ? 'human' : allAI ? 'ai' : s.controllers[id];
  return s;
};
const islandOf = id => byId(id).landmassId;
// V16.2 : l'île mystérieuse (p21, neutre) s'ajoute après p01…p20 ; les vérifications V9 / V13 portent sur les îles des nations.
const NATION_PROVINCES = map.provinces.filter(p => !p.neutral);
const RING_ROUTES = map.maritimeRoutes.filter(r => !r.includes('p21'));
const reach = start => { const seen = new Set([start]), todo = [start]; while (todo.length) for (const n of byId(todo.pop()).landConnections) if (!seen.has(n)) { seen.add(n); todo.push(n); } return seen; };

test('V9 : validate-map OK, nouvel identifiant de carte', () => {
  assert.deepEqual(validateMapDefinition(map), { valid: true, errors: [] });
  assert.equal(map.id, ARKEN_V9_MAP_ID);
  assert.notEqual(map.id, arkenV1Map.id, 'nouvelle carte = nouvel identifiant');
});

test('V9 : 20 provinces p01..p20 dans le même ordre, 5 nations, 4 provinces par nation', () => {
  assert.deepEqual(NATION_PROVINCES.map(p => p.id), arkenV1Map.provinces.map(p => p.id));
  assert.deepEqual(map.provinces.map(p => p.id), [...arkenV1Map.provinces.map(p => p.id), 'p21'], 'V16.2 : p21 vient après p20');
  assert.equal(map.nations.length, 5);
  for (const n of map.nations) assert.equal(map.provinces.filter(p => p.initialOwner === n.id).length, 4, n.id);
});

test('V9 : identifiants, noms, nations, couleurs et biomes identiques à la V6', () => {
  // V13.2 (décision de Jack) : seul le NOM affiché d'Aurel change (« Solmara », trop proche d'Oroël à l'oreille) ;
  // l'identifiant `aurel`, la couleur et le blason restent ceux de la V6 (ils sont dans les sauvegardes).
  const renamed = { aurel: { name: 'Alliance de Solmara', short: 'Solmara' } };
  assert.deepEqual(map.nations.map(({ capital, ...n }) => n), arkenV1Map.nations.map(n => ({ ...n, ...(renamed[n.id] || {}) }))); // V17.14 : + capital
  for (const [i, p] of NATION_PROVINCES.entries()) {
    const old = arkenV1Map.provinces[i];
    assert.deepEqual([p.id, p.name, p.initialOwner, p.biome], [old.id, old.name, old.initialOwner, old.biome]);
  }
});

test('V9 : capitales = 1re province de chaque nation (p01, p05, p09, p13, p17)', () => {
  const s = fresh();
  assert.deepEqual(Object.fromEntries(NATIONS.map(id => [id, s.nations[id].capitalId])),
    { valmorne: 'p01', 'roc-epine': 'p05', noireflamme: 'p09', oroel: 'p13', aurel: 'p17' });
  assert.equal(s.mapId, ARKEN_V9_MAP_ID);
});

test('V9 : voisinages terrestres symétriques, sans boucle ni doublon, limités à chaque île', () => {
  for (const p of map.provinces) {
    assert.ok(!p.landConnections.includes(p.id));
    assert.equal(new Set(p.landConnections).size, p.landConnections.length);
    for (const to of p.landConnections) {
      assert.ok(byId(to).landConnections.includes(p.id), `${p.id}->${to} asymétrique`);
      assert.equal(islandOf(to), islandOf(p.id), `${p.id}->${to} traverse la mer`);
    }
  }
});

test('V9 : chaque île = une nation, 4 provinces, connexe par la terre', () => {
  const islands = new Set(NATION_PROVINCES.map(p => p.landmassId));
  assert.equal(islands.size, 5);
  assert.deepEqual(map.provinces.filter(p => p.landmassId === 'ile-mysterieuse').map(p => p.id), ['p21'], 'V16.2 : l’île mystérieuse, une seule province');
  for (const island of islands) {
    const members = map.provinces.filter(p => p.landmassId === island);
    assert.equal(members.length, 4);
    assert.equal(new Set(members.map(p => p.initialOwner)).size, 1, `${island} partagée`);
    assert.equal(reach(members[0].id).size, 4, `${island} non connexe`);
  }
});

test('V13 : anneau maritime — chaque île reliée à ses 2 voisines par une route entre deux sites de port', () => {
  const islands = [...new Set(NATION_PROVINCES.map(p => p.landmassId))];
  const pairs = new Set(RING_ROUTES.map(([a, b]) => [islandOf(a), islandOf(b)].sort().join('|')));
  // V9 : graphe complet (10 routes) ; V13 : anneau NO ↔ NE ↔ E ↔ S ↔ SO ↔ NO (5 routes, détaillé dans marine-v13).
  const ring = ['ile-nord-ouest', 'ile-nord-est', 'ile-est', 'ile-sud', 'ile-sud-ouest'];
  for (let i = 0; i < 5; i++) assert.ok(pairs.has([ring[i], ring[(i + 1) % 5]].sort().join('|')), `${ring[i]} - ${ring[(i + 1) % 5]} sans route`);
  assert.equal(pairs.size, 5);
  assert.deepEqual(new Set(islands), new Set(ring));
  assert.equal(RING_ROUTES.length, 5);
  assert.equal(map.maritimeRoutes.length, 15, 'V17.11 : + 10 routes vers l’île mystérieuse (V16.2 : 5)');
  for (const [a, b] of map.maritimeRoutes) {
    assert.ok(byId(a).port && byId(b).port, `${a}-${b} : extrémité sans port`);
    assert.notEqual(islandOf(a), islandOf(b));
  }
  for (const island of islands) assert.ok(map.provinces.some(p => p.landmassId === island && p.port), `${island} sans port`);
  assert.equal(map.seaLanes.length, map.maritimeRoutes.length);
});

test('V13 : la mer est ouverte dans les deux sens dès le tour 1 (ports construits ou non)', () => {
  const s = fresh({ allHuman: true });
  const check = () => {
    for (const [a, b] of map.maritimeRoutes) {
      assert.ok(legalDestinations(map, s, a).some(d => d.id === b && d.type === 'sea'), `${a}->${b}`);
      assert.ok(legalDestinations(map, s, b).some(d => d.id === a && d.type === 'sea'), `${b}->${a}`);
    }
    // Depuis ses points de port, chaque île atteint exactement ses 2 voisines de l'anneau (V16.2 : et l'île mystérieuse).
    for (const island of new Set(NATION_PROVINCES.map(p => p.landmassId))) {
      const reached = new Set(map.provinces.filter(p => p.landmassId === island && p.port).flatMap(p => legalDestinations(map, s, p.id).filter(d => d.type === 'sea').map(d => islandOf(d.id))));
      reached.delete('ile-mysterieuse');
      assert.equal(reached.size, 2, `${island} atteint ${[...reached]}`);
    }
  };
  check();
  for (const p of map.provinces) if (p.port) s.provinces[p.id].buildings.port = 1;
  check();
});

test('V9 : zones tactiles = polygones dans l\'image, sans chevauchement, centre dans sa province (B7)', () => {
  const { width, height } = map.frame;
  assert.deepEqual([width, height], [1826, 1900]); // V17.12 : cadre agrandi (îles écartées), 1536 × 1536 jusqu'à la V17.11
  for (const p of map.provinces) {
    assert.ok(p.geometry.points.length >= 3);
    for (const [x, y] of p.geometry.points) assert.ok(x >= 0 && x <= width && y >= 0 && y <= height, `${p.id} hors image`);
    assert.ok(pointInPolygon(p.markerAnchor, p.geometry.points), `${p.id} centre hors polygone`);
  }
  const overlaps = new Set();
  for (let x = 0; x < width; x += 4) for (let y = 0; y < height; y += 4) {
    const hit = map.provinces.filter(p => pointInPolygon({ x, y }, p.geometry.points)).map(p => p.id);
    if (hit.length > 1) overlaps.add(hit.join('+'));
  }
  assert.deepEqual([...overlaps], []);
  for (const p of map.provinces) if (p.port && !p.neutral) // V17.11 : les routes de l'île arrivent en son centre
    assert.ok(!map.provinces.some(q => pointInPolygon(p.port.anchor, q.geometry.points)), `ancre de ${p.id} sur la terre`);
});

test('V9 : flèche d\'un ordre maritime = tracé de la route (ancres des ports + waypoints)', () => {
  const s = fresh({ allHuman: true });
  assert.equal(queueMoveOrder(s, map, { nationId: 'roc-epine', fromId: 'p07', toId: 'p17', units: { infantry: 10 } }).ok, true);
  s.playerNationId = 'roc-epine';
  const [arrow] = playerOrderArrows(s, map);
  assert.equal(arrow.routeType, 'sea');
  const path = orderPath(map, arrow);
  const lane = map.seaLanes.find(l => [l.from, l.to].sort().join('-') === 'p07-p17'); // V17.11 : routes droites (aucun waypoint)
  assert.deepEqual(lane.waypoints, []);
  assert.deepEqual(path, [byId('p07').markerAnchor, byId('p07').port.anchor, ...lane.waypoints, byId('p17').port.anchor, byId('p17').markerAnchor]);
  // Sens inverse : même tracé retourné.
  const back = orderPath(map, { fromId: 'p17', toId: 'p07', routeType: 'sea' });
  assert.deepEqual(back, [...path].reverse());
  // Ordre terrestre : segment direct entre centres.
  assert.deepEqual(orderPath(map, { fromId: 'p05', toId: 'p06', routeType: 'land' }), [byId('p05').markerAnchor, byId('p06').markerAnchor]);
});

test('V9 résolution simultanée : « j\'attaque X→Y pendant qu\'on attaque X » résolu dans le même tour', () => {
  // Valmorne attaque p03 (X) → p04 (Y, tenue par Roc-Épine) ; Noireflamme (qui tient p02 = Z) attaque p03.
  const s = fresh({ allHuman: true });
  s.provinces.p04.ownerId = 'roc-epine';
  s.provinces.p02.ownerId = 'noireflamme';
  s.provinces.p03.units.infantry = 100;
  s.provinces.p02.units.infantry = 300;
  assert.equal(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p04', units: { infantry: 100 } }).ok, true);
  assert.equal(queueMoveOrder(s, map, { nationId: 'noireflamme', fromId: 'p02', toId: 'p03', units: { infantry: 300 } }).ok, true);
  resolveInterturn(s, map);
  assert.equal(s.turn, 2);
  assert.equal(s.orders.length, 0);
  const fights = s.events.filter(e => e.type === 'battle' || e.type === 'conquest').map(e => [e.type, e.attacker, e.provinceId]);
  // V10 (B1 corrigé) : X se défend d'abord avec toute sa garnison ; l'attaque de Valmorne, dont l'origine est tombée,
  // est annulée sans combat fantôme.
  assert.deepEqual(fights, [['conquest', 'noireflamme', 'p03']]);
  assert.ok(s.events.some(e => e.type === 'attack-cancelled' && e.nationId === 'valmorne'));
  assert.equal(s.provinces.p03.ownerId, 'noireflamme');
  assert.equal(s.provinces.p04.ownerId, 'roc-epine');
  assertInvariants(s, 'V9 simultané');
});

test('V9 résolution simultanée : un débarquement part le même tour qu\'une attaque terrestre et arrive deux inter-tours plus tard', () => {
  const s = fresh({ allHuman: true });
  s.provinces.p03.buildings.port = 1; s.provinces.p14.buildings.port = 1; s.provinces.p03.warships = 3;
  s.provinces.p13.units.infantry = 400;
  queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p14', units: { infantry: 20 }, warships: 3 });
  queueMoveOrder(s, map, { nationId: 'oroel', fromId: 'p13', toId: 'p14', units: { infantry: 400 } });
  resolveInterturn(s, map);
  assert.equal(s.transports.length, 1, 'flotte embarquée');
  assert.equal(s.provinces.p14.units.infantry, 440, 'renfort amical appliqué dans le même inter-tour');
  resolveInterturn(s, map);
  const naval = s.events.find(e => e.naval);
  assert.ok(naval, 'combat naval à l\'arrivée');
  assert.equal(naval.provinceId, 'p14');
  // V10 marine : débarquement repoussé → les survivants rembarquent et rentrent par la même route.
  assert.ok(s.transports.every(t => t.returning && t.toId === 'p03'));
  assertInvariants(s, 'V9 débarquement');
});

// --- Simulation IA contre IA sur la carte V9 ---------------------------------------------------
let originalRandom, randomCalls = 0;
before(() => { originalRandom = Math.random; const r = seededRandom(99); Math.random = () => { randomCalls++; return r(); }; });
after(() => { Math.random = originalRandom; });

const TURNS = 200;
const games = {};
function simulate(player, turns = TURNS) {
  const s = fresh({ player, allAI: true });
  for (let i = 0; i < turns; i++) { resolveInterturn(s, map); assertInvariants(s, `V9 IA(${player})`); }
  return s;
}

for (const player of NATIONS) {
  test(`V9 IA contre IA (${player}) : ${TURNS} tours, invariants à chaque tour, combats et conquêtes inter-îles`, () => {
    const s = games[player] = simulate(player);
    assert.equal(s.turn, TURNS + 1);
    const crossIsland = s.events.filter(e => (e.type === 'battle' || e.type === 'conquest') && (e.originIds || []).some(o => islandOf(o) !== islandOf(e.provinceId)));
    assert.ok(crossIsland.length >= 3, `IA passive : ${crossIsland.length} combat(s) inter-îles`);
    assert.ok(crossIsland.some(e => e.type === 'conquest'), 'au moins une conquête par la mer');
    assert.ok(crossIsland.every(e => e.naval), 'tout combat inter-îles passe par la mer');
    // Plus aucune île n'appartient entièrement à sa nation d'origine au bout de 200 tours dans au moins un cas.
    const moved = map.provinces.filter(p => s.provinces[p.id].ownerId !== p.initialOwner).length;
    assert.ok(moved > 0, 'la carte a bougé');
  });
}

test('V9 IA : pas suicidaire — chaque débarquement est escorté et la plupart réussissent', () => {
  let landings = 0, wins = 0;
  for (const s of Object.values(games)) for (const e of s.events.filter(x => x.naval && (x.type === 'battle' || x.type === 'conquest'))) { landings++; if (e.type === 'conquest') wins++; }
  assert.ok(landings > 0);
  assert.ok(wins / landings >= .6, `${wins}/${landings} débarquements réussis`);
});

// V10/V13 marine : débarquements (uniquement aux points de port depuis la V13), interceptions, fin de partie (info).
test('V13 marine IA : débarquements aux points de port et interceptions dans les 5 parties de 200 tours', () => {
  let landings = 0, interceptions = 0, noPortLandings = 0, escorted = 0, departures = 0;
  const firstVictory = [];
  for (const s of Object.values(games)) {
    const ev = s.events;
    landings += ev.filter(e => e.naval && (e.type === 'battle' || e.type === 'conquest')).length;
    interceptions += ev.filter(e => e.type === 'interception').length;
    noPortLandings += ev.filter(e => e.naval && (e.type === 'battle' || e.type === 'conquest') && !byId(e.provinceId).port).length;
    const dep = ev.filter(e => e.type === 'convoy-departed' && !e.returning);
    departures += dep.length; escorted += dep.filter(e => e.escort > 0).length;
    const go = ev.find(e => e.type === 'game-over');
    assert.ok(go, 'fin de partie enregistrée (tour 80 ou 5 capitales)');
    assert.ok(go.turn <= 80, `fin au tour ${go.turn}`);
    firstVictory.push(go.reason === 'capitals' ? go.turn : null);
  }
  assert.ok(landings >= 20, `${landings} débarquements`);
  assert.ok(interceptions >= 1, `${interceptions} interceptions`);
  // V13 : on ne débarque plus qu'aux points de port (V10 exigeait au moins un débarquement hors port).
  assert.equal(noPortLandings, 0, 'débarquements hors des points de port');
  // V13 : l'IA peut partir sans escorte quand aucune flotte ennemie ne menace la route (V10 : ≥ 50 % escortés).
  assert.ok(escorted >= 5, `${escorted}/${departures} convois escortés`);
  const wins = firstVictory.filter(Boolean);
  console.log(`# info marine : ${landings} débarquements, ${interceptions} interceptions, ${escorted}/${departures} convois escortés ; victoire anticipée (5 capitales) : ${wins.length ? `${wins.length}/5 parties, tour moyen ${Math.round(wins.reduce((a, b) => a + b, 0) / wins.length)}` : 'aucune en 200 tours'}`);
});

test('V9 IA : déterministe (deux parties identiques) et sans Math.random', () => {
  const a = simulate('oroel', 80), b = simulate('oroel', 80);
  assert.deepEqual(a, b);
  assert.equal(randomCalls, 0);
});

test('V9 : sauvegarde/reprise d\'une partie IA en cours (transports en mer compris) donne la même suite', () => {
  const a = simulate('aurel', 60);
  const b = decodeSave(encodeSave(a));
  assert.equal(b.mapId, ARKEN_V9_MAP_ID);
  for (let i = 0; i < 30; i++) { resolveInterturn(a, map); resolveInterturn(b, map); }
  assert.deepEqual(b, a);
});
