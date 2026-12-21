// V17.20 — décisions de Jack du 02/12/2026 (docs/V17.20-cahier-des-charges.md) : parties de 20 ans (le chrono n'est qu'un
// garde-fou), victoire en alliance proposée au joueur seul, bilan de fin, simulations « joueur + 4 IA » avec un joueur offensif.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { gameLengthOf, scaleTurn } from '../src/domain/game-length.js';
import { emptyPalmares, recordFinishedGame } from '../src/domain/palmares.js';
import { palmaresHtml } from '../src/presentation/palmares-view.js';
import {
  allianceVictoryHtml, allianceVictoryTitle, endVerdict, endVerdictHtml, realtimeEndKicker, realtimeEndWhy, realtimeLengthText
} from '../src/presentation/ranking-view.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const R = RULES.realtime;
const NATIONS = map.nations.map(n => n.id), ME = 'valmorne';
/** Partie figée (les autres nations « humaines » ne décident rien), ou avec les IA demandées. */
function game({ seed = 'v17-20', ais = [], difficulty } = {}) {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed, difficulty });
  for (const id of NATIONS) s.controllers[id] = id === ME ? 'human' : ais.includes(id) ? 'ai' : 'human';
  s.diplomacy.wars = [];
  return s;
}
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const eliminate = (s, id, to = ME) => { s.nations[id].eliminated = true; for (const p of Object.values(s.provinces)) if (p.ownerId === id) p.ownerId = to; };
/** Il ne reste que le joueur et `allies` (tous alliés du joueur). */
function onlyAllies(allies, opts) {
  const s = game(opts);
  for (const id of NATIONS) if (id !== ME && !allies.includes(id)) eliminate(s, id);
  for (const a of allies) ally(s, ME, a);
  return s;
}
const untilDay = (s, day) => { while (s.day < day && !s.gameOver && !E.allianceVictoryPending(s)) E.advanceDay(s, map); };

// --- 1. Durée ----------------------------------------------------------------------------------------------------------
test('V17.20 §1 : 20 ans (fin le 31 décembre 2046, jour 7 305) ; partie courte inchangée ; l\'IA garde le rythme des 15 ans', () => {
  assert.equal(R.gameDays.normal, 7305); assert.equal(E.formatDate(7305), '31 décembre 2046');
  assert.equal(E.dateOfDay(7305).year - E.dateOfDay(1).year + 1, 20);
  assert.equal(R.gameDays.short, 2557);
  const s = game();
  assert.equal(E.gameDaysOf(s), 7305); assert.equal(gameLengthOf(s), 244);
  assert.equal(scaleTurn(s, 45), 103, 'fin de partie de l\'IA : même période qu\'en V17.19 (≈ jour 3 081)');
  assert.equal(scaleTurn(game(), RULES.coalition.minTurn), Math.round(RULES.coalition.minTurn * 183 / 80));
  // Le dernier jour : fin au chrono.
  s.day = 7304; s.turn = E.periodOfDay(7304);
  E.advanceDay(s, map); E.advanceDay(s, map);
  assert.equal(s.gameOver.reason, 'turn-limit'); assert.equal(s.gameOver.day, 7305);
  assert.match(realtimeLengthText(false), /20 ans au plus, du 1er janvier 2027 au 31 décembre 2046 \(environ 2 h de jeu\)/);
  assert.match(realtimeLengthText(true), /environ 45 min/, 'durée réelle à 1 jour par seconde (V17.15)');
});

