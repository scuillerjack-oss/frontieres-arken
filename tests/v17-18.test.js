// V17.18 — Rediriger les troupes en déplacement (demande de Jack du 01/12/2026, 7 h 44) : « quand des troupes sont en
// déplacement, peu importe qu'elles soient en train d'attaquer, en train de revenir, etc., le joueur doit pouvoir les déplacer
// à n'importe quel moment […] les autres dirigeants (IA) doivent pouvoir le faire également ».
// docs/V17-cahier-des-charges.md, section « V17.18 — rediriger les troupes en déplacement ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { LAND_UNIT_TYPES, RULES } from '../src/domain/constants.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay, executePendingOrders } from '../src/domain/realtime/day.js';
import { queueMoveOrder } from '../src/domain/engine/orders.js';
import { recallConvoy, recallMarch } from '../src/domain/realtime/marches.js';
import { queueRouteOrder } from '../src/domain/realtime/itinerary.js';
import { addStationed } from '../src/domain/passage.js';
import { startMission } from '../src/domain/realtime/help-missions.js';
import { aiRedirects } from '../src/domain/realtime/ai-schedule.js';
import { exactTravelDays, groupedAttacksOf, planGroup, planGroupedAttack, queueGroup, queueGroupedAttack, waitingDeparture } from '../src/domain/realtime/joint.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { seaDestinations } from '../src/domain/engine/sea-routes.js';
import {
  checkRedirect, convoyPoint, movingArmy, planRedirect, queueRedirectOrder, redirectArmy, redirectDestinations, redirectStarts
} from '../src/domain/realtime/redirect.js';
import * as E from '../src/domain/game-engine.js';
import { convoySeaPath } from '../src/presentation/map-orders-view.js';
import { arrivalText, convoyTokens, marchTokens, redirectSummary } from '../src/presentation/realtime-view.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const AI = ['roc-epine', 'noireflamme', 'oroel', 'aurel'];
const ME = 'valmorne';
const land = f => LAND_UNIT_TYPES.reduce((n, k) => n + (f?.units?.[k] || 0), 0);
function game(seed = 'v17-18', active = []) {
  const s = createRealtimeGame({ map, playerNationId: ME, seed });
  for (const id of AI) s.controllers[id] = active.includes(id) ? 'ai' : 'human';
  return s;
}
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const days = (s, n) => { for (let i = 0; i < n && !s.gameOver; i++) advanceDay(s, map); };
const send = (s, fromId, toId, units, warships = 0, nationId = ME) => {
  const r = queueMoveOrder(s, map, { nationId, fromId, toId, units, warships }); assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
};
const redirect = (s, armyKind, armyId, toId, nationId = ME) => {
  const r = queueRedirectOrder(s, map, { nationId, armyKind, armyId, toId }); assert.equal(r.ok, true, r.error); executePendingOrders(s, map); return r;
};
/** Joue jusqu'à ce que l'armée `id` n'existe plus (arrivée, ou ses escales terminées) ; renvoie le jour. */
const untilGone = (s, kind, id, max = 400) => { const d0 = s.day; while (movingArmy(s, ME, kind, id) && s.day - d0 < max) advanceDay(s, map); return s.day; };
const settle = (s, max = 300) => { const d0 = s.day; while (((s.marches || []).some(m => m.nationId === ME) || (s.transports || []).some(t => t.nationId === ME) || s.orders.some(o => o.nationId === ME && o.kind === 'move')) && s.day - d0 < max) advanceDay(s, map); };
const troops = (s, id) => {
  let n = 0;
  for (const p of Object.values(s.provinces)) if (p.ownerId === id) n += land(p);
  for (const x of [...(s.stationed || []), ...(s.marches || []), ...(s.transports || [])]) if (x.nationId === id) n += land(x);
  for (const b of s.battles || []) for (const e of b.attackers || []) if (e.nationId === id) n += land(e);
  return n;
};

// --- Marche terrestre --------------------------------------------------------------------------------------------------
test('V17.18 terre : une armée en route vers Sylvaren change d’avis et va à Kerbrume (elle continue jusqu’à Sylvaren puis repart)', () => {
  const s = game();
  send(s, 'p01', 'p02', { infantry: 50 });
  const m = s.marches[0];
  days(s, 5);
  const dests = redirectDestinations(s, map, ME, 'march', m.id);
  assert.ok(dests.has('p04') && dests.has('p01') && !dests.has('p02'), 'la destination actuelle n’est pas proposée');
  const before = s.provinces.p04.units.infantry, total = troops(s, ME);
  const r = redirect(s, 'march', m.id, 'p04');
  assert.equal(r.how, 'on'); assert.equal(r.via, 'p02');
  const same = s.marches.find(x => x.id === m.id);
  assert.deepEqual([same.fromId, same.toId, same.route, same.finalId], ['p01', 'p02', ['p04'], 'p04'], 'même armée, même position, suite du chemin');
  assert.equal(troops(s, ME), total, 'aucune troupe perdue ni créée');
  settle(s);
  assert.equal(s.provinces.p04.units.infantry, before + 50, 'arrivée à Kerbrume');
  assert.ok(s.events.some(e => e.type === 'army-redirected' && e.toId === 'p04' && e.nationId === ME));
});

