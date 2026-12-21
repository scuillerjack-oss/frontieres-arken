// V17.15 — retours de Jack du 30/11/2026 (15 h 46) : recrutement classé par puissance, artillerie renforcée, vitesse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RECRUIT_ORDER, RULES } from '../src/domain/constants.js';
import { root } from './helpers/sources.js';

const C = RULES.combat.units, U = RULES.units;
test('V17.15 : recrutement du moins puissant au plus puissant, et du moins cher au plus cher', () => {
  // V19.5 : le blindé (unité d'élite, 80 or) passe en bas, après le navire (65 or) ; l'ordre de puissance vaut pour les troupes
  // terrestres (le navire ne se bat qu'en mer : tests/v19-5-unites.test.js), l'ordre des prix pour toutes.
  assert.deepEqual(RECRUIT_ORDER, ['infantry', 'cavalry', 'artillery', 'warship', 'armor']);
  for (let i = 1; i < RECRUIT_ORDER.length; i++) assert.ok(U[RECRUIT_ORDER[i]].cost > U[RECRUIT_ORDER[i - 1]].cost, `${RECRUIT_ORDER[i]} plus cher (lot)`);
  const perUnit = RECRUIT_ORDER.filter(k => k !== 'warship').map(k => ({ k, hp: C[k].hp, dmg: C[k].damage, price: U[k].cost / U[k].amount }));
  for (let i = 1; i < perUnit.length; i++) {
    const a = perUnit[i - 1], b = perUnit[i];
    assert.ok(b.hp > a.hp && b.dmg > a.dmg, `${b.k} plus puissant que ${a.k}`);
    assert.ok(b.price > a.price, `${b.k} plus cher que ${a.k}`);
  }
  assert.match(readFileSync(join(root, 'src/presentation/ui/province-sheet.js'), 'utf8'), /sort\(\(\[a\],\[b\]\)=>RECRUIT_ORDER\.indexOf\(a\)-RECRUIT_ORDER\.indexOf\(b\)\)/);
});
test('V17.15 : artillerie plus puissante (V19.5 : 280 PV, 170 dégâts, 30 or ; V17.15 : 90 / 110 / 25)', () => {
  assert.deepEqual(C.artillery, { hp: 280, damage: 170 });
  assert.equal(U.artillery.cost, 30);
});
test('V17.15 : vitesse — le ×2 d’avant devient la normale (1 jour / s), le ×2 vaut l’ancien ×4 (0,5 s)', () => {
  assert.equal(RULES.realtime.clock.msPerDay, 1000);
  assert.equal(RULES.realtime.clock.fastMsPerDay, 500);
});
