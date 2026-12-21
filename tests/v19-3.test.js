// V19.3 — Échanges : propositions et annonces seulement, le « blabla » des dirigeants masqué (demande de Jack, 14/12/2026).
// Un test par règle (docs/V19.3-cahier-des-charges.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDays } from '../src/domain/realtime/day.js';
import { publishTalk } from '../src/domain/talk.js';
import { buildPermanentJournal, journalEntry, setRelation } from '../src/domain/game-engine.js';
import { ECHANGES, announcementLines, announcementOf, chatterOn, echangesBadgeCount, isChatterEntry, proposalLines, visibleJournalEntries } from '../src/presentation/echanges-view.js';
import { talkBadgeCount } from '../src/presentation/leaders-view.js';
import { tickerText } from '../src/presentation/realtime-view.js';
import { nationAnnouncements } from '../src/presentation/live-news.js';
import { PRESENTATION_MODULES_V19_3, readSource, root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const name = id => map.nations.find(n => n.id === id)?.short || id;
const NATIONS = map.nations.map(n => n.id);
const ME = 'valmorne';
function game(seed = 'v19-3') {
  const s = createRealtimeGame({ map, playerNationId: ME, seed });
  return s;
}
/** Proposition d'une IA au joueur, comme la publie le moteur (diplomacy.js) : message d'ambiance + offre à répondre. */
function propose(s, from, action, { amount = 0 } = {}) {
  const msg = publishTalk(s, { from, to: ME, tone: action === 'alliance' ? 'amical' : 'neutre', text: `${name(from)} : quelle joie de vous lire, cher ami !`, ai: true });
  s.diplomacy.proposals ||= [];
  s.diplomacy.proposals.push({ from, to: ME, action, turn: s.turn, day: s.day, talkId: msg.id, amount });
  return msg;
}

test('V19.3 règle 1 : un seul réglage, blabla masqué par défaut', () => {
  assert.equal(ECHANGES.chatter, false);
  assert.ok(Object.isFrozen(ECHANGES));
  assert.equal(chatterOn(), false);
  assert.equal(chatterOn({ chatter: true }), true);
  // Le réglage n'est écrit qu'à un seul endroit : partout ailleurs on le lit.
  const all = [...readSource('app.js').split('\n'), ...['src/presentation/realtime-view.js', 'src/presentation/live-news.js'].flatMap(f => read(f).split('\n'))];
  assert.equal(all.filter(l => /chatter\s*:\s*(true|false)/.test(l)).length, 0, 'aucune autre valeur écrite en dur');
  assert.match(read('src/presentation/echanges-view.js'), /export const ECHANGES = Object\.freeze\(\{ chatter: false/);
});

test('V19.3 règle 2 : une proposition (alliance, cessez-le-feu avec or) = une ligne, sans blabla, avec sa réponse attendue', () => {
  const s = game();
  setRelation(s, { nationId: 'oroel', target: ME, type: 'war' });
  propose(s, 'roc-epine', 'alliance');
  propose(s, 'oroel', 'ceasefire', { amount: 120 });
  const lines = proposalLines(s, name);
  assert.equal(lines.length, 2);
  const a = lines.find(l => l.action === 'alliance'), c = lines.find(l => l.action === 'ceasefire');
  assert.equal(a.text, `${name('roc-epine')} vous propose une alliance.`);
  assert.equal(c.text, `${name('oroel')} vous propose un cessez-le-feu et vous offre 120 or.`);
  for (const l of lines) assert.doesNotMatch(l.text, /joie|ami/, 'pas la phrase d’ambiance');
  // Une offre « contre de l'or » (cessez-le-feu avec tribut) se lit aussi en une ligne.
  s.diplomacy.proposals.find(p => p.from === 'oroel').demand = 80; s.diplomacy.proposals.find(p => p.from === 'oroel').amount = 0;
  assert.equal(proposalLines(s, name).find(l => l.action === 'ceasefire').text, `${name('oroel')} vous propose un cessez-le-feu contre 80 or.`);
});

test('V19.3 règle 3 : le badge ne compte que les propositions qui attendent une réponse (blabla masqué)', () => {
  const s = game();
  publishTalk(s, { from: 'aurel', to: ME, tone: 'hostile', text: 'Vos murailles nous amusent.', ai: true });
  publishTalk(s, { from: 'noireflamme', to: ME, tone: 'amical', text: 'Recevez le salut de notre peuple.', ai: true });
  assert.equal(talkBadgeCount(s), 2, 'avant : deux messages sans réponse');
  assert.equal(echangesBadgeCount(s), 0, 'blabla masqué : rien n’attend de réponse');
  propose(s, 'roc-epine', 'alliance');
  assert.equal(echangesBadgeCount(s), 1, 'la proposition seule');
  assert.equal(echangesBadgeCount(s, ME, { chatter: true }), talkBadgeCount(s), 'blabla remis : le compte d’avant');
});

test('V19.3 règle 4 : annonces courtes de guerre, alliance, rupture, trahison, cessez-le-feu entre autres nations', () => {
  const s = game();
  const ev = e => s.events.push({ turn: s.turn, day: s.day, ...e });
  ev({ type: 'diplomatic-action', nationId: 'aurel', target: 'oroel', action: 'war', accepted: true });
  ev({ type: 'diplomatic-action', nationId: 'roc-epine', target: 'noireflamme', action: 'alliance', accepted: true });
  ev({ type: 'alliance-broken', nationId: 'noireflamme', target: 'roc-epine' });
  ev({ type: 'ceasefire-offer', nationId: 'aurel', target: 'oroel', accepted: true, amount: 0 });
  ev({ type: 'hostility-war', nationId: 'oroel', target: 'noireflamme', value: 92 });
  const texts = announcementLines(s, name, { nationIds: NATIONS }).map(a => a.text);
  assert.deepEqual(texts, [
    `⚔ Guerre entre ${name('oroel')} et ${name('noireflamme')} : l’hostilité a dépassé le seuil.`,
    `🕊 Cessez-le-feu entre ${name('aurel')} et ${name('oroel')}.`,
    `💔 ${name('noireflamme')} rompt son alliance avec ${name('roc-epine')}.`,
    `🤝 Alliance conclue entre ${name('roc-epine')} et ${name('noireflamme')}.`,
    `⚔ ${name('aurel')} déclare la guerre à ${name('oroel')}.`
  ], 'les plus récentes d’abord, une ligne chacune');
  // Une offre entre deux autres nations n'est pas annoncée (ce n'est pas encore un fait).
  assert.equal(announcementOf({ type: 'diplomatic-action', nationId: 'aurel', target: 'oroel', action: 'alliance', proposal: true }, ME, name), null);
});

test('V19.3 règle 5 : ce qui vise le joueur — déclaration de guerre, trahison, rupture, réponse à son alliance ou à sa demande d’aide', () => {
  const s = game();
  const ev = e => s.events.push({ turn: s.turn, day: s.day, ...e });
  ev({ type: 'diplomatic-action', nationId: 'aurel', target: ME, action: 'war', accepted: true });
  ev({ type: 'alliance-broken', nationId: 'oroel', target: ME });
  ev({ type: 'diplomatic-action', nationId: ME, target: 'roc-epine', action: 'alliance', accepted: false });
  ev({ type: 'help-answer', nationId: 'roc-epine', target: ME, help: 'defend', against: 'aurel', accepted: true });
  ev({ type: 'betrayal', nationId: 'noireflamme', target: ME });
  ev({ type: 'diplomacy', nationId: 'noireflamme', target: ME, relation: 'war', reason: 'combat' });
  const lines = announcementLines(s, name, { nationIds: NATIONS });
  assert.deepEqual(lines.map(a => a.text), [
    `🗡 Trahison : ${name('noireflamme')}, votre allié, vous attaque.`,
    `🤝 ${name('roc-epine')} accepte de vous défendre contre ${name('aurel')}.`,
    `${name('roc-epine')} refuse votre alliance.`,
    `💔 ${name('oroel')} rompt son alliance avec vous.`,
    `⚔ ${name('aurel')} vous déclare la guerre.`
  ], 'la trahison n’est pas répétée par « c’est la guerre » le même jour');
  assert.ok(lines.every(a => a.mine));
  assert.equal(announcementOf({ type: 'diplomacy', nationId: 'aurel', target: ME, relation: 'war', reason: 'combat' }, ME, name).text, `⚔ ${name('aurel')} vous attaque : c’est la guerre.`);
  // Une demande d'aide entre deux autres nations ne concerne pas le joueur.
  assert.equal(announcementOf({ type: 'help-answer', nationId: 'oroel', target: 'aurel', help: 'defend', accepted: true }, ME, name), null);
});

test('V19.3 règle 5 bis : une même guerre le même jour = une seule annonce (paire + sorte), la plus parlante', () => {
  const s = game();
  const ev = e => s.events.push({ turn: s.turn, day: s.day, ...e });
  ev({ type: 'diplomatic-action', nationId: 'aurel', target: ME, action: 'war', accepted: true });
  ev({ type: 'hostility-war', nationId: ME, target: 'aurel', value: 90 });
  ev({ type: 'auto-war', nationId: 'aurel', target: ME });
  ev({ type: 'diplomacy', nationId: 'oroel', target: 'noireflamme', relation: 'war', reason: 'combat' });
  ev({ type: 'hostility-war', nationId: 'noireflamme', target: 'oroel', value: 90 });
  const texts = announcementLines(s, name, { nationIds: NATIONS }).map(a => a.text);
  assert.deepEqual(texts, [`⚔ ${name('oroel')} attaque ${name('noireflamme')} : c’est la guerre.`, `⚔ ${name('aurel')} vous déclare la guerre.`]);
  // Un autre jour, la même paire peut avoir une nouvelle annonce ; une alliance et une guerre le même jour restent deux faits.
  s.day += 1; ev({ type: 'hostility-war', nationId: ME, target: 'aurel', value: 95 });
  ev({ type: 'alliance-broken', nationId: 'aurel', target: ME });
  assert.equal(announcementLines(s, name, { nationIds: NATIONS }).length, 4);
});

test('V19.3 règle 6 : le blabla (menaces, compliments, réponses, initiatives) n’est jamais une annonce ni une proposition', () => {
  const s = game();
  publishTalk(s, { from: 'aurel', to: ME, tone: 'hostile', text: 'Nos armées ont faim.', ai: true });
  publishTalk(s, { from: 'oroel', to: 'roc-epine', tone: 'amical', text: 'Nos maçons vous saluent.', ai: true });
  assert.equal(proposalLines(s, name).length, 0);
  assert.equal(announcementLines(s, name, { nationIds: NATIONS }).length, 0);
  assert.ok(s.events.some(e => e.type === 'talk'), 'le moteur publie toujours ses messages (seul l’affichage change)');
  assert.equal(s.talk.length, 2, 'les messages restent dans la partie (sauvegarde inchangée)');
});

test('V19.3 règle 7 : aucune notification d’un message masqué — journal, bandeau du haut, annonces du tour', () => {
  const s = game();
  publishTalk(s, { from: 'aurel', to: ME, tone: 'hostile', text: 'Comptez vos provinces ce soir.', ai: true });
  s.chronicle = [];
  buildPermanentJournal(s, map, 0);
  const talkEntry = s.chronicle.find(e => e.category === 'talk');
  assert.ok(talkEntry, 'le journal stocké garde la ligne (sauvegarde inchangée)');
  assert.ok(isChatterEntry(talkEntry));
  assert.equal(visibleJournalEntries(s.chronicle).length, s.chronicle.length - 1, 'masquée à l’affichage');
  assert.equal(visibleJournalEntries(s.chronicle, { chatter: true }).length, s.chronicle.length);
  assert.doesNotMatch(tickerText(s, ME).text, /Comptez vos provinces/);
  assert.notEqual(tickerText(s, ME).open, 'talk');
  // Annonces du tour en direct (tour par tour) : pas de ligne « ÉCHANGE ».
  s.turn = 2; for (const e of s.events) e.turn = 1;
  const news = Object.values(nationAnnouncements(s, map)).flat();
  assert.ok(!news.some(n => /Comptez vos provinces/.test(n.text)));
  assert.ok(Object.values(nationAnnouncements(s, map, NATIONS, { chatter: true })).flat().some(n => /Comptez vos provinces/.test(n.text)));
  // L'interface filtre son journal et passe par le badge V19.3.
  const ui = readSource('app.js');
  assert.match(ui, /filter\(e=>!hiddenChatter\(e\)\)/);
  assert.match(ui, /echangesBadgeCount\(state\)/);
  assert.match(ui, /msg&&chatterOn\(\)\?`<blockquote/, 'fenêtre de proposition : sans la phrase d’ambiance');
});

test('V19.3 règle 8 : remettre le blabla = un seul changement de valeur (écran d’avant intact)', () => {
  const ui = readSource('app.js');
  assert.match(ui, /if\(!chatterOn\(\)\)return openEchanges\(\);/, 'l’écran d’avant reste dans le code, derrière le réglage');
  assert.match(ui, /FIL PUBLIC DES DIRIGEANTS/);
  assert.match(ui, /Lancer un échange avec/);
  assert.match(ui, /data-answer-from=/, 'boutons Oui / Non sur chaque proposition');
  // Réponse Oui / Non dans Échanges : en temps réel, sauvegardée comme un ordre (même règle que le bandeau).
  assert.match(ui, /render\(\);if\(r\.ok&&rtOn\(\)\)saveAfterOrder\(\);/);
  assert.match(ui, /export const saveAfterOrder = \(\) => saveFor\('order'\);/);
});

test('V19.3 règle 9 : le moteur ne change pas — une partie jouée donne le même état avec ou sans le module', () => {
  // Le module d'affichage ne touche pas l'état : on le lit pendant une partie et l'état reste identique à une partie témoin.
  const a = game('v19-3-moteur'), b = game('v19-3-moteur');
  for (let d = 0; d < 6; d++) {
    advanceDays(a, map, 30); advanceDays(b, map, 30);
    proposalLines(a, name); announcementLines(a, name, { nationIds: NATIONS }); echangesBadgeCount(a); tickerText(a, ME);
  }
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(a.talk.length > 0, 'les dirigeants parlent toujours (moteur inchangé)');
});

test('V19.3 règle 10 : module pur, en cache hors ligne', () => {
  const sw = read('sw.js');
  for (const f of PRESENTATION_MODULES_V19_3) {
    assert.ok(sw.includes(`'./${f}'`), `${f} dans sw.js`);
    const src = read(f).replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /document\.|window\.|localStorage/, 'aucun DOM');
  }
  assert.equal(JSON.parse(read('package.json')).version, '21.0.1');
});

test('V19.3 (Jack, 15/12) : une proposition reste valable 2 mois de jeu (60 jours) en temps réel ; tour par tour inchangé', async () => {
  const { RULES } = await import('../src/domain/constants.js');
  const { proposalAlive, PROPOSAL_TURNS } = await import('../src/domain/engine/diplomacy.js');
  const { proposalsToAnswer } = await import('../src/domain/game-engine.js');
  const { createGameState } = await import('../src/state/create-game-state.js');
  assert.equal(RULES.realtime.diplomacy.proposalDays, 60);
  const s = game('v19-3-delai');
  setRelation(s, { nationId: 'oroel', target: ME, type: 'war' });
  const p = { from: 'oroel', to: ME, action: 'ceasefire', turn: s.turn, day: s.day, amount: 0 };
  s.diplomacy.proposals = [p];
  s.day = p.day + 59; assert.equal(proposalAlive(s, p), true, '59 jours : encore valable');
  s.day = p.day + 60; assert.equal(proposalAlive(s, p), false, '60 jours : expirée');
  // Vieille sauvegarde : une offre en attente depuis 150 jours (valable sous l'ancienne règle de 180) expire au jour suivant, sans plantage.
  const old = game('v19-3-vieille');
  setRelation(old, { nationId: 'oroel', target: ME, type: 'war' });
  old.diplomacy.proposals = [{ from: 'oroel', to: ME, action: 'ceasefire', turn: old.turn, day: old.day - 150, amount: 40 }];
  assert.equal(proposalsToAnswer(old, ME).length, 0, 'plus proposée au joueur');
  assert.doesNotThrow(() => advanceDays(old, map, 1));
  assert.equal(proposalsToAnswer(old, ME).filter(x => x.from === 'oroel').length, 0, 'expirée au jour suivant (plus de bouton Oui / Non)');
  assert.equal(proposalLines(old, name).length, 0, 'ni dans Échanges');
  assert.doesNotThrow(() => advanceDays(old, map, 30));
  assert.ok(!old.diplomacy.proposals.some(x => x.from === 'oroel' && x.day < old.day - 60), 'retirée de la liste en fin de période');
  // Offre sans jour (sauvegarde plus ancienne) : comptée en périodes de 30 jours (2).
  const noDay = { from: 'oroel', to: ME, action: 'ceasefire', turn: old.turn - 1, amount: 0 };
  assert.equal(proposalAlive(old, noDay), true);
  assert.equal(proposalAlive(old, { ...noDay, turn: old.turn - 2 }), false);
  // Tour par tour : PROPOSAL_TURNS (6 tours), inchangé.
  const tb = createGameState({ map, playerNationId: ME, seed: 'v19-3-tpt' });
  tb.turn = 10; assert.equal(PROPOSAL_TURNS, 6);
  assert.equal(proposalAlive(tb, { turn: 5, day: 1 }), true); assert.equal(proposalAlive(tb, { turn: 4 }), false);
});

test('V19.3 × V19.2 / V19.6 : tribut, abandon d’un allié, guerre permanente avec les Barbares', () => {
  const s = game('v19-3-v192');
  setRelation(s, { nationId: 'oroel', target: ME, type: 'war' }); s.events = [];
  // Cessez-le-feu avec tribut (abandon d'un allié en perdition) : une proposition comme une autre, avec son or.
  s.diplomacy.proposals = [{ from: 'oroel', to: ME, action: 'ceasefire', turn: s.turn, day: s.day, amount: 150 }];
  assert.equal(proposalLines(s, name)[0].text, `${name('oroel')} vous propose un cessez-le-feu et vous offre 150 or.`);
  assert.equal(echangesBadgeCount(s), 1);
  // Annonce de l'abandon : une seule ligne (la rupture du même jour n'est pas répétée).
  const ev = e => s.events.push({ turn: s.turn, day: s.day, ...e });
  ev({ type: 'alliance-broken', nationId: 'oroel', target: 'aurel' });
  ev({ type: 'ally-abandoned', nationId: 'oroel', target: 'aurel', enemy: ME, amount: 150, public: true });
  const lines = announcementLines(s, name, { nationIds: NATIONS });
  assert.deepEqual(lines.map(a => a.text), [`💔 ${name('oroel')} abandonne ${name('aurel')} et vous demande la paix.`]);
  assert.ok(lines[0].mine);
  // Guerre permanente avec les Barbares : ni proposition, ni badge, ni annonce de guerre entre nations.
  ev({ type: 'barbarian-war', nationId: ME });
  assert.equal(proposalLines(s, name).length, 1);
  assert.equal(echangesBadgeCount(s), 1);
  assert.equal(announcementLines(s, name, { nationIds: NATIONS }).length, 1);
  assert.equal(announcementOf({ type: 'barbarian-war', nationId: ME }, ME, name), null);
  // Une guerre où les Barbares seraient nommés comme « nation » n'est pas annoncée (ils ne sont pas une nation de la carte).
  assert.equal(announcementLines({ events: [{ type: 'diplomacy', nationId: 'barbares', target: ME, relation: 'war', turn: 1 }], playerNationId: ME }, name, { nationIds: NATIONS }).length, 0);
});

test('V19.3 × V19.2 : une trahison réelle (moteur) = une seule ligne « Trahison », aucune proposition ni badge', async () => {
  const E = await import('../src/domain/game-engine.js');
  const s = game('v19-3-trahison');
  setRelation(s, { nationId: 'oroel', target: ME, type: 'alliance' });
  const r = E.queueDiplomaticOrder(s, { nationId: ME, target: 'oroel', action: 'break', war: true });
  assert.ok(r.ok, r.error);
  E.executePendingOrders(s, map);
  assert.ok(s.events.some(e => e.type === 'betrayal' && e.nationId === ME && e.target === 'oroel'), 'trahison résolue par le moteur');
  const lines = announcementLines(s, name, { nationIds: NATIONS }).filter(a => a.pair === ['oroel', ME].sort().join('|'));
  const today = lines.filter(a => a.day === s.day);
  assert.deepEqual(today.map(a => a.text), [`🗡 Vous trahissez ${name('oroel')}, votre allié : c’est la guerre.`]);
  assert.equal(proposalLines(s, name).length, 0);
  assert.equal(echangesBadgeCount(s), 0);
});
