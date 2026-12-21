// V19.5 — Unités rééquilibrées (docs/V19.5-cahier-des-charges.md) : dans le menu Recruter, du plus faible (en haut) au plus
// fort (en bas), et le plus fort est aussi le plus cher. Fantassins inchangés, blindés = la troupe la plus puissante.
// Chaque troupe a un contre (aucune troupe « piège », aucune qui rend les autres inutiles), l'IA recrute toutes les troupes,
// les sauvegardes gardent leurs effectifs, les textes lisent les règles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAND_UNIT_TYPES, RECRUIT_ORDER, RULES, START_UNITS } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { provinceForce, regimentStats, resolveBattle, totalHp } from '../src/domain/combat.js';
import { aiRecruitType, armyGoldByType, recruitMixOf } from '../src/domain/engine/ai.js';
import { foodConsumption, foodProduction, rationOf } from '../src/domain/realtime/food.js';
import { decodeRealtimeSave } from '../src/persistence/save-codec.js';
import { continentMapV191, mapOfState } from '../src/map/maps.js';
import { TUTORIAL_GUIDE as GUIDE } from '../src/presentation/guide-input.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const LAND = RECRUIT_ORDER.filter(k => LAND_UNIT_TYPES.includes(k));
const U = k => RULES.units[k], C = k => RULES.combat.units[k];
const mult = (s, t) => RULES.combat.multipliers[s]?.[t] ?? 1;
const lotHp = k => U(k).amount * C(k).hp, lotDmg = k => U(k).amount * C(k).damage;
// PV et dégâts « moyens » d'un lot : face à un ennemi qui aligne autant de chaque troupe terrestre.
const avg = f => LAND.reduce((n, t) => n + f(t), 0) / LAND.length;
const effHp = k => lotHp(k) / avg(t => mult(t, k)), effDmg = k => lotDmg(k) * avg(t => mult(k, t));
const unitGold = k => U(k).cost / U(k).amount;

test('V19.5 : menu Recruter — chaque ligne nettement plus forte (PV et dégâts du lot) ET plus chère que celle du dessus', () => {
  assert.deepEqual(LAND, ['infantry', 'cavalry', 'artillery', 'armor']);
  for (let i = 1; i < LAND.length; i++) {
    const [a, b] = [LAND[i - 1], LAND[i]];
    assert.ok(U(b).cost > U(a).cost, `${b} plus cher que ${a}`);
    assert.ok(lotHp(b) >= 1.1 * lotHp(a), `PV du lot ${b} (${lotHp(b)}) nettement au-dessus de ${a} (${lotHp(a)})`);
    assert.ok(lotDmg(b) >= 1.1 * lotDmg(a), `dégâts du lot ${b} (${lotDmg(b)}) nettement au-dessus de ${a} (${lotDmg(a)})`);
    assert.ok(effHp(b) > effHp(a), `PV moyens (multiplicateurs) : ${b} ${Math.round(effHp(b))} > ${a} ${Math.round(effHp(a))}`);
    assert.ok(effDmg(b) > effDmg(a), `dégâts moyens (multiplicateurs) : ${b} ${Math.round(effDmg(b))} > ${a} ${Math.round(effDmg(a))}`);
  }
  // Le blindé (élite) est tout en bas, le plus cher de tout le menu ; le navire de guerre (mer seulement) juste au-dessus.
  assert.equal(RECRUIT_ORDER.at(-1), 'armor');
  assert.equal(RECRUIT_ORDER.at(-2), 'warship');
  assert.ok(U('armor').cost > U('warship').cost && U('warship').cost > U('artillery').cost);
  assert.ok(C('armor').damage > C('warship').damage, 'le blindé frappe plus fort qu\'un navire');
});

test('V19.5 : chiffres décidés — fantassins inchangés, blindés la troupe la plus puissante', () => {
  const lot = k => [U(k).cost, lotHp(k), lotDmg(k)];
  assert.deepEqual(lot('infantry'), [20, 200, 100]);
  assert.deepEqual(lot('cavalry'), [25, 230, 115]);
  assert.deepEqual(lot('artillery'), [30, 280, 170]);
  assert.deepEqual(lot('armor'), [80, 550, 350]);
  // Spécificités gardées : cavalerie plus rapide, multiplicateurs, usine requise.
  assert.ok(RULES.realtime.durations.cavalryLand < RULES.realtime.durations.land);
  assert.equal(mult('cavalry', 'artillery'), 2); assert.equal(mult('armor', 'cavalry'), 2); assert.equal(mult('artillery', 'infantry'), 1.5);
  assert.ok(U('artillery').requiresFactory && U('armor').requiresFactory && !U('cavalry').requiresFactory);
});