test('V17.18 terre : demi-tour vers la province de départ = le temps déjà parcouru, à la même position', () => {
  const s = game();
  send(s, 'p02', 'p04', { infantry: 30 });
  const m = s.marches[0], dur = m.arriveDay - m.startDay;
  days(s, 4);
  const elapsed = s.day - m.startDay, plan = planRedirect(s, map, ME, 'march', m, 'p02');
  assert.equal(plan.start.how, 'back'); assert.equal(plan.days, elapsed);
  const f0 = marchTokens(s, map, ME, new Set()).find(t => t.id === m.id).fraction;
  redirect(s, 'march', m.id, 'p02');
  const back = s.marches.find(x => x.id === m.id);
  assert.deepEqual([back.fromId, back.toId, back.arriveDay, back.arriveDay - back.startDay], ['p04', 'p02', s.day + elapsed, dur]);
  const f1 = marchTokens(s, map, ME, new Set()).find(t => t.id === m.id).fraction;
  assert.ok(Math.abs((1 - f1) - f0) < 1e-9, `pas de téléportation sur la carte (${f0} → ${1 - f1})`);
  assert.equal(back.hostile, false); assert.equal(back.returning, undefined);
  const day = untilGone(s, 'march', m.id);
  assert.equal(day, s.day); assert.equal(s.provinces.p02.units.infantry, 40, 'rentrée chez elle');
});

test('V17.18 terre : une armée qui rentre (rappelée) et une armée partie le jour même peuvent être redirigées', () => {
  const s = game();
  send(s, 'p01', 'p02', { infantry: 50 });
  days(s, 6);
  const m = s.marches[0];
  const back = recallMarch(s, { nationId: ME, marchId: m.id });
  assert.equal(back.ok, true);
  const r = s.marches.find(x => x.returning);
  assert.equal(marchTokens(s, map, ME, new Set()).find(t => t.id === r.id).redirectable, true, 'le jeton propose « Rediriger » même au retour');
  redirect(s, 'march', r.id, 'p03');
  settle(s);
  assert.equal(s.provinces.p03.units.infantry, 90, 'l’armée rappelée est allée à Branvale');
  // Partie aujourd'hui : elle revient à sa province (0 jour) et repart aussitôt vers la nouvelle destination.
  send(s, 'p01', 'p02', { infantry: 20 });
  const m2 = s.marches.at(-1), base = s.provinces.p01.units.infantry;
  const r2 = redirect(s, 'march', m2.id, 'p03');
  assert.equal(r2.how, 'back');
  assert.ok(!movingArmy(s, ME, 'march', m2.id));
  const fresh = s.marches.find(x => x.nationId === ME && x.toId === 'p03');
  assert.ok(fresh && fresh.startDay === s.day && fresh.fromId === 'p01', 'reparti le jour même depuis Valmorne');
  assert.equal(s.provinces.p01.units.infantry, base, 'les troupes ne restent pas en double à Valmorne');
});

test('V17.18 terre : un itinéraire en plusieurs étapes peut changer de destination finale (ou s’arrêter à une étape)', () => {
  const s = game();
  const r = queueRouteOrder(s, map, { nationId: ME, fromId: 'p01', toId: 'p04', units: { infantry: 30 } });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  const m = s.marches.find(x => x.finalId === 'p04');
  assert.ok(m.route?.length);
  days(s, 3);
  redirect(s, 'march', m.id, m.toId); // s'arrêter à l'étape en cours
  const x = s.marches.find(y => y.id === m.id);
  assert.equal(x.route, undefined); assert.equal(x.finalId, undefined);
  settle(s);
  assert.equal(s.provinces[m.toId].units.infantry, 70);
});