// --- 2. Victoire en alliance -------------------------------------------------------------------------------------------
test('V17.20 §2 : le joueur et son seul allié, 15 jours sans guerre → message (jeu en pause) ; Terminer = victoire en alliance', () => {
  const s = onlyAllies(['roc-epine']);
  untilDay(s, 15);
  assert.equal(E.allianceVictoryPending(s), false, 'pas avant 15 jours');
  assert.equal(E.allianceDays(s), 14);
  E.advanceDay(s, map);
  assert.equal(E.allianceVictoryPending(s), true);
  assert.equal(s.endOffer.allianceOfferDay, 15);
  assert.deepEqual(E.allianceGroup(s), ['roc-epine']);
  assert.equal(E.peaceOfferPending(s), false, 'pas de paix générale en même temps');
  assert.deepEqual(E.answerAllianceVictory(s, true), { ok: true, ended: true });
  assert.equal(s.gameOver.reason, 'alliance'); assert.equal(s.gameOver.winnerId, ME); assert.deepEqual(s.gameOver.allies, ['roc-epine']);
  assert.equal(E.answerAllianceVictory(s, true).ok, false);
  assert.equal(s.endOffer.allianceSince, undefined, 'mémoire nettoyée');
});
test('V17.20 §2 : Continuer → le message ne revient pas ; il revient si la situation change puis se reforme', () => {
  const s = onlyAllies(['roc-epine', 'aurel']);
  untilDay(s, 30);
  assert.ok(E.allianceVictoryPending(s));
  assert.deepEqual(E.answerAllianceVictory(s, false), { ok: true, ended: false });
  assert.equal(s.endOffer.allianceDeclined, 'aurel+roc-epine');
  untilDay(s, 300);
  assert.equal(E.allianceVictoryPending(s), false, 'même groupe : jamais reposée');
  assert.equal(s.gameOver, undefined);
  // Un allié éliminé (par un autre) : le groupe change → la question revient après 15 jours calmes.
  eliminate(s, 'aurel', 'roc-epine');
  const from = s.day;
  untilDay(s, from + 40);
  assert.ok(E.allianceVictoryPending(s), 'groupe changé : la question revient');
  assert.ok(s.day - from >= 15 && s.day - from <= 17);
  // Alliance rompue puis renouée : même chose.
  E.answerAllianceVictory(s, false);
  s.diplomacy.treaties.find(t => t.parties.includes('roc-epine')).active = false;
  E.advanceDay(s, map);
  assert.equal(s.endOffer.allianceDeclined, undefined, 'situation rompue : le refus est oublié');
  ally(s, ME, 'roc-epine');
  untilDay(s, s.day + 30);
  assert.ok(E.allianceVictoryPending(s));
});
test('V17.20 §2 : une guerre ou un combat entre survivants remet le compteur à zéro ; un non-allié en jeu : jamais', () => {
  const s = onlyAllies(['roc-epine', 'aurel']);
  untilDay(s, 10);
  s.diplomacy.wars.push({ participants: ['roc-epine', 'aurel'], active: true, started: s.turn });
  E.advanceDay(s, map);
  assert.equal(s.endOffer.allianceSince, undefined, 'guerre entre deux alliés du joueur');
  assert.equal(E.noWarBetweenAlive(s), false);
  s.diplomacy.wars = [];
  untilDay(s, 25);
  assert.equal(E.allianceVictoryPending(s), false, 'compteur reparti du jour 12');
  untilDay(s, 40);
  assert.ok(E.allianceVictoryPending(s));
  E.dailyEnd(s, [{ type: 'battle', attacker: 'aurel', defender: 'roc-epine', provinceId: 'p13' }]);
  assert.equal(E.allianceVictoryPending(s), false, 'combat : offre retirée');
  // Une nation non alliée encore en jeu : pas de victoire en alliance.
  const t = game(); ally(t, ME, 'roc-epine'); eliminate(t, 'oroel'); eliminate(t, 'aurel');
  untilDay(t, 60);
  assert.equal(E.allianceVictoryPending(t), false); assert.equal(E.allianceGroup(t), null);
});
test('V17.20 §2 : aucune victoire en alliance pour les IA ; une partie sans la situation garde une sauvegarde sans nouveau champ', () => {
  const ai = game({ ais: NATIONS.filter(id => id !== ME) }); ai.controllers[ME] = 'ai';
  eliminate(ai, 'oroel', 'aurel'); eliminate(ai, 'noireflamme', 'aurel');
  ally(ai, 'aurel', 'roc-epine'); ally(ai, 'aurel', ME); ally(ai, ME, 'roc-epine');
  for (let i = 0; i < 40; i++) { E.dailyEnd(ai, []); ai.day++; }
  assert.equal(E.allianceVictoryPending(ai), false); assert.equal(ai.gameOver, undefined);
  const s = game({ seed: 'sans' });
  E.advanceDays(s, map, 40);
  assert.deepEqual(Object.keys(s.endOffer).sort(), ['nextOfferDay', 'offerDay', 'peaceSince']);
});
test('V17.20 §2 : offre en attente et refus sauvegardés, relus à l\'identique', () => {
  const s = onlyAllies(['roc-epine']);
  untilDay(s, 30);
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(E.allianceVictoryPending(back), true);
  E.answerAllianceVictory(back, false);
  const again = decodeRealtimeSave(encodeSave(back)).state;
  assert.equal(again.endOffer.allianceDeclined, 'roc-epine');
  untilDay(again, again.day + 60);
  assert.equal(E.allianceVictoryPending(again), false);
});

