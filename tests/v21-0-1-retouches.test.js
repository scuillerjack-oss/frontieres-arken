// V21.0.1 — Retouches après relecture de la PR #86 : plafond de jetons des missions (2 parties récompensées par jour),
// progression des missions gardée pour les 3 dernières parties, « mois d'or » de la 🎁 sans le bonus de production 🎁.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/domain/game-engine.js';
import { newGameMap } from '../src/map/maps.js';
import {
  createProfile, sanitizeProfile, decodeProfile, encodeProfile, gameMissions, missionStatus, addMissionProgress, claimGameReward,
  GAME_REWARD_TOKENS, GAME_REWARDS_PER_DAY, DAILY_LIMIT_TEXT, KEPT_GAMES, rewardsToday
} from '../src/domain/profile.js';
import { missionsPanelHtml, missionRewardSuffix } from '../src/presentation/missions-view.js';
import { boostScreenHtml } from '../src/presentation/boosts-screen.js';
import { readSource } from './helpers/sources.js';

const full = id => Object.fromEntries(gameMissions(id).map(m => [m.metric, m.target]));
const D1 = '2026-12-21', D2 = '2026-12-22';

test('V21.0.1 jetons des missions : au plus 2 parties récompensées par jour (4 jetons), la 3e attend le lendemain', () => {
  assert.equal(GAME_REWARDS_PER_DAY, 2); assert.equal(GAME_REWARD_TOKENS, 2);
  const p = createProfile();
  assert.equal(addMissionProgress(p, 'g-1', full('g-1'), D1).tokens, 2);
  assert.equal(addMissionProgress(p, 'g-2', full('g-2'), D1).tokens, 2);
  assert.equal(p.tokens, 4); assert.equal(rewardsToday(p, D1), 2);
  const third = addMissionProgress(p, 'g-3', full('g-3'), D1);
  assert.equal(third.tokens, 0); assert.equal(third.limited, true); assert.equal(third.completed.length, 5);
  assert.equal(p.tokens, 4, 'pas plus de 4 jetons par jour par les missions');
  assert.equal(missionStatus(p, 'g-3', D1).limited, true);
  assert.equal(missionRewardSuffix(third), ` — 5/5 : ${DAILY_LIMIT_TEXT}`);
  assert.equal(DAILY_LIMIT_TEXT, 'Jetons du jour déjà gagnés, reviens demain');
  // Fenêtre 🎯 et écran Atouts : message clair (date du jour réelle → on fige le compteur sur aujourd'hui).
  const today = new Date(), pad = n => String(n).padStart(2, '0');
  const t = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const q = createProfile(); q.rewardDay = { date: t, count: 2 }; addMissionProgress(q, 'g-9', full('g-9'), t);
  assert.match(missionsPanelHtml(q, 'g-9'), /data-daily-limit>Jetons du jour déjà gagnés, reviens demain/);
  assert.match(boostScreenHtml(q, 'g-9'), /data-daily-limit>Jetons du jour déjà gagnés, reviens demain/);
  // Le même jour, rien ; le lendemain, les jetons sont versés (ouverture de 🎯 / ✦, ou nouvelle progression).
  assert.equal(claimGameReward(p, 'g-3', D1), 0);
  assert.equal(claimGameReward(p, 'g-3', D2), 2); assert.equal(p.tokens, 6);
  assert.equal(claimGameReward(p, 'g-3', D2), 0, 'une seule fois par partie');
  assert.equal(missionStatus(p, 'g-3', D2).rewarded, true);
  // Le lendemain : 1 seule autre partie possible (le versement différé compte pour ce jour-là).
  assert.equal(addMissionProgress(p, 'g-4', full('g-4'), D2).tokens, 2);
  assert.equal(addMissionProgress(p, 'g-5', full('g-5'), D2).limited, true);
  assert.equal(p.earned.missions, 8);
  // Côté interface : le message et la date locale sont bien branchés.
  const ui = readSource('src/presentation/ui/boosts-ui.js');
  assert.match(ui, /missionRewardSuffix\(res\)/); assert.match(ui, /claimGameReward\(profile,missionGameId\(\),todayLocal\(\)\)/);
  assert.match(ui, /addMissionProgress\(profile,missionGameId\(\),r,todayLocal\(\)\)/);
  assert.match(readSource('src/presentation/ui/ad-ui.js'), /missionRewardSuffix\(m\)/);
});