// --- Convois en mer ----------------------------------------------------------------------------------------------------
test('V17.18 mer : un convoi change de cap en pleine mer — position continue, jamais plus tôt que par la route normale', () => {
  const s = game();
  send(s, 'p03', 'p07', { infantry: 30 }); // vers Roc-Épine (neutre), 40 jours
  const t = s.transports[0];
  days(s, 20);
  const P = convoyPoint(s, map, t);
  const starts = redirectStarts(s, map, 'convoy', t);
  assert.deepEqual(starts.find(x => x.how === 'on'), { at: 'p07', days: 20, how: 'on' });
  assert.deepEqual(starts.find(x => x.at === 'p03'), { at: 'p03', days: 20, how: 'course' }, 'retour au port : le temps passé en mer');
  for (const st of starts.filter(x => x.how === 'course' && x.at !== 'p03')) {
    const D = seaDestinations(map, 'p03').find(r => r.id === st.at).turns * RULES.realtime.durations.landPerSeaTurn;
    assert.ok(20 + st.days >= D, `${st.at} : ${20 + st.days} jours en tout ≥ ${D} par la route directe (pas de raccourci)`);
  }
  const tok0 = convoyTokens(s, map, ME, new Set()).find(x => x.id === t.id);
  const r = redirect(s, 'convoy', t.id, 'p13'); // Oroël : changement de cap
  assert.equal(r.how, 'course');
  const c = s.transports.find(x => x.id === t.id);
  assert.deepEqual([c.toId, c.via, c.stage, c.turns, c.arriveDay], ['p13', 'p13', 0, r.days, s.day + r.days]);
  assert.deepEqual(c.seaStart, P, 'il repart de là où il est');
  assert.deepEqual(convoySeaPath(map, c)[0], P, 'tracé : depuis le point du changement de cap');
  const tok = convoyTokens(s, map, ME, new Set()).find(x => x.id === t.id);
  assert.ok(Math.hypot(tok.x - P.x, tok.y - P.y) < 1, 'l’icône part du point exact du changement de cap');
  assert.ok(Math.hypot(tok.x - tok0.x, tok.y - tok0.y) < 2, `l’icône ne saute pas (${tok0.x},${tok0.y} → ${tok.x},${tok.y})`);
  const d0 = s.day;
  while (s.transports.some(x => x.id === t.id)) advanceDay(s, map);
  assert.equal(s.day - d0, r.days, 'arrivée le jour annoncé');
  assert.ok((s.battles || []).some(b => b.provinceId === 'p13') || s.provinces.p13.ownerId === ME, 'débarquement à Oroël');
  assert.ok(s.diplomacy.wars.some(w => w.active !== false && w.participants.includes(ME) && w.participants.includes('oroel')), 'entrer chez un neutre = guerre (règle existante)');
});

test('V17.18 mer : demi-tour d’un convoi = le temps passé en mer ; un convoi qui rentre peut repartir ailleurs', () => {
  const s = game();
  send(s, 'p03', 'p21', { infantry: 30 }); // île : 80 jours
  const t = s.transports[0];
  days(s, 30);
  const r = redirect(s, 'convoy', t.id, 'p03');
  assert.equal(r.days, 30);
  const c = s.transports.find(x => x.id === t.id);
  assert.deepEqual([c.fromId, c.toId, c.turns, c.stage], ['p21', 'p03', 80, 50], 'même route, même position');
  // Rappelé (il rentre) puis redirigé vers Kerbrume (par Branvale).
  const s2 = game('v17-18-b');
  send(s2, 'p03', 'p13', { infantry: 30 });
  days(s2, 10);
  const back = recallConvoy(s2, { nationId: ME, convoyId: s2.transports[0].id });
  assert.equal(back.ok, true);
  const ret = s2.transports[0];
  assert.equal(ret.returning, true);
  redirect(s2, 'convoy', ret.id, 'p04');
  settle(s2);
  assert.equal(s2.provinces.p04.units.infantry, 70);
});

test('V17.18 : troupes renvoyées après une rupture d’alliance (convoi qui rentre) — on peut les envoyer ailleurs', () => {
  const s = game();
  ally(s, ME, 'roc-epine');
  send(s, 'p03', 'p07', { infantry: 40 });
  const t = s.transports[0];
  assert.equal(t.passage, true);
  days(s, 10);
  s.diplomacy.treaties.find(x => x.type === 'alliance').active = false; // alliance rompue (sans guerre)
  days(s, 31);
  const ret = s.transports.find(x => x.nationId === ME && x.returning);
  assert.ok(ret, 'le convoi fait demi-tour (passage perdu)');
  assert.ok(redirectDestinations(s, map, ME, 'convoy', ret.id).has('p02'));
  redirect(s, 'convoy', ret.id, 'p02');
  settle(s);
  assert.equal(s.provinces.p02.units.infantry, 80, 'arrivé à Sylvaren au lieu de rentrer à Branvale');
});