test('V19.5 : rapport force / prix raisonnable — à or égal, chaque troupe bat au moins une autre et en craint au moins une', () => {
  const army = (k, gold) => ({ units: { [k]: Math.round(gold / unitGold(k)) } });
  const gv = f => LAND.reduce((n, k) => n + (f.units[k] || 0) * unitGold(k), 0);
  const fight = (a, b) => {
    let A = army(a, 1200), B = army(b, 1200);
    for (let i = 0; i < 60 && totalHp(A) > 0 && totalHp(B) > 0; i++) { const r = resolveBattle({ defender: B, attackers: [{ id: 'a', force: A }] }); A = r.attackers[0].force; B = r.defender; }
    return gv(A) - gv(B);
  };
  const beats = Object.fromEntries(LAND.map(k => [k, []]));
  for (const a of LAND) for (const b of LAND) if (a !== b && fight(a, b) > 0) beats[a].push(b);
  for (const k of LAND) {
    assert.ok(beats[k].length >= 1, `${k} bat au moins une troupe à or égal (pas de troupe piège) : ${JSON.stringify(beats)}`);
    assert.ok(beats[k].length < LAND.length - 1, `${k} ne bat pas toutes les autres à or égal : ${JSON.stringify(beats)}`);
  }
  // Les contres voulus : cavalerie > fantassins, blindés > cavalerie, cavalerie > artillerie, artillerie > fantassins.
  for (const [a, b] of [['cavalry', 'infantry'], ['armor', 'cavalry'], ['cavalry', 'artillery'], ['artillery', 'infantry']]) assert.ok(beats[a].includes(b), `${a} bat ${b}`);
  // Force par or (PV moyens × dégâts moyens ÷ prix²) : au plus 1,6 fois d'écart entre la meilleure et la moins bonne.
  const perGold = LAND.map(k => effHp(k) * effDmg(k) / U(k).cost ** 2);
  assert.ok(Math.max(...perGold) / Math.min(...perGold) <= 1.6, perGold.map(Math.round).join(' / '));
});

test('V19.5 : l\'IA choisit sa recrue aux prix des règles — type en retard sur son mélange, usine, budget', () => {
  const s = E.createRealtimeGame({ map: continentMapV191, playerNationId: 'valmorne', seed: 'v195-ia' });
  const id = 'roc-epine', mix = RULES.ai.recruitMix;
  assert.ok(LAND.every(k => mix[k] > 0), 'toutes les troupes terrestres sont dans le mélange de l\'IA');
  const have = armyGoldByType(s, id);
  assert.equal(have.armor, START_UNITS.capital.armor * U('armor').cost);
  // Départ : beaucoup de fantassins, peu de cavaliers → sans usine, la cavalerie ; avec une usine, la troupe la plus en retard.
  assert.equal(aiRecruitType(s, id, false, 1000), 'cavalry');
  const withFactory = aiRecruitType(s, id, true, 1000);
  const share = k => have[k] / Object.values(have).reduce((a, b) => a + b, 0);
  assert.equal(withFactory, LAND.reduce((b, k) => (mix[k] - share(k) > mix[b] - share(b) ? k : b)));
  // Lot « lourd » : artillerie ou blindés seulement ; budget trop court : rien, ou une troupe moins chère.
  assert.ok(['artillery', 'armor'].includes(aiRecruitType(s, id, true, 1000, { heavy: true })));
  assert.equal(aiRecruitType(s, id, true, U('artillery').cost - 1, { heavy: true }), null);
  assert.equal(aiRecruitType(s, id, true, U('infantry').cost), 'infantry');
  assert.equal(aiRecruitType(s, id, true, U('infantry').cost - 1), null);
  // Bêta du 20/12 : hors menace, l'IA ÉPARGNE pour la troupe qui lui manque au lieu de racheter des fantassins.
  if (withFactory !== 'infantry') assert.equal(aiRecruitType(s, id, true, U(withFactory).cost - 1, { save: true }), null);
  assert.equal(aiRecruitType(s, id, true, 10000, { save: true }), withFactory);
  // Conquérant et Bâtisseur visent plus de troupes lourdes ; plusieurs usines selon le caractère.
  for (const n of ['conquerant', 'batisseur']) assert.ok(recruitMixOf(n).armor > RULES.ai.recruitMix.armor && recruitMixOf(n).infantry < RULES.ai.recruitMix.infantry);
  assert.equal(recruitMixOf('heros'), RULES.ai.recruitMix);
  assert.ok(RULES.ai.factoryTarget.conquerant >= 2 && RULES.ai.factoryTarget.batisseur >= 2);
  // Plus de règle en dur dans l'IA : aucun type de troupe imposé au recrutement ordinaire.
  const src = read('src/domain/engine/ai.js');
  assert.doesNotMatch(src, /type: *factory && state\.turn % 3 === 0 \? 'armor'/);
  assert.doesNotMatch(src, /RULES\.units\.armor\.cost \+ 40/);
});