test('V21.0.1 compteur du jour : dans le profil, compatible avec les anciens profils (aucune perte), nettoyé', () => {
  const old = { version: 1, tokens: 9, boosts: { gold: 2 }, game: { id: 'g-old', progress: { turns: 4 }, rewarded: false }, rewardedGames: ['g-x'], earned: { missions: 6 } };
  const p = sanitizeProfile(old);
  assert.equal(p.tokens, 9); assert.equal(p.boosts.gold, 2); assert.equal(p.game.id, 'g-old'); assert.equal(p.game.progress.turns, 4);
  assert.deepEqual(p.rewardedGames, ['g-x']); assert.equal(p.earned.missions, 6);
  assert.deepEqual(p.rewardDay, { date: null, count: 0 }); assert.deepEqual(p.otherGames, []);
  assert.deepEqual(sanitizeProfile({ ...old, rewardDay: { date: 'n’importe', count: 50 } }).rewardDay, { date: null, count: 0 });
  assert.deepEqual(sanitizeProfile({ ...old, rewardDay: { date: D1, count: 50 } }).rewardDay, { date: D1, count: 2 });
  addMissionProgress(p, 'g-1', full('g-1'), D1);
  const back = decodeProfile(encodeProfile(p));
  assert.deepEqual(back.rewardDay, { date: D1, count: 1 }); assert.equal(back.tokens, 11);
});

test('V21.0.1 missions : alterner deux parties garde la progression de chacune (3 dernières parties gardées)', () => {
  assert.equal(KEPT_GAMES, 3);
  const p = createProfile();
  addMissionProgress(p, 'A', { turns: 3, build: 1 }, D1);
  addMissionProgress(p, 'B', { turns: 2 }, D1);
  addMissionProgress(p, 'A', { turns: 1 }, D1);
  assert.equal(p.game.id, 'A'); assert.equal(p.game.progress.turns, 4); assert.equal(p.game.progress.build, 1);
  missionStatus(p, 'B', D1);
  assert.equal(p.game.progress.turns, 2, 'B reprend où elle en était');
  // Jetons déjà reçus : retenus quand on revient à la partie.
  addMissionProgress(p, 'C', full('C'), D1); assert.equal(p.tokens, 2);
  missionStatus(p, 'A', D1); assert.equal(addMissionProgress(p, 'C', full('C'), D1).tokens, 0);
  // Au plus 3 parties : la plus ancienne (B, la moins récente) est oubliée quand une 4e arrive.
  missionStatus(p, 'A', D1); missionStatus(p, 'D', D1);
  assert.deepEqual([...p.otherGames.map(g => g.id), p.game.id], ['C', 'A', 'D']);
  missionStatus(p, 'B', D1); assert.equal(p.game.progress.turns, 0, 'partie trop ancienne : repart de zéro');
  // Aller-retour du profil : les autres parties sont gardées et nettoyées (doublons, partie en cours, au plus 2).
  const back = decodeProfile(encodeProfile(p));
  assert.equal(back.otherGames.length, KEPT_GAMES - 1); assert.ok(!back.otherGames.some(g => g.id === back.game.id));
  const messy = sanitizeProfile({ game: { id: 'X' }, otherGames: [{ id: 'X' }, { id: 'Y', progress: { turns: 2 } }, { id: 'Y' }, null, { id: 'Z' }, { id: 'W' }] });
  assert.deepEqual(messy.otherGames.map(g => g.id), ['Z', 'W']);
});

test('V21.0.1 🎁 « un mois d’or » : calculé sur le revenu de base, sans le bonus de production 🎁', () => {
  const ME = 'valmorne', map = newGameMap('arken-v18-continent');
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v2101-or', difficulty: 'normal' });
  E.advanceDays(s, map, 3);
  const before = E.rewardOffer(s, ME, E.giftIncome(s, ME)).gold;
  assert.equal(E.applyReward(s, ME, 'production', { incomePerTurn: E.giftIncome(s, ME), rewarded: true }).ok, true);
  assert.ok(E.rewardProductionPct(s, ME) > 0, 'bonus de production actif');
  assert.equal(E.giftIncome(s, ME), E.incomeFor(s, ME), 'revenu de base, bonus 🎁 non compris');
  assert.equal(E.rewardOffer(s, ME, E.giftIncome(s, ME)).gold, before, 'le mois d’or ne grossit pas avec le bonus de production');
  const t0 = s.nations[ME].treasury, r = E.applyReward(s, ME, 'gold', { incomePerTurn: E.giftIncome(s, ME), rewarded: true });
  assert.equal(r.gold, before); assert.equal(s.nations[ME].treasury - t0, before);
  const ui = readSource('src/presentation/ui/ad-ui.js');
  assert.match(ui, /const income = \(\) => giftIncome\(state, state\?\.playerNationId\)/);
  assert.match(ui, /applyReward\(game, me, kind, \{ incomePerTurn: giftIncome\(game, me\), rewarded: true \}\)/);
});

test('V21.0.1 province-sheet.js : plus de commentaire V21 en double sur la même ligne', () => {
  const src = readSource('src/presentation/ui/province-sheet.js');
  for (const line of src.split('\n')) assert.ok((line.match(/\/\/ V21/g) || []).length <= 1, line);
});