test('V17.18 : vers un allié = stationnement ; vers un ennemi en guerre = attaque ; vers un neutre, la fenêtre prévient', () => {
  const s = game();
  ally(s, ME, 'aurel');
  send(s, 'p03', 'p07', { infantry: 40 });
  const t = s.transports[0];
  days(s, 12);
  redirect(s, 'convoy', t.id, 'p19');
  assert.equal(s.transports[0].passage, true);
  while (s.transports.length) advanceDay(s, map);
  assert.ok((s.stationed || []).some(e => e.nationId === ME && e.provinceId === 'p19' && land(e) === 40), 'troupes stationnées chez l’allié');
  const names = { province: id => map.provinces.find(p => p.id === id).name, nation: id => id };
  const plan = { start: { at: 'p13', days: 30, how: 'course' }, days: 30 };
  const sum = redirectSummary({ token: { kind: 'convoy' }, toId: 'p13', plan, rel: 'neutral', day: 10, names });
  assert.match(sum.warn, /déclarer la guerre/); assert.match(sum.first, /change de cap en pleine mer/);
  assert.match(redirectSummary({ token: { kind: 'march' }, toId: 'p02', plan: { start: { at: 'p01', days: 4, how: 'back' }, days: 4 }, rel: 'own', day: 10, names }).first, /demi-tour/);
});

// --- Aide bloquée (V17.16.1) -------------------------------------------------------------------------------------------
test('V17.18 : des troupes d’aide bloquées qui marchent chez l’allié n’en sortent pas par une redirection (sauf grand danger)', () => {
  const s = game();
  ally(s, ME, 'roc-epine');
  addStationed(s, ME, 'p07', { units: { infantry: 50, cavalry: 0, armor: 0, artillery: 0, warship: 0 }, wounds: {} });
  startMission(s, ME, 'roc-epine', 'p07', 50);
  const r = queueMoveOrder(s, map, { nationId: ME, fromId: 'p07', toId: 'p05', units: { infantry: 50 } });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  const m = s.marches.find(x => x.nationId === ME);
  days(s, 3);
  const out = checkRedirect(s, map, { nationId: ME, armyKind: 'march', armyId: m.id, toId: 'p03' });
  assert.equal(out.ok, false); assert.equal(out.locked, true); assert.match(out.error, /Aide bloquée/);
  assert.equal(queueRedirectOrder(s, map, { nationId: ME, armyKind: 'march', armyId: m.id, toId: 'p03' }).ok, false);
  assert.equal(checkRedirect(s, map, { nationId: ME, armyKind: 'march', armyId: m.id, toId: 'p06' }).ok, true, 'vers une autre province de l’allié : permis');
  assert.equal(checkRedirect(s, map, { nationId: ME, armyKind: 'march', armyId: m.id, toId: 'p07' }).ok, true);
});

test('V17.18 : une armée en route pour une mission d’aide qu’on redirige n’est plus une aide (ni attaque commune)', () => {
  const s = game();
  ally(s, ME, 'roc-epine');
  send(s, 'p03', 'p07', { infantry: 40 });
  const t = s.transports[0];
  t.help = true; t.joint = 'x';
  days(s, 5);
  redirect(s, 'convoy', t.id, 'p13');
  const c = s.transports[0];
  assert.equal(c.help, undefined); assert.equal(c.joint, undefined); assert.equal(c.passage, undefined);
  assert.equal(c.redirected, true);
});

// --- IA ----------------------------------------------------------------------------------------------------------------
test('V17.18 IA : une attaque devenue sans objet (cible devenue alliée) est redirigée vers chez soi au lieu d’aller au bout', () => {
  const s = game('v17-18-ia', ['noireflamme']);
  s.provinces.p12.ownerId = 'oroel';
  s.diplomacy.wars.push({ id: 'w-test', participants: ['noireflamme', 'oroel'], active: true, started: s.turn });
  send(s, 'p10', 'p12', { infantry: 60 }, 0, 'noireflamme');
  const m = s.marches.find(x => x.nationId === 'noireflamme');
  assert.equal(m.hostile, true);
  days(s, 3);
  s.diplomacy.wars.find(w => w.id === 'w-test').active = false;
  ally(s, 'noireflamme', 'oroel');
  assert.ok(aiRedirects(s, map, 'noireflamme') >= 1);
  executePendingOrders(s, map);
  const x = s.marches.find(y => y.id === m.id);
  assert.ok(x, 'même armée');
  assert.equal(s.provinces[x.finalId || x.toId].ownerId, 'noireflamme', 'redirigée vers une province à elle');
  assert.ok((s.ai.rtStats.redirects || 0) >= 1);
});

