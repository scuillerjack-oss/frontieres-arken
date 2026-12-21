// V21 — Modèle économique (décisions de Jack du 21/12/2026, docs/V21-modele-economique.md) : pub imposée déclenchée par une
// action seulement, jamais au lancement, récompenses 🎁 au choix et limitées à la partie, missions par partie, rentabilité.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as E from '../src/domain/game-engine.js';
import { newGameMap } from '../src/map/maps.js';
import { RULES } from '../src/domain/constants.js';
import { goldBonus } from '../src/domain/boosts.js';
import { encodeSave, decodeRealtimeSave } from '../src/persistence/save-codec.js';
import {
  FORCED_EVERY_MS, FORCED_GRACE_MS, FORCED_TRIGGERS, MINUTE_MS, adTimerSnapshot, createAdTimer, forcedAdCheck, forcedShown,
  giftAvailable, giftInMs, giftUsed, newGameStarted, restoreAdTimer, tickAdTimer
} from '../src/presentation/ad-timer.js';
import {
  createProfile, sanitizeProfile, decodeProfile, encodeProfile, gameMissions, missionStatus, addMissionProgress, recordAdWatched,
  missionDeltas, MISSION_CATALOG, GAME_REWARD_TOKENS, applyPurchase
} from '../src/domain/profile.js';
import { missionsPanelHtml, missionsBadge } from '../src/presentation/missions-view.js';
import { boostScreenHtml } from '../src/presentation/boosts-screen.js';
import { rewardChoicesHtml, rewardDoneText } from '../src/presentation/rewards-view.js';
import { rapport, simuler, SCENARIOS, pubsParPartie, tableauParties, MINUTES_PAR_AN, COUT_FONCTIONNEMENT_MENSUEL } from '../tools/v21/economie-v21.mjs';
import { DOMAIN_MODULES_V21, PRESENTATION_MODULES_V21, readSource, root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const MIN = MINUTE_MS;
function play(t, minutes, start = t.lastNow) {
  let now = start;
  tickAdTimer(t, { now, running: true });
  for (let i = 0; i < minutes * 60; i++) { now += 1000; tickAdTimer(t, { now, running: true }); }
  return now;
}
const ok = { trigger: 'recruit' };
const ME = 'valmorne';
const game = (seed = 'v21-test') => E.createRealtimeGame({ map: newGameMap('arken-v18-continent'), playerNationId: ME, seed, difficulty: 'normal' });

// --- Pub imposée ------------------------------------------------------------------------------------------------
test('V21 pub imposée : jamais au lancement d’une partie — une nouvelle partie remet le compteur à zéro (10 min de jeu actif)', () => {
  const t = createAdTimer({ seed: 'x', now: 0 });
  let now = play(t, 25, 0);
  assert.equal(forcedAdCheck(t, ok).ok, true, '25 min sans pub : une pub possible');
  newGameStarted(t); // nouvelle partie
  assert.equal(forcedAdCheck(t, ok).reason, 'too-soon', 'au lancement de la partie : jamais');
  now = play(t, 9.9, now);
  assert.equal(forcedAdCheck(t, { trigger: 'build' }).reason, 'too-soon');
  play(t, 0.2, now);
  assert.equal(forcedAdCheck(t, { trigger: 'build' }).ok, true, 'après 10 min de jeu ET une action');
});

test('V21 pub imposée : déclenchée SEULEMENT par une action (Recruter / Construire), jamais spontanément', () => {
  assert.deepEqual(FORCED_TRIGGERS, ['recruit', 'build']);
  assert.deepEqual(RULES.realtime.ads.forcedTriggers, ['recruit', 'build']);
  const t = createAdTimer({ seed: 'x', now: 0 }); play(t, 60, 0);
  for (const trigger of [undefined, null, '', 'pause', 'menu', 'home', 'return', 'tick', 'move', 'diplo']) assert.equal(forcedAdCheck(t, { trigger }).reason, 'no-trigger', String(trigger));
  // Le battement du jeu (syncAds) ne montre jamais de pub : seul actionAd (appelé par la fiche) peut le faire.
  const ui = readSource('src/presentation/ui/ad-ui.js');
  const sync = ui.slice(ui.indexOf('export function syncAds'));
  assert.doesNotMatch(sync.slice(0, sync.indexOf('\n}')), /showForcedAd|actionAd|forcedAdCheck/);
  assert.equal((ui.match(/showForcedAd\(/g) || []).length, 1, 'un seul appel, dans actionAd');
  for (const f of ['src/presentation/ui/realtime-ui.js', 'src/presentation/ui/game-flow.js', 'src/presentation/ui/boosts-ui.js', 'src/presentation/ui/turn-flow.js'])
    assert.doesNotMatch(readSource(f), /actionAd|showForcedAd|calmMoment/, f);
  const sheet = readSource('src/presentation/ui/province-sheet.js');
  assert.equal((sheet.match(/afterAd\('/g) || []).length, 2, 'Recruter et Construire seulement');
});

test('V21 pub imposée : le minuteur ne compte que le jeu actif (pause, arrière-plan exclus) ; 2 min de grâce à l’ouverture de l’appli', () => {
  assert.equal(FORCED_EVERY_MS, 10 * MIN); assert.equal(FORCED_GRACE_MS, 2 * MIN);
  const t = createAdTimer({ seed: 'x', now: 0 });
  let now = play(t, 8, 0);
  tickAdTimer(t, { now, running: false });
  for (let i = 0; i < 600; i++) { now += 1000; tickAdTimer(t, { now, running: false }); } // 10 min de pause
  assert.equal(forcedAdCheck(t, ok).reason, 'too-soon', 'la pause ne compte pas');
  now = play(t, 2.5, now);
  assert.equal(forcedAdCheck(t, ok).ok, true);
  // Nouvelle ouverture de l'appli : compteur relu, mais 2 min de jeu sans pub imposée.
  const u = restoreAdTimer(adTimerSnapshot(t), { now: 0 });
  assert.equal(forcedAdCheck(u, ok).reason, 'grace');
  let n2 = play(u, 1.9, 0);
  assert.equal(forcedAdCheck(u, ok).reason, 'grace');
  play(u, 0.2, n2);
  assert.equal(forcedAdCheck(u, ok).ok, true);
});

test('V21 pub imposée : jamais pendant une bataille / décision, dans le tutoriel, pour un Premium, après un refus, partie finie', () => {
  const t = createAdTimer({ seed: 'x', now: 0 }); play(t, 30, 0);
  assert.equal(forcedAdCheck(t, { ...ok, action: true }).reason, 'action');
  assert.equal(forcedAdCheck(t, { ...ok, tutorial: true }).reason, 'tutorial');
  assert.equal(forcedAdCheck(t, { ...ok, premium: true }).reason, 'premium');
  assert.equal(forcedAdCheck(t, { ...ok, refused: true }).reason, 'refused');
  assert.equal(forcedAdCheck(t, { ...ok, gameOver: true }).reason, 'game-over');
  const ui = readSource('src/presentation/ui/ad-ui.js');
  assert.match(ui, /battlesOf\(state, state\.playerNationId\)\.length\) return true;/, 'bataille du joueur en cours = il agit');
  assert.match(ui, /\(\) => isTutorial\(state\) \|\| tutoStep !== null;/);
  // Le temps du tutoriel ne compte pas.
  assert.match(ui, /running: onScreen && running && !inTutorialNow\(\)/);
});

test('V21 pub imposée : sur une partie de 1 h 30 jouée d’une traite avec une action chaque minute, au plus 9 pubs', () => {
  const t = createAdTimer({ seed: 'x', now: 0 }); newGameStarted(t);
  let now = 0, shown = 0;
  for (let m = 0; m < 90; m++) { now = play(t, 1, now); if (forcedAdCheck(t, ok).ok) { forcedShown(t); shown++; } }
  assert.equal(shown, 9);
  const u = createAdTimer({ seed: 'y', now: 0 }); newGameStarted(u); now = 0; shown = 0;
  for (let m = 0; m < 9; m++) { now = play(u, 1, now); if (forcedAdCheck(u, ok).ok) { forcedShown(u); shown++; } }
  assert.equal(shown, 0, 'partie de 9 min : aucune pub imposée');
});

// --- Pub récompensée ------------------------------------------------------------------------------------------------
test('V21 🎁 : délai minimal de 5 min de jeu entre deux récompenses ; refuser ne change rien', () => {
  const t = createAdTimer({ seed: 'g', now: 0 });
  let now = play(t, 4.9, 0); assert.equal(giftAvailable(t), false);
  now = play(t, 0.2, now); assert.equal(giftAvailable(t), true);
  giftUsed(t, { rewarded: false }); assert.equal(giftAvailable(t), true, 'refus : l’icône reste, aucune pub imposée');
  giftUsed(t, { rewarded: true }); assert.equal(giftInMs(t), 5 * MIN);
  assert.equal(forcedAdCheck(t, ok).reason, 'too-soon', 'une 🎁 regardée remet la pub imposée à 10 min');
});

test('V21 récompenses : 4 au choix, calibrées sur un mois de revenus, seulement pour la partie en cours', () => {
  const s = game(); E.advanceDays(s, newGameMap('arken-v18-continent'), 5);
  const income = E.incomeFor(s, ME), gold = E.monthGold(income);
  assert.deepEqual(E.REWARD_KINDS, ['production', 'troops', 'gold', 'building']);
  const offer = E.rewardOffer(s, ME, income);
  assert.equal(offer.gold, gold);
  assert.equal(offer.troops.infantry % 20, 0); assert.ok(offer.troops.infantry >= 20 && offer.troops.infantry <= 200);
  assert.equal(offer.troops.infantry, Math.min(10, Math.max(1, Math.floor(gold / 20))) * 20, 'même valeur en or qu’un mois de revenus');
  // Jamais sans pub vue en entier.
  assert.equal(E.applyReward(s, ME, 'gold', { incomePerTurn: income, rewarded: false }).ok, false);
  const before = s.nations[ME].treasury;
  assert.deepEqual(E.applyReward(s, ME, 'gold', { incomePerTurn: income, rewarded: true }), { ok: true, kind: 'gold', gold });
  assert.equal(s.nations[ME].treasury, before + gold);
  // Troupes : à la capitale.
  const cap = s.nations[ME].capitalId, inf = s.provinces[cap].units.infantry || 0;
  const tr = E.applyReward(s, ME, 'troops', { incomePerTurn: income, rewarded: true });
  assert.equal(tr.provinceId, cap); assert.equal(s.provinces[cap].units.infantry, inf + tr.infantry);
  assert.equal(missionDeltas(s.events.slice(-1), ME).infantry, 0, 'troupes offertes : pas un recrutement (missions)');
  // Rien dans le profil : la récompense est dans la partie (state.rewards), donc perdue à la partie suivante.
  assert.equal(s.rewards[ME].taken, 2);
  assert.equal(game('autre').rewards, undefined);
  assert.doesNotMatch(read('src/domain/profile.js'), /applyReward|rewards\./);
});

test('V21 récompense production : +20 % de revenus pendant 6 mois de jeu, cumulable jusqu’à 12 mois, puis s’arrête', () => {
  const s = game(), income = 100;
  assert.equal(E.rewardProductionPct(s, ME), 0);
  E.applyReward(s, ME, 'production', { incomePerTurn: income, rewarded: true });
  assert.equal(E.rewardProductionPct(s, ME), 20); assert.equal(E.rewardProductionDaysLeft(s, ME), 180);
  // +20 % exact sur l'or (crédit fractionnaire de boosts.js), jamais pour une IA.
  s.boostCredit = {}; let extra = 0; for (let i = 0; i < 10; i++) extra += goldBonus(s, ME, 50);
  assert.equal(extra, 100, '20 % de 10 × 50');
  assert.equal(E.rewardProductionPct(s, 'oroel'), 0);
  E.applyReward(s, ME, 'production', { incomePerTurn: income, rewarded: true });
  assert.equal(E.rewardProductionDaysLeft(s, ME), 360);
  assert.match(E.rewardRefusal(s, ME, 'production'), /maximum/);
  assert.equal(E.applyReward(s, ME, 'production', { incomePerTurn: income, rewarded: true }).ok, false);
  s.day += 360; assert.equal(E.rewardProductionPct(s, ME), 0, 'terminé');
});

test('V21 récompense bâtiment : posé tout de suite, sans payer ni attendre, mêmes interdits qu’une construction ; 3 en réserve au plus', () => {
  const s = game(), cap = s.nations[ME].capitalId, p = s.provinces[cap];
  assert.equal(E.placeRewardBuilding(s, { nationId: ME, provinceId: cap, type: 'bank' }).ok, false, 'aucun bâtiment gratuit en réserve');
  for (let i = 0; i < 3; i++) assert.equal(E.applyReward(s, ME, 'building', { rewarded: true }).ok, true);
  assert.match(E.rewardRefusal(s, ME, 'building'), /3 bâtiments gratuits/);
  const gold = s.nations[ME].treasury, bank = p.buildings.bank || 0;
  s.nations[ME].treasury = 0; // gratuit même sans un sou
  const r = E.placeRewardBuilding(s, { nationId: ME, provinceId: cap, type: 'bank' });
  if (bank >= 1) assert.equal(r.ok, false); else { assert.equal(r.ok, true); assert.equal(p.buildings.bank, 1, 'livré tout de suite'); assert.equal(s.nations[ME].treasury, 0); assert.equal(r.left, 2); }
  s.nations[ME].treasury = gold;
  // Province d'un autre : refusé ; province attaquée : refusé.
  const other = Object.keys(s.provinces).find(id => s.provinces[id].ownerId && s.provinces[id].ownerId !== ME);
  assert.equal(E.placeRewardBuilding(s, { nationId: ME, provinceId: other, type: 'fort' }).ok, false);
  s.battles.push({ provinceId: cap });
  assert.equal(E.placeRewardBuilding(s, { nationId: ME, provinceId: cap, type: 'fort' }).ok, false);
  s.battles.pop();
  // Forteresse : un niveau à la fois, comme d'habitude, et compte pour la mission « Lancer N constructions ».
  const f = p.buildings.fort || 0;
  const rf = E.placeRewardBuilding(s, { nationId: ME, provinceId: cap, type: 'fort' });
  if (f < 3) { assert.equal(rf.ok, true); assert.equal(p.buildings.fort, f + 1); assert.equal(missionDeltas(s.events.slice(-2), ME).build, 1); }
});

test('V21 récompenses : jamais dans le tutoriel, ni partie finie ; sauvegarde : gardées, nettoyées, anciennes parties intactes', () => {
  const s = game();
  E.applyReward(s, ME, 'building', { rewarded: true }); E.applyReward(s, ME, 'production', { incomePerTurn: 10, rewarded: true });
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(E.rewardBuildingsLeft(back, ME), 1); assert.equal(E.rewardProductionPct(back, ME), 20);
  const broken = JSON.parse(encodeSave(s)); broken.rewards = { [ME]: { buildings: 99, productionUntil: 'x' }, inconnu: { buildings: 2 } };
  const fixed = decodeRealtimeSave(JSON.stringify(broken)).state;
  assert.deepEqual(fixed.rewards, { [ME]: { productionUntil: 0, buildings: 3, taken: 0 } });
  const old = JSON.parse(encodeSave(game('ancienne'))); delete old.rewards;
  assert.equal('rewards' in decodeRealtimeSave(JSON.stringify(old)).state, false, 'ancienne partie : rien ajouté');
  const tuto = game(); tuto.tutorialMode = true;
  assert.ok(E.rewardRefusal(tuto, ME, 'gold'));
  const over = game(); over.gameOver = { winner: ME };
  assert.equal(E.applyReward(over, ME, 'gold', { rewarded: true }).ok, false);
});

test('V21 fenêtre 🎁 : 4 choix, raison affichée quand un choix est impossible, « Plus tard » ; textes', () => {
  const html = rewardChoicesHtml({ gold: 25, production: { pct: 20, days: 180, active: 0 }, troops: { infantry: 20, provinceId: 'c01' }, building: { stock: 0 } }, { building: 'Déjà 3 bâtiments gratuits en réserve' });
  assert.equal((html.match(/data-reward="/g) || []).length, 4);
  assert.match(html, /data-reward="building" disabled/); assert.match(html, /Déjà 3 bâtiments/);
  assert.match(html, /\+25 or/); assert.match(html, /Production \+20 %/); assert.match(html, /\+20 fantassins/); assert.match(html, /id="giftLater"/);
  assert.match(html, /pour cette partie/);
  assert.match(rewardDoneText({ kind: 'gold', gold: 25 }), /\+25 or/);
  for (const f of [...DOMAIN_MODULES_V21, ...PRESENTATION_MODULES_V21]) {
    assert.doesNotMatch(read(f), /document\.|window\.|localStorage|Math\.random|Date\.now/, `${f} pur`);
    assert.ok(read('sw.js').includes(`'./${f}'`), `${f} en cache hors ligne`);
  }
});

// --- Missions par partie ------------------------------------------------------------------------------------------
test('V21 missions : 5 par partie, objectifs du temps réel atteignables (partie courte de 7 ans comprise)', () => {
  const m = gameMissions('arken-xyz');
  assert.equal(m.length, 5);
  assert.equal(m[0].group, 'duree');
  for (const x of MISSION_CATALOG) if (x.metric === 'turns') assert.ok(x.target <= 7 * 12, `${x.id} tenable en partie courte`);
  assert.ok(MISSION_CATALOG.filter(x => x.metric === 'turns').every(x => x.target >= 36), 'au moins 3 ans (~18 min) : pas de jetons en relançant des parties de 2 min');
  assert.deepEqual(missionDeltas([{ type: 'month-played' }], ME), { ...missionDeltas([], ME), turns: 1 });
});

test('V21 missions : fenêtre 🎯 et écran Atouts — celles de la partie ; hors partie, un message ; pub 🎁 comptée', () => {
  const p = createProfile(), id = 'arken-abc';
  assert.match(missionsPanelHtml(p, null), /Lance une partie/);
  assert.match(boostScreenHtml(p, null), /data-no-game-missions/);
  assert.equal((missionsPanelHtml(p, id).match(/data-mission=/g) || []).length, 5);
  assert.match(missionsPanelHtml(p, id), /\+2 jetons/);
  assert.match(boostScreenHtml(p, id), /Missions de la partie/);
  assert.equal(missionsBadge(p, id).text, '0/5');
  const adGame = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(x => `arken-${x}`).find(g => gameMissions(g).some(m => m.ad));
  const r = recordAdWatched(p, adGame);
  assert.ok(r.completed.some(m => m.ad));
  const ui = readSource('src/presentation/ui/ad-ui.js');
  assert.match(ui, /recordAdWatched\(profile, missionGameId\(\), todayLocal\(\)\)/, 'une 🎁 vue en entier compte pour la mission publicité');
  assert.match(readSource('src/presentation/ui/boosts-ui.js'), /export const missionGameId = \(\) => state && state\.mode === 'realtime' && !isTutorial\(state\)/);
});

test('V21 profil : jetons, atouts, achats et Premium existants conservés ; anciennes missions journalières ignorées sans perte', () => {
  const old = { version: 1, tokens: 7, boosts: { gold: 3, recruit: 10 }, premium: false, purchases: [{ orderId: 'o1', productId: 'jetons_5', date: '2026-12-01' }],
    daily: { date: '2026-12-20', progress: { turns: 3 }, rewarded: true }, rewardedDates: ['2026-12-20'], earned: { missions: 4, purchases: 5, bonus: 1, victories: 2 }, bonusAds: 2, gamesStarted: 12 };
  const p = sanitizeProfile(old);
  assert.equal(p.tokens, 7); assert.deepEqual(p.boosts, { gold: 3, recruit: 10, build: 0, fort: 0, naval: 0 });
  assert.equal(p.purchases.length, 1); assert.equal(p.bonusAds, 2); assert.equal(p.gamesStarted, 12); assert.deepEqual(p.earned, old.earned);
  assert.deepEqual(p.game, { id: null, progress: Object.fromEntries(Object.keys(p.game.progress).map(k => [k, 0])), rewarded: false });
  assert.deepEqual(p.rewardedGames, []);
  // Aller-retour sans perte, missions de la partie comprises.
  addMissionProgress(p, 'arken-1', { turns: 5, build: 1 });
  const back = decodeProfile(encodeProfile(p));
  assert.equal(back.game.id, 'arken-1'); assert.equal(back.game.progress.turns, 5); assert.equal(back.tokens, 7);
  // Premium d'un ancien Pack toujours actif.
  const pack = createProfile(); applyPurchase(pack, { productId: 'pack_debutant', orderId: 'x' });
  assert.equal(sanitizeProfile(JSON.parse(encodeProfile(pack))).premium, true);
  assert.equal(GAME_REWARD_TOKENS, 2);
});

// --- Rentabilité --------------------------------------------------------------------------------------------------
test('V21 rentabilité : déterministe, positive, bas < central < haut, 0 € de coût, seuil = 1 joueur ; pubs par partie', () => {
  const a = rapport(); assert.deepEqual(a, rapport());
  const { bas, central, haut } = a.scenarios;
  for (const s of [bas, central, haut]) {
    for (const k of ['pubsImposees', 'pubsRecomp', 'achatsPremium', 'achatsJetons', 'net']) assert.ok(s[k] > 0, k);
    assert.ok(Math.abs(s.pubsImposees + s.pubsRecomp + s.achatsPremium + s.achatsJetons - s.net) < 1e-9);
  }
  assert.ok(haut.net > central.net && central.net > bas.net);
  assert.deepEqual([bas, central, haut].map(s => Math.round(s.net)), [162, 762, 3986], 'chiffres publiés dans docs/V21-modele-economique.md');
  assert.equal(COUT_FONCTIONNEMENT_MENSUEL, 0);
  for (const n of Object.keys(SCENARIOS)) { assert.equal(a.seuil[n].joueurs, 1); assert.ok(simuler(SCENARIOS[n], 1).net > 0); }
  assert.equal(Math.round(MINUTES_PAR_AN.normal * 10), 61, '1 jour = 1 s : 6,1 min par année de jeu');
  assert.equal(pubsParPartie(7).max, 0, 'partie très courte : aucune pub imposée');
  assert.equal(pubsParPartie(12.2).max, 1, '2 ans de jeu : au plus 1');
  assert.equal(pubsParPartie(90).max, 9, '1 h 30 : au plus 9');
  const t = tableauParties().find(r => r.ans === 15);
  assert.ok(t.attendu >= 6 && t.attendu <= 8, '1 h 30 (~15 ans à ×1) : 6 à 8 attendues');
  const doc = read('docs/V21-modele-economique.md'), fiche = read('docs/RENTABILITE-ARKEN.md');
  for (const x of ['162 €', '762 €', '3 986 €', 'Seuil de rentabilité', '1 joueur', '0 €', 'node tools/v21/economie-v21.mjs']) { assert.ok(doc.includes(x), x); assert.ok(fiche.includes(x), `fiche : ${x}`); }
});