// --- Traître : « il peut trahir pendant les 15 jours ; le message n'arrive alors pas » (voulu) -------------------------
function traitorAlly(seed, { weakPlayer = true, difficulty } = {}) {
  const s = game({ seed, ais: ['roc-epine'], difficulty });
  for (const id of ['noireflamme', 'oroel', 'aurel']) eliminate(s, id, 'roc-epine');
  s.leaders['roc-epine'].archetype = 'traitre';
  s.diplomacy.treaties.push({ type: 'alliance', parties: [ME, 'roc-epine'], active: true, started: 0 });
  s.turn = 60; s.day = 1771; // le Traître est installé (pas de répit, alliance ancienne)
  const shrink = (owner, f) => { for (const p of map.provinces) if (s.provinces[p.id].ownerId === owner) for (const k of Object.keys(s.provinces[p.id].units)) s.provinces[p.id].units[k] = Math.floor(s.provinces[p.id].units[k] * f); };
  if (weakPlayer) shrink(ME, .3); else shrink('roc-epine', .1);
  return s;
}
test('V17.20 §2 : le Traître, dernier allié d\'un joueur plus faible, trahit pendant les 15 jours : pas de message', () => {
  for (let i = 0; i < 3; i++) {
    const s = traitorAlly(`dernier-coup-${i}`), start = s.day;
    let betrayed = false;
    while (s.day < start + 20 && !s.gameOver && !E.allianceVictoryPending(s)) {
      const from = s.events.length;
      E.advanceDay(s, map);
      if (s.events.slice(from).some(e => e.type === 'betrayal' && e.nationId === 'roc-epine' && e.target === ME)) betrayed = true;
    }
    assert.ok(betrayed, `graine ${i} : trahison`);
    assert.equal(E.allianceVictoryPending(s), false, 'le message n\'arrive pas');
    assert.ok(s.diplomacy.wars.some(w => w.active !== false && w.participants.includes(ME) && w.participants.includes('roc-epine')));
    assert.ok(s.ai.rtStats.traitorLastStrikes >= 1);
  }
});
test('V17.20 §2 : le Traître plus faible que le joueur garde son masque : le message arrive ; en Facile, jamais la première année', () => {
  const s = traitorAlly('masque', { weakPlayer: false }), start = s.day;
  untilDay(s, start + 30);
  assert.ok(E.allianceVictoryPending(s));
  // Facile, première année (répit du joueur, V17.19) : même un joueur faible n'est pas trahi.
  const f = traitorAlly('facile', { difficulty: 'facile' });
  f.day = 100; f.turn = 4; f.diplomacy.treaties[0].started = 0;
  untilDay(f, 140);
  assert.ok(E.allianceVictoryPending(f));
});