test('V19.5 : partie d\'IA de 3 ans — les IA recrutent les 4 troupes terrestres, plusieurs usines, famine rare', () => {
  const s = E.createRealtimeGame({ map: continentMapV191, playerNationId: 'valmorne', seed: 'v195-trois-ans' });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  E.advanceDays(s, continentMapV191, 1095);
  const got = new Set(s.events.filter(e => e.type === 'production-complete' && e.kind === 'unit').map(e => e.productionType));
  for (const k of LAND) assert.ok(got.has(k), `recrues livrées : ${[...got].join(', ')}`);
  // Bêta du 20/12 : les IA construisent plus d'une usine (avant : une seule par nation, Bâtisseur en paix excepté).
  const factories = NATIONS.map(id => Object.values(s.provinces).filter(p => p.ownerId === id && p.buildings.factory).length);
  assert.ok(factories.filter(n => n >= 2).length >= 2, `usines par nation au bout de 3 ans : ${factories.join(', ')}`);
  const hungry = NATIONS.filter(id => !s.nations[id].eliminated && s.nations[id].food?.famine);
  assert.ok(hungry.length <= 1, `famine au bout de 3 ans : ${hungry.join(', ')}`);
});

test('V19.5 : départ du temps réel — 3 blindés d\'élite à la capitale, vivres de départ comme avant (aucune famine la 1re saison)', () => {
  const s = E.createRealtimeGame({ map: continentMapV191, playerNationId: 'valmorne', seed: 'v195-depart' });
  const cap = s.provinces[s.nations.valmorne.capitalId];
  assert.deepEqual({ ...cap.units }, { infantry: 200, cavalry: 10, armor: 3, artillery: 2 });
  for (const id of NATIONS) {
    const deficit = (foodConsumption(s, id) - foodProduction(s, id)) / 100;
    // V19.1 : 1 500 vivres de réserve, déficit de départ 11,4 / jour (≈ 130 jours) ; V19.5 : au plus 10 / jour (≥ 150 jours).
    assert.ok(deficit <= 10, `${id} : déficit de départ ${deficit} vivres / jour`);
  }
  assert.equal(rationOf('infantry'), Math.round(100 * U('infantry').cost / (U('infantry').amount * RULES.realtime.food.goldPerRation)));
});

test('V19.5 : une sauvegarde V19.0 garde ses effectifs (seules les forces changent)', () => {
  const text = read('tests/data/sauvegarde-v19-0-sauvage.json');
  const raw = JSON.parse(text);
  const state = decodeRealtimeSave(text).state;
  assert.ok(state, 'relecture');
  const units = st => Object.fromEntries(Object.entries(st.provinces).map(([id, p]) => [id, { ...p.units, warships: p.warships || 0 }]));
  const before = units(raw.state || raw);
  const after = units(state);
  for (const [id, u] of Object.entries(before)) for (const k of [...LAND, 'warships']) assert.equal(after[id][k] || 0, u[k] || 0, `${id} ${k}`);
  // La partie continue sans erreur, avec les nouvelles forces : un régiment se mesure aux PV de la règle V19.5.
  const p = Object.values(state.provinces).find(x => x.units?.armor > 0 && !Object.values(x.wounds || {}).some(Boolean));
  if (p) assert.ok(regimentStats(provinceForce(p)).hp >= p.units.armor * C('armor').hp);
  E.advanceDays(state, mapOfState(state), 30);
  assert.ok(state.day > raw.day);
});

test('V19.5 : textes — aucun chiffre de troupe écrit en dur, vivres lus dans les règles', () => {
  const sheet = read('src/presentation/ui/province-sheet.js');
  assert.doesNotMatch(sheet, /blindé = 240 PV/);
  assert.match(sheet, /RULES\.combat\.units\.armor\.hp/);
  const food = GUIDE.find(g => g.id === 'food');
  assert.match(food.text, /1 vivre par jour pour 7 or de troupes/);
  const recruit = GUIDE.find(g => g.id === 'recruit');
  assert.ok(recruit.text.includes(`${U('infantry').amount} fantassins`));
});
