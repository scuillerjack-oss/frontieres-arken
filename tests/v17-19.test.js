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
  const ref = JSON.parse(read('tools/v17/empreintes-niveaux-v17.18.json'));
  assert.equal(Object.keys(ref.empreintes).length, 40, '10 graines × 2 niveaux × (IA seules, joueur)');
  assert.match(read('tools/v17/empreintes-niveaux.mjs'), /--verifier=/);
});