// --- Récompense, bilan --------------------------------------------------------------------------------------------------
test('V17.20 §2 : la victoire en alliance compte comme une victoire (palmarès, titres) ; la victoire totale garde « Maître d\'Arken »', () => {
  const profile = { palmares: emptyPalmares() };
  const s = onlyAllies(['roc-epine'], { seed: 'arken-alliance' });
  untilDay(s, 30); E.answerAllianceVictory(s, true);
  const r = recordFinishedGame(profile, s);
  assert.ok(r.titles.includes('premiere-couronne')); assert.ok(r.titles.includes('paix-arken'));
  assert.ok(!r.titles.includes('maitre-arken'), 'le titre de la victoire totale reste à gagner');
  assert.equal(profile.palmares.wins, 1); assert.equal(profile.palmares.winsAlliance, 1); assert.equal(profile.palmares.winsTotal, 0);
  assert.equal(profile.palmares.winsByNation[ME], 1);
  const t = game({ seed: 'arken-totale' }); t.day = 3000; E.endRealtimeGame(t, 'capitals', ME);
  assert.ok(recordFinishedGame(profile, t).titles.includes('maitre-arken'));
  assert.equal(profile.palmares.winsTotal, 1);
  assert.match(palmaresHtml(profile.palmares, map.nations), /dont 1 victoire totale · 1 en alliance/);
});
test('V17.20 §4 : bilan de fin — victoire totale, en alliance, défaite, chrono, avec l\'année de fin', () => {
  const go = (reason, winnerId, day = 4000, extra = {}) => ({ reason, winnerId, day, turn: 1, ranking: [], ...extra });
  assert.deepEqual(endVerdict(go('capitals', ME), { me: ME }), { id: 'total', icon: '👑', label: 'Victoire totale', year: 2037 });
  assert.equal(endVerdict(go('last-nation', ME), { me: ME }).id, 'total');
  assert.equal(endVerdict(go('alliance', ME), { me: ME }).id, 'alliance');
  assert.equal(endVerdict(go('player-eliminated', 'aurel'), { me: ME }).id, 'defeat');
  assert.equal(endVerdict(go('capitals', 'aurel'), { me: ME }).id, 'defeat', 'une IA conquiert le monde');
  const clock = endVerdict(go('turn-limit', ME, 7305), { me: ME });
  assert.equal(clock.id, 'clock'); assert.equal(clock.year, 2046); assert.match(clock.label, /en tête/);
  assert.equal(endVerdict(go('turn-limit', 'aurel', 7305), { me: ME }).label, 'Fin au chrono');
  assert.match(endVerdictHtml(go('alliance', ME, 3200), { me: ME }), /data-verdict="alliance".*<b>Victoire en alliance<\/b> · fin en 2035 \(8 ans/);
  const a = go('alliance', ME, 3200, { allies: ['roc-epine', 'aurel'] });
  assert.match(realtimeEndKicker(a), /VICTOIRE EN ALLIANCE$/);
  assert.equal(realtimeEndWhy(a, { me: ME, name: id => id }), `Il ne reste que ${ME} et ses alliés roc-epine et aurel : victoire en alliance.`);
  assert.equal(allianceVictoryTitle(['roc-epine']), 'Félicitations ! Vous et votre allié êtes les derniers survivants.');
  assert.equal(allianceVictoryTitle(['roc-epine', 'aurel']), 'Félicitations ! Vous et vos alliés êtes les derniers survivants.');
  const html = allianceVictoryHtml(['roc-epine'], { name: () => 'Roc-Épine' });
  assert.match(html, /votre allié <b>Roc-Épine<\/b>, sans guerre entre vous depuis 15 jours/); assert.match(html, /Maître d’Arken/);
});
test('V17.20 : interface — fenêtre « Félicitations ! » qui arrête le temps, deux boutons, pas de pub par-dessus, bilan sur l\'écran de fin', () => {
  const html = read('index.html'), rk = read('src/presentation/ui/ranking-ui.js'), rt = read('src/presentation/ui/realtime-ui.js');
  const ad = read('src/presentation/ui/ad-ui.js'), tf = read('src/presentation/ui/turn-flow.js');
  assert.match(html, /<dialog id="allianceWinDialog"[^>]*>.*Félicitations ! Vous et votre allié êtes les derniers survivants\./);
  assert.match(html, /id="allianceWinEnd" class="primary">🏆 Terminer : victoire en alliance</);
  assert.match(html, /id="allianceWinContinue" class="cancel">⚔️ Continuer la partie</);
  assert.match(rk, /answerAllianceVictory\(state, accept\)/); assert.match(rk, /'#allianceWinDialog'\)\?\.addEventListener\('cancel', event => event\.preventDefault\(\)\)/);
  assert.match(rk, /if \(!state\.gameOver && !offerAllianceIfDue\(\)\) offerPeaceIfDue\(\);/);
  assert.match(rt, /END_HOLDS = \[[^\]]*'#allianceWinDialog'/); assert.match(rt, /!allianceVictoryPending\(state\); i\+\+\) advanceDay/);
  assert.match(ad, /if \(allianceVictoryPending\(state\)\) return true;/);
  assert.match(tf, /endVerdictHtml\(go,\{me\}\)/); assert.match(tf, /'Victoire en alliance !'/);
});

