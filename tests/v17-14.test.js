// V17.14 — capitales hors des ports pour chaque nation (demande de Jack du 30/11/2026). docs/V17-cahier-des-charges.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arkenV9Map as map, CAPITALS_V9 } from '../src/map/arken-v9-map.js';
import { START_UNITS } from '../src/domain/constants.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { createGameState, capitalOf } from '../src/state/create-game-state.js';
import { isPortPoint } from '../src/domain/engine/sea-routes.js';

const def = id => map.provinces.find(p => p.id === id);
test('V17.14 : en temps réel, toutes les capitales sont à l’intérieur des terres, sur leur île', () => {
  const s = createRealtimeGame({ map, playerNationId: 'oroel', seed: 'capitales' });
  assert.deepEqual(Object.fromEntries(Object.entries(s.nations).map(([id, n]) => [id, n.capitalId])), { ...CAPITALS_V9 });
  for (const [id, cap] of Object.entries(CAPITALS_V9)) {
    assert.equal(def(cap).initialOwner, id);
    assert.equal(def(cap).port, null, `${cap} n'a pas de port`);
    assert.ok(!isPortPoint(map, cap));
    assert.ok(def(cap).landConnections.some(n => def(n).port), `${cap} touche un port de sa nation`);
  }
  // Comme Valmorne : voisine des deux ports quand l'île le permet (Oroël : Nordhème ne touche que Glacenoire).
  for (const id of ['valmorne', 'roc-epine', 'noireflamme', 'aurel']) assert.equal(def(CAPITALS_V9[id]).landConnections.filter(n => def(n).port).length, 2, id);
});
test('V17.14 : la garnison de capitale suit la capitale ; Valmorne inchangée', () => {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'capitales-2' });
  assert.equal(s.provinces.p06.units.infantry, START_UNITS.capital.infantry);
  assert.equal(s.provinces.p05.units.infantry, START_UNITS.province.infantry);
  assert.equal(s.nations.valmorne.capitalId, 'p01');
});
test('V17.14 : le tour par tour (tests de non-régression) garde les anciennes capitales', () => {
  const s = createGameState({ map, playerNationId: 'valmorne', seed: 'tpt' });
  assert.deepEqual(Object.values(s.nations).map(n => n.capitalId), ['p01', 'p05', 'p09', 'p13', 'p17']);
  assert.equal(capitalOf(map, 'oroel'), 'p13'); assert.equal(capitalOf(map, 'oroel', true), 'p16');
});