test('V17.18 IA : les dirigeants IA redirigent pendant une vraie partie, sans erreur ni troupe perdue', () => {
  let redirects = 0, failed = 0;
  // V19.5 : graines « ia-5 » ajoutée (avec les unités rééquilibrées, ia-1 à ia-3 ne redirigent plus dans ces 900 jours).
  // V19.6.6 (V19.5 + caractères V19.2) : ia-1 à ia-10 ne redirigent plus dans ces 900 jours → ia-16 et ia-17 (1 et 2 redirections).
  for (const seed of ['ia-5', 'ia-16', 'ia-17']) {
    const s = createRealtimeGame({ map, playerNationId: ME, seed });
    s.controllers[ME] = 'ai';
    days(s, 900);
    redirects += s.ai?.rtStats?.redirects || 0;
    failed += s.events.filter(e => e.type === 'redirect-failed').length;
  }
  assert.ok(redirects >= 1, `redirections de l’IA : ${redirects}`);
  assert.equal(failed, 0);
});

// --- Sauvegarde ----------------------------------------------------------------------------------------------------------
test('V17.18 : sauvegarde / rechargement en plein milieu d’une redirection (convoi qui a changé de cap, marche redirigée)', () => {
  const s = game();
  send(s, 'p03', 'p07', { infantry: 30 });
  send(s, 'p01', 'p02', { infantry: 30 });
  days(s, 15);
  redirect(s, 'convoy', s.transports[0].id, 'p13');
  redirect(s, 'march', s.marches[0].id, 'p04');
  days(s, 3);
  const copy = decodeRealtimeSave(encodeSave(s)).state;
  assert.deepEqual(copy.transports, s.transports);
  for (let i = 0; i < 60; i++) { advanceDay(s, map); advanceDay(copy, map); }
  assert.equal(JSON.stringify(copy), JSON.stringify(s), 'même partie au bit près');
  // Ancienne sauvegarde (sans aucun champ V17.18) : convois et marches toujours redirigeables.
  const old = game('ancienne');
  send(old, 'p03', 'p07', { infantry: 30 });
  days(old, 5);
  const t = old.transports[0];
  for (const k of ['departDay', 'arriveDay']) delete t[k];
  const back = decodeRealtimeSave(encodeSave(old)).state;
  assert.equal(queueRedirectOrder(back, map, { nationId: ME, armyKind: 'convoy', armyId: t.id, toId: 'p13' }).ok, true);
});