// --- Tutoriel, aide, version -------------------------------------------------------------------------------------------
test('V17.20 : tutoriel et aide à jour (20 ans, victoire en alliance), version 17.20.0', async () => {
  const { TUTORIAL_TIPS, TUTO_VERSION } = await import('../src/presentation/tutorial.js');
  const { TUTORIAL_GUIDE } = await import('../src/presentation/guide-input.js');
  assert.ok(TUTO_VERSION >= 193);
  const fin = TUTORIAL_TIPS.fin.text; // V18.3 : bulle contextuelle (2e ouverture du 🏆)
  // V20 : une phrase (le détail — 20 ans, 31 décembre 2046 — est dans l'aide « Fin de partie », vérifiée ci-dessous).
  assert.match(fin, /tout le territoire/); // V19.6 : victory-texts.js (alliance et 20 ans : aide ci-dessous)
  assert.doesNotMatch(fin, /2041|15 ans/);
  const guide = TUTORIAL_GUIDE.find(x => x.id === 'endgame').text;
  assert.match(guide, /20 ans/); assert.match(guide, /victoire en alliance/);
  assert.ok(Number(JSON.parse(read('package.json')).version.split('.')[0]) >= 18); // V18.3 : 18.3.0
});

// --- 5. Batterie : joueur + 4 IA, joueur offensif -----------------------------------------------------------------------
test('V17.20 §5 : batterie — joueur + 4 IA par défaut, joueur simulé offensif, il accepte la victoire en alliance ; bilan des fins', async () => {
  const src = read('tools/v17/batterie-v17.9b.mjs');
  assert.match(src, /const player = !args\.includes\('--ia-seules'\)/);
  assert.match(src, /opt\('joueur-style'\) \|\| 'offensif'/);
  assert.match(src, /ENGINE\.answerAllianceVictory\(s, true\)/);
  const { playBattery, summarizeBattery } = await import('../tools/v17/batterie-v17.9b.mjs');
  const g = playBattery('v1720-test', { short: true, player: true, playerStyle: 'offensif', saveChecks: 1 });
  assert.equal(g.error, null); assert.equal(g.violationCount, 0); assert.deepEqual(g.saveMismatch, []);
  assert.equal(g.leaders[ME] ?? null, null, 'le dirigeant du joueur simulé est remis tel quel');
  const b = summarizeBattery([g]).bilanJoueur;
  assert.deepEqual(Object.keys(b).sort(), ['chrono', 'chronoGagne', 'conqueteParUneIA', 'defaite', 'offresAlliance', 'paix', 'victoireEnAlliance', 'victoireTotale', 'victoiresJours'].sort()); // V18.2 : durée des victoires
  assert.equal(b.victoireTotale + b.victoireEnAlliance + b.defaite + b.conqueteParUneIA + b.chrono + b.paix, 100);
});
