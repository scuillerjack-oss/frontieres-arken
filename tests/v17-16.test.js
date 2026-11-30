// V17.16 — un port par nation, routes vers toutes les nations, forteresses −3,33 % par niveau (demandes de Jack du 30/11/2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arkenV9Map as map, arkenV9MapClassic, PORTS_V9, CAPITALS_V9 } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { legalDestinations, routeTurns } from '../src/domain/engine/sea-routes.js';
import { fortReductionPct } from '../src/domain/combat.js';

const def = id => map.provinces.find(p => p.id === id);
test('V17.16 : un seul port par nation, voisin de sa capitale', () => {
  for (const n of map.nations) {
    const ports = map.provinces.filter(p => p.initialOwner === n.id && p.port).map(p => p.id);
    assert.deepEqual(ports, [PORTS_V9[n.id]], n.id);
    assert.ok(def(CAPITALS_V9[n.id]).landConnections.includes(PORTS_V9[n.id]), n.id);
  }
});
test('V17.16 : chaque port mène à toutes les autres nations et à l’île ; durées cohérentes (voisines < opposées < île)', () => {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'routes' });
  const ports = Object.values(PORTS_V9);
  for (const a of ports) {
    const sea = legalDestinations(map, s, a).filter(r => r.type === 'sea').map(r => r.id).sort();
    assert.deepEqual(sea, [...ports.filter(b => b !== a), 'p21'].sort(), a);
  }
  assert.equal(map.maritimeRoutes.length, 15);
  const days = (a, b) => routeTurns(a, b, 0, map) * RULES.realtime.durations.landPerSeaTurn;
  assert.equal(days('p03', 'p13'), 40); // Valmorne – Oroël, voisines sur la couronne
  assert.equal(days('p03', 'p09'), 60); // Valmorne – Noireflamme, opposées
  assert.equal(days('p03', 'p21'), 80); // vers l'île mystérieuse
  assert.equal(map.farSeaRoutes.length, 5);
});
test('V17.16 : forteresse −3,33 % de dégâts reçus par niveau, −10 % au niveau 3', () => {
  assert.deepEqual([1, 2, 3].map(l => fortReductionPct(l)), [3, 7, 10]); // affiché arrondi (3,33 % ; 6,67 % ; 10 %)
  assert.ok(Math.abs(1 / RULES.fortDefense[1] - (1 - 1 / 30)) < 1e-9 && Math.abs(1 / RULES.fortDefense[3] - .9) < 1e-9);
});
test('V17.16 : bonus de départ de Valmorne retiré (V17.17 : « bonus juste » — compensation au port des 4 autres nations)', () => {
  assert.equal(RULES.realtime.start.nation.valmorne, undefined);
  for (const [id, port] of [['roc-epine', 'p07'], ['noireflamme', 'p09'], ['oroel', 'p13'], ['aurel', 'p19']]) assert.ok(RULES.realtime.start.nation[id][port].infantry > 0, id);
});
test('V17.16 : la géographie d’avant reste disponible pour les tests du tour par tour', () => {
  assert.equal(arkenV9MapClassic.provinces.filter(p => p.port && !p.neutral).length, 10);
});