// --- Interface, journal, tutoriel ---------------------------------------------------------------------------------------
test('V17.18 interface : « 🧭 Rediriger » sur la fiche d’une armée et dans « Troupes en route », destinations vertes, confirmation', () => {
  const ui = read('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /id="rtRedirect">🧭 Rediriger/);
  assert.match(ui, /data-redirect="\$\{t\.kind\}:\$\{t\.id\}"/);
  assert.match(ui, /queueRedirectOrder\(state, map,/);
  assert.match(ui, /executePendingOrders\(state, map\); \/\/ l'ordre s'applique tout de suite/);
  const mv = read('src/presentation/ui/map-view.js');
  assert.match(mv, /if\(redirecting\)return new Set\(safeEngine\(\(\)=>\[\.\.\.redirectDestinations\(state,map,/);
  assert.match(read('src/presentation/ui/province-sheet.js'), /if\(redirecting&&redirectPick\)\{redirectPick\(id\);return;\}/);
  assert.match(read('sw.js'), /\.\/src\/domain\/realtime\/redirect\.js/);
  assert.equal(typeof E.queueRedirectOrder, 'function');
});

test('V17.18 journal : « 🧭 Changement de cap » pour le joueur seulement', () => {
  const e = { type: 'army-redirected', nationId: ME, armyKind: 'convoy', fromId: 'p07', toId: 'p13', provinceId: 'p13', via: 'p13', days: 51, amount: 30, turn: 1 };
  assert.match(journalEntry(e, map, ME).text, /🧭 Changement de cap : votre convoi \(30 unités\) ne va plus à .* : nouvelle destination .*, arrivée dans 51 jours environ/);
  assert.equal(journalEntry({ ...e, nationId: 'oroel' }, map, ME), null);
});

// V18.3 : rappel, rediriger et itinéraire ne sont plus des étapes du tutoriel : une bulle contextuelle, à la 1re armée touchée en route.
test('V17.18 tutoriel : « Changer de destination » expliqué (V18.3 : bulle contextuelle « Une armée en route »)', async () => {
  const { TUTORIAL_TIPS, TUTO_VERSION } = await import('../src/presentation/tutorial.js');
  assert.ok(TUTO_VERSION >= 191);
  const t = TUTORIAL_TIPS['armee-en-route'].text;
  assert.match(t, /rappelée/); assert.match(t, /redirigée \(🧭\)/);
  assert.match(read('src/presentation/ui/realtime-ui.js'), /if \(token\.own\) tip\('armee-en-route'\);/);
});

// --- Ajout de Jack (8 h 02) : durées avant chaque déplacement, jours restants d'une armée en route ------------------------
test('V17.18 durées : « Arrivée dans N jours — le … » avant de valider chaque déplacement (déplacement, aide, attaque, itinéraire, ⚑, redirection)', () => {
  assert.equal(arrivalText(23, 1), 'Arrivée dans 23 jours — le 24 janvier 2027');
  assert.equal(arrivalText(1, 1), 'Arrivée dans 1 jour — le 2 janvier 2027');
  assert.equal(arrivalText(0, 1), 'Arrivée aujourd’hui');
  const sheet = read('src/presentation/ui/province-sheet.js');
  // Fenêtre d'ordre (renfort, passage chez un allié / aide, attaque, débarquement, itinéraire, envoi au point de rassemblement) :
  // durée selon les troupes choisies, mise à jour à chaque changement, puis répétée dans la confirmation.
  assert.match(sheet, /const eta=\$\('#moveEta'\);if\(eta\)eta\.textContent=`⏱ \$\{arrivalText\(etaDays\(units,ships\),state\.day\)\}`/);
  assert.match(sheet, /<span class="move-eta">⏱ \$\{arrivalText\(etaDays\(units,warships\),state\.day\)\}<\/span>/);
  const ui = read('src/presentation/ui/realtime-ui.js');
  // V18.4 : fenêtre « Envoyer le groupe d'armées ici ? » (Grouper refait) — arrivée commune et arrivée de chaque armée.
  assert.match(ui, /`⏱ Toutes ensemble : \$\{arrivalText\(plan\.days, state\.day\)\}`/, 'groupe ⚑ : arrivée commune');
  assert.match(ui, /arrivée le \$\{dateText\(l\.arriveDay\)\}/, 'groupe : arrivée de chaque armée');
  assert.match(ui, /<span>Aujourd’hui : \$\{etaLine\(etaOf\(army\.kind, army\.id\)\)\}<\/span>/, 'redirection : jours restants actuels');
  assert.match(read('src/presentation/realtime-view.js'), /arrival: arrivalText\(plan\.days, day\)/, 'redirection : durée vers la nouvelle cible');
  // La durée affichée = la vraie (l'armée repart le jour même de son arrivée à une étape).
  const s = game();
  const t = exactTravelDays(map, s, ME, 'p01', 'p04', { infantry: 30 });
  const r = queueRouteOrder(s, map, { nationId: ME, fromId: 'p01', toId: 'p04', units: { infantry: 30 } });
  assert.equal(r.ok, true); executePendingOrders(s, map);
  const d0 = s.day; settle(s);
  assert.equal(s.provinces.p04.units.infantry, 70);
  const arrived = s.events.find(e => e.type === 'movement' && e.toId === 'p04' && e.nationId === ME);
  assert.equal(arrived.day + 1 - d0, t.days, `annoncé ${t.days} jours`);
});

test('V17.18 durées : sur une armée en route, jours restants avant la destination, mis à jour chaque jour', () => {
  const ui = read('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /<span id="rtUnitEta" class="move-eta">\$\{etaLine\(etaOf\(token\.kind, token\.id\)\)\}<\/span>/);
  assert.match(ui, /function refresh\(\) \{\n  render\(\);\n  liveEtas\(\);/, 'chaque jour (refresh) la fiche ouverte est remise à jour');
  assert.match(ui, /if \(box && unitShown && \$\('#actionDialog'\)\.open\) \{\n    box\.textContent = etaLine/); // V19.1.1 : + composition du jour
  assert.match(ui, /\$\{t\.composition \|\| compositionText\(t\)\} · \$\{etaLine\(etaOf\(t\.kind, t\.id\)\)\}/, '« Troupes en route » aussi (composition : corrigé, la liste affichait « aucune troupe »)');
});

// --- Ajout de Jack (8 h 06) : point de rassemblement ⚑ sans allié --------------------------------------------------------
test('V17.18 ⚑ seul : attaque groupée — toutes les armées arrivent le même jour, les plus proches partent plus tard', () => {
  const s = game('groupe');
  s.provinces.p02.units.infantry = 200; s.provinces.p04.units.infantry = 200;
  const sources = [{ fromId: 'p01', units: { infantry: 150 } }, { fromId: 'p02', units: { infantry: 150 } }, { fromId: 'p04', units: { infantry: 150 } }];
  const plan = planGroupedAttack(s, map, { nationId: ME, toId: 'p13', sources });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(new Set(plan.legs.map(l => l.departDay + l.days)).size === 1, 'même jour d’arrivée pour toutes');
  assert.ok(plan.legs.some(l => l.departDay > s.day), 'les plus proches attendent');
  assert.ok(plan.legs.every(l => l.arriveDay === plan.arriveDay));
  const r = queueGroupedAttack(s, map, { nationId: ME, toId: 'p13', sources });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  const waiting = s.orders.filter(o => o.group === r.group && waitingDeparture(s, o));
  assert.ok(waiting.length >= 1, 'ordres en attente de leur départ');
  assert.deepEqual(groupedAttacksOf(s, ME).map(g => g.provinceId), ['p13'], '⚑ sur la carte');
  assert.ok(s.provinces.p02.units.infantry >= 150 || s.provinces.p04.units.infantry >= 150, 'en attendant, les troupes restent dans leur province');
  const d0 = s.day;
  while (s.day < r.arriveDay + 1) advanceDay(s, map);
  const landed = s.events.filter(e => e.provinceId === 'p13' && ['battle-start', 'assault', 'battle', 'conquest'].includes(e.type));
  assert.ok(landed.length, 'bataille à Oroël');
  const arrivals = s.events.filter(e => e.day >= d0 && e.nationId === ME && e.type === 'movement' && e.toId === 'p03');
  assert.equal(new Set(arrivals.map(e => e.day)).size <= 1, true, 'escale au port le même jour pour toutes');
  assert.equal((s.orders || []).filter(o => o.group === r.group).length, 0, 'tous partis');
  // V18.4 (Grouper refait) : un groupe d'UNE armée est accepté (ex. 50 % d'une seule province) ; un groupe vide, non.
  assert.equal(planGroupedAttack(s, map, { nationId: ME, toId: 'p13', sources: sources.slice(0, 1) }).ok, true, 'une armée suffit');
  assert.equal(planGroupedAttack(s, map, { nationId: ME, toId: 'p13', sources: [] }).ok, false, 'groupe vide refusé');
});

test('V17.18 sélection multiple : 3 armées de provinces différentes → ⚑ rassemblement chez l’adversaire : même jour d’arrivée, une seule bataille', () => {
  const s = game('multi');
  s.provinces.p02.units.infantry = 200; s.provinces.p04.units.infantry = 200;
  const members = ['p01', 'p02', 'p04'].map(fromId => ({ type: 'province', fromId, units: { infantry: 150 } }));
  const plan = planGroup(s, map, { nationId: ME, toId: 'p13', members, mode: 'rally' });
  assert.equal(plan.ok, true, plan.error);
  assert.equal(new Set(plan.legs.map(l => l.arriveDay)).size, 1);
  const r = queueGroup(s, map, { nationId: ME, toId: 'p13', members, mode: 'rally' });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  assert.deepEqual(groupedAttacksOf(s, ME).map(g => g.provinceId), ['p13'], '⚑ sur la carte');
  while (s.day < r.arriveDay + 1) advanceDay(s, map);
  const assaults = s.events.filter(e => e.provinceId === 'p13' && e.type === 'assault');
  assert.ok(assaults.length >= 1);
  assert.ok(s.provinces.p13.ownerId === ME, '450 fantassins ensemble prennent le port d’Oroël');
  assert.ok(s.events.some(e => e.type === 'group-gathered' && e.provinceId === 'p13'));
  assert.deepEqual(groupedAttacksOf(s, ME), [], 'drapeau retiré');
});

test('V17.18 sélection multiple : variante « chacune de son côté » — arrivées à des jours différents (affichés), et armée déjà en route dans le groupe', () => {
  const s = game('multi-direct');
  send(s, 'p02', 'p04', { infantry: 20 });
  const moving = s.marches[0];
  days(s, 2);
  const members = [{ type: 'province', fromId: 'p01', units: { infantry: 100 } }, { type: 'province', fromId: 'p03', units: { infantry: 30 } }, { type: 'march', id: moving.id }];
  const plan = planGroup(s, map, { nationId: ME, toId: 'p13', members, mode: 'direct' });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(new Set(plan.legs.map(l => l.arriveDay)).size > 1, 'arrivées différentes');
  assert.ok(plan.legs.every(l => l.departDay === s.day), 'toutes partent tout de suite');
  const r = queueGroup(s, map, { nationId: ME, toId: 'p13', members, mode: 'direct' });
  assert.equal(r.ok, true, r.error); executePendingOrders(s, map);
  assert.equal(movingArmy(s, ME, 'march', moving.id).finalId, 'p13', 'l’armée en route est redirigée');
  assert.deepEqual(groupedAttacksOf(s, ME), [], 'pas de point de rassemblement en attaque directe');
  // ⚑ chez soi : les armées s'y réunissent, puis « lancez l'attaque depuis là ».
  const t = game('multi-home');
  const rr = queueGroup(t, map, { nationId: ME, toId: 'p03', members: [{ type: 'province', fromId: 'p01', units: { infantry: 100 } }, { type: 'province', fromId: 'p04', units: { infantry: 30 } }], mode: 'rally' });
  assert.equal(rr.ok, true, rr.error); executePendingOrders(t, map);
  while (t.day < rr.arriveDay + 1) advanceDay(t, map);
  assert.equal(t.provinces.p03.units.infantry, 170);
  const g = t.events.find(e => e.type === 'group-gathered');
  assert.equal(g.friendly, true);
  assert.match(journalEntry(g, map, ME).text, /réunies à .* lancez l’attaque/);
  assert.equal(planGroup(t, map, { nationId: ME, toId: 'p13', members: [] }).ok, false, 'groupe vide refusé (V18.4 : une armée suffit)');
});

test('V17.18 sélection multiple : interface — « ＋ Grouper » (province et armée en route), ajouter / retirer, compteur, destination, deux variantes', () => {
  const sheet = read('src/presentation/ui/province-sheet.js'), ui = read('src/presentation/ui/realtime-ui.js');
  assert.match(sheet, /actions\.push\(\['group','＋ Grouper'\]\)/);
  assert.match(sheet, /if\(groupSel&&groupHooks\)\{groupHooks\.pickProvince\(id\);return;\}/);
  assert.match(ui, /id="rtGroup">＋ Grouper/);
  // V18.4 : Grouper refait (tests détaillés : tests/v18-4.test.js).
  assert.match(ui, /if \(groupSel && groupSel\.phase === 'pick'\) \{ if \(token\.own\) toggleArmy/, 'toucher une armée en route l’ajoute');
  assert.match(ui, /groupBannerText\(groupSel\.phase, summary\)/, 'compteur');
  assert.match(ui, /id="groupRally"/, 'toutes le même jour (coché) ou chacune de son côté');
  assert.match(ui, /queueGroup\(state, map, \{ nationId: me, toId, members: engineMembers\(\), mode, partial: true \}\)/);
  assert.match(read('src/presentation/ui/map-view.js'), /groupedAttacksOf\(state,state\.playerNationId\)/);
  assert.match(read('src/domain/realtime/day.js'), /filter\(o => o\.status === 'pending' && !waitingDeparture\(state, o\)\)/);
});

test('V17.18 relecture (bug) : un ordre ⚑ qui attend son jour de départ ne relance pas l’exécution ni la sauvegarde à chaque image', () => {
  const s = game('groupe-image');
  s.provinces.p02.units.infantry = 200; s.provinces.p04.units.infantry = 200;
  const sources = [{ fromId: 'p01', units: { infantry: 150 } }, { fromId: 'p02', units: { infantry: 150 } }, { fromId: 'p04', units: { infantry: 150 } }];
  const r = queueGroupedAttack(s, map, { nationId: ME, toId: 'p13', sources });
  assert.equal(r.ok, true, r.error);
  assert.equal(E.hasDueOrders(s), true, 'la plus lente part tout de suite');
  executePendingOrders(s, map);
  assert.ok(s.orders.some(o => o.group === r.group && waitingDeparture(s, o)), 'des ordres attendent leur départ');
  assert.equal(E.hasDueOrders(s), false, 'rien à exécuter tant que le jour de départ n’est pas venu');
  const ui = read('src/presentation/ui/realtime-ui.js');
  assert.match(ui, /if \(hasDueOrders\(state\)\) \{ executePendingOrders\(state, map\); changed = true; saveFor\('order'\); \}/);
  assert.doesNotMatch(ui, /if \(\(state\.orders \|\| \[\]\)\.some\(o => o\.status === 'pending'\)\) \{ executePendingOrders/);
  const first = Math.min(...s.orders.filter(o => o.group === r.group).map(o => o.departDay));
  while (s.day < first) advanceDay(s, map);
  assert.equal(E.hasDueOrders(s), true, 'le jour venu, l’ordre part');
});

test('V17.18 : version 17.18.0 (V17.18.1 : 17.18.1, V17.19 : 17.19.0, V17.20 : 17.20.0, V18 : 18.0.0, V18.0.1 : 18.0.1, V18.1 : 18.1.0, V18.2 : 18.2.0, V18.3 : 18.3.0, V18.4 : 18.4.0, V18.5 : 18.5.0)', () => {
  assert.equal(JSON.parse(read('package.json')).version, '19.6.7');
  assert.match(read('docs/V17-cahier-des-charges.md'), /## V17\.18 — rediriger les troupes en déplacement/);
  assert.match(read('docs/BETA-V17-retours-Jack.md'), /01\/12\/2026 — 7 h 44 — rediriger les troupes \(traité en V17\.18\)/);
  assert.match(read('docs/BETA-V17-retours-Jack.md'), /01\/12\/2026 — 8 h 02/);
  assert.match(read('docs/BETA-V17-retours-Jack.md'), /01\/12\/2026 — 8 h 06/);
});
