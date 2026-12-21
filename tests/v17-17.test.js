// V17.17 — Caractères des dirigeants (Héros, Traître, Conquérant, Bâtisseur), rencontre en mer « laisser passer puis attaque
// quand même », tutoriel obligatoire et à jour (demande de Jack du 30/11/2026, 20 h 57 : docs/BETA-V17-retours-Jack.md).
// Moteur pur, jours simulés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { acceptsAlliance, atWar, setTension } from '../src/domain/leaders.js';
import { aggressorVictims, dangerousNation, warmonger } from '../src/domain/realtime/personalities.js';
import { seaAmbushReason } from '../src/domain/engine/convoys.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { eventBanners } from '../src/presentation/realtime-view.js';
import {
  TUTORIAL_STEPS, TUTO_VERSION, TUTO_REQUIRED, tutorialText, TUTO_OFFER_KEY, tutorialRequired, markTutorialOffered, markTutorialDoneVersion, tutorialUpdatedSinceDone
} from '../src/presentation/tutorial.js';
import { readSource } from './helpers/sources.js';
import { readFileSync } from 'node:fs';

const NATIONS = map.nations.map(n => n.id);
const P = RULES.realtime.ai.personality;
const ME = 'valmorne';
/** Partie temps réel ; `arch` fixe les caractères ; les nations de `ais` sont dirigées par l'IA, les autres ne décident pas. */
function game({ seed = 'v1717', arch = {}, ais = [], difficulty } = {}) {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed, difficulty });
  for (const id of NATIONS) s.controllers[id] = ais.includes(id) ? 'ai' : 'human';
  for (const [id, a] of Object.entries(arch)) s.leaders[id] = { ...s.leaders[id], archetype: a };
  return s;
}
const aggress = (s, attacker, victim, turn = s.turn) => (s.ai.aggressions ||= []).push({ turn, attacker, victim, reason: 'combat' });
const war = (s, a, b) => s.diplomacy.wars.push({ participants: [a, b], active: true, started: s.turn });
const ally = (s, a, b, started = s.turn) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started });
const diploOrders = (s, from, action) => s.orders.filter(o => o.kind === 'diplomacy' && o.nationId === from && o.action === action);
/** Décisions de `id` sur plusieurs périodes (le Héros n'intervient qu'une fois sur coalitionChance par période). */
function decideOver(s, id, periods = 8, stop = () => false) {
  for (let k = 0; k < periods && !stop(); k++) { s.turn += 1; E.planAIOrders(s, map, { only: id }); }
}

// --- Héros ------------------------------------------------------------------------------------------------------------
test('V17.17 Héros : réglage V17.16 retiré (2 victimes, 60 %, 50 % de sa force)', () => {
  assert.equal(P.heros.menaceVictims, 2); assert.equal(P.heros.coalitionChance, .6); assert.equal(P.heros.strikeMenaceStrength, .5);
  assert.equal(P.heros.warVictims, 2);
});

test('V17.17 Héros : « en guerre contre au moins deux nations » — en même temps, ou l’une après l’autre dans l’année ; joueur compris', () => {
  const s = game({ seed: 'belliqueux' });
  s.turn = 20;
  aggress(s, 'oroel', 'aurel');
  assert.equal(warmonger(s, 'roc-epine'), null, 'une seule victime : pas encore');
  aggress(s, 'oroel', 'noireflamme', 12); // l'une après l'autre, 8 périodes plus tôt (dans la fenêtre)
  assert.equal(warmonger(s, 'roc-epine'), 'oroel');
  assert.equal(warmonger(s, 'oroel'), null, 'jamais soi-même');
  // Trop ancienne et la guerre est finie : oubliée.
  const t = game({ seed: 'belliqueux' }); t.turn = 40;
  aggress(t, 'oroel', 'aurel', 39); aggress(t, 'oroel', 'noireflamme', 40 - P.heros.warMemory - 5);
  assert.equal(warmonger(t, 'roc-epine'), null);
  // … mais une guerre ancienne qui dure encore compte (en même temps).
  war(t, 'oroel', 'noireflamme');
  assert.equal(warmonger(t, 'roc-epine'), 'oroel');
  // Le joueur aussi.
  const j = game({ seed: 'joueur' }); aggress(j, ME, 'aurel'); aggress(j, ME, 'oroel');
  assert.equal(warmonger(j, 'roc-epine'), ME);
  assert.deepEqual([...aggressorVictims(j, 'roc-epine')[ME]].sort(), ['aurel', 'oroel']);
});

test('V17.17 Héros : il intervient contre une nation en guerre contre 2 autres (guerre déclarée, alliance proposée aux victimes)', () => {
  const s = game({ seed: 'intervention', arch: { 'roc-epine': 'heros' }, ais: ['roc-epine'] });
  s.turn = 10;
  aggress(s, 'oroel', 'aurel'); aggress(s, 'oroel', 'noireflamme'); war(s, 'oroel', 'aurel'); war(s, 'oroel', 'noireflamme');
  decideOver(s, 'roc-epine', 10, () => diploOrders(s, 'roc-epine', 'war').some(o => o.target === 'oroel'));
  assert.ok(diploOrders(s, 'roc-epine', 'war').some(o => o.target === 'oroel'), 'guerre déclarée à la nation belliqueuse');
  assert.ok(diploOrders(s, 'roc-epine', 'alliance').some(o => ['aurel', 'noireflamme'].includes(o.target)), 'alliance proposée à une victime');
  assert.ok(s.ai.rtStats.heroInterventions >= 1);
});

test('V17.17 Héros : contre le joueur belliqueux aussi ; mais pas pour UNE agression isolée contre un tiers', () => {
  const s = game({ seed: 'joueur-belliqueux', arch: { 'roc-epine': 'heros' }, ais: ['roc-epine'] });
  s.turn = 10;
  aggress(s, ME, 'aurel'); aggress(s, ME, 'oroel'); war(s, ME, 'aurel'); war(s, ME, 'oroel');
  decideOver(s, 'roc-epine', 10, () => diploOrders(s, 'roc-epine', 'war').some(o => o.target === ME));
  assert.ok(diploOrders(s, 'roc-epine', 'war').some(o => o.target === ME), 'le Héros entre en guerre contre le joueur');
  const one = game({ seed: 'isolee', arch: { 'roc-epine': 'heros' }, ais: ['roc-epine'] });
  one.turn = 10; aggress(one, ME, 'aurel'); war(one, ME, 'aurel');
  decideOver(one, 'roc-epine', 6);
  assert.equal(diploOrders(one, 'roc-epine', 'war').length, 0, 'une seule victime, pas son alliée : pas d’intervention');
  assert.equal(one.ai.plans['roc-epine']?.heroFoe ?? null, null);
});

test('V17.17 Héros : il défend toujours son allié (alliance conclue avant l’agression), fidèle', () => {
  const s = game({ seed: 'allie', arch: { 'roc-epine': 'heros' }, ais: ['roc-epine'] });
  s.turn = 10; ally(s, 'roc-epine', 'aurel', 5); aggress(s, 'oroel', 'aurel', 10); war(s, 'oroel', 'aurel');
  E.planAIOrders(s, map, { only: 'roc-epine' });
  // Le Héros vise l'agresseur de son allié : il passe à l'attaque (ordre) ou prépare sa flotte vers lui ; au minimum, oroel est
  // une de ses cibles (vérifié par l'absence d'alliance proposée à l'agresseur et la tension).
  assert.equal(diploOrders(s, 'roc-epine', 'alliance').some(o => o.target === 'oroel'), false);
  assert.match(readSource('src/domain/engine/ai.js'), /allyAt\(a\.victim, a\.turn\)/);
});

test('V17.17 Héros : cohérent avec la difficulté (Facile : il lui faut plus de force pour intervenir)', () => {
  const src = readSource('src/domain/engine/ai.js');
  assert.match(src, /C\.strikeMenaceStrength\) \+ \(levelOf\(state\)\.marginAdd \|\| 0\)\)/);
  assert.ok(RULES.difficulty.facile.marginAdd > 0 && RULES.difficulty.difficile.marginAdd < 0);
});

// --- Bâtisseur --------------------------------------------------------------------------------------------------------
test('V17.17 Bâtisseur : face à une nation extrêmement dangereuse (joueur compris), il cherche une alliance — le Héros d’abord', () => {
  const s = game({ seed: 'dangereux', arch: { 'roc-epine': 'batisseur', aurel: 'heros' }, ais: ['roc-epine'] });
  s.turn = 20;
  assert.equal(dangerousNation(s, 'roc-epine'), null);
  // Le joueur a conquis l'équivalent de 2 nations (Oroël et Noireflamme).
  for (const p of map.provinces) if (['oroel', 'noireflamme'].includes(s.provinces[p.id].ownerId)) s.provinces[p.id].ownerId = ME;
  assert.ok(Object.values(s.provinces).filter(p => p.ownerId === ME).length >= P.batisseur.dangerProvinces);
  assert.equal(dangerousNation(s, 'roc-epine'), ME);
  s.nations.oroel.eliminated = true; s.nations.noireflamme.eliminated = true;
  decideOver(s, 'roc-epine', 10, () => diploOrders(s, 'roc-epine', 'alliance').some(o => o.target === 'aurel'));
  assert.ok(diploOrders(s, 'roc-epine', 'alliance').some(o => o.target === 'aurel'), 'alliance proposée au Héros');
  assert.equal(diploOrders(s, 'roc-epine', 'alliance').some(o => o.target === ME), false, 'jamais à la nation dangereuse');
  // Le Héros accepte plus facilement (tension jusqu'à 55) quand une nation dangereuse menace.
  s.controllers.aurel = 'ai';
  setTension(s, 'aurel', 'roc-epine', 50);
  assert.equal(acceptsAlliance(s, 'aurel', 'roc-epine'), true, 'tension 50 : acceptée face au danger');
});

test('V17.17 Bâtisseur : construire reste sa priorité (pas de nation dangereuse : pas d’alliance « contre »)', () => {
  const s = game({ seed: 'calme', arch: { 'roc-epine': 'batisseur' }, ais: ['roc-epine'] });
  s.turn = 2; s.nations['roc-epine'].treasury = 300;
  E.planAIOrders(s, map, { only: 'roc-epine' });
  assert.ok(s.orders.some(o => o.kind === 'construction' && o.nationId === 'roc-epine'), 'il bâtit');
  assert.equal(dangerousNation(s, 'roc-epine'), null);
});

// --- Conquérant -------------------------------------------------------------------------------------------------------
test('V17.17 Conquérant : il ne s’attaque pas à une nation protégée par un allié plus fort que lui ; au plus un allié', () => {
  assert.ok(P.conquerant.avoidGuarded > 0 && P.conquerant.maxAllies >= 0);
  const src = readSource('src/domain/engine/ai.js');
  assert.match(src, /const guarded = guardedAt\(PERS\(\)\.conquerant\.avoidGuarded\)/); // V19.2 : guardedAt(k)
  assert.match(readSource('src/domain/engine/ai-naval.js'), /bold \? P\.maxInvasions : 2/);
});

// --- Traître : propose des alliances, puis les rompt lui-même --------------------------------------------------------
test('V17.17 Traître : il propose des alliances qu’il rompt lui-même ensuite (trahison), sur parties simulées', () => {
  // V19.2 : plus jamais d'alliance avec son traître (une trahison par paire) → moins de cycles : 8 parties au lieu de 4.
  let proposedThenBroken = 0, games = 0;
  for (let i = 0; i < 8; i++) {
    const s = E.createRealtimeGame({ map, playerNationId: ME, seed: `traitre-${i}`, gameLength: 40 });
    for (const id of NATIONS) s.controllers[id] = 'ai';
    let traitors = [];
    const proposedBy = new Map(); // paire → proposant
    let ev = 0;
    while (!s.gameOver && s.day < 1500) {
      E.advanceDay(s, map);
      traitors = NATIONS.filter(id => s.leaders?.[id]?.archetype === 'traitre');
      for (const e of s.events.slice(ev)) {
        if (e.type === 'diplomatic-action' && e.action === 'alliance' && e.accepted === true) {
          // Le proposant est l'auteur de l'ordre (nationId), sauf réponse à une proposition (viaTalk : nationId = celui qui répond).
          proposedBy.set([e.nationId, e.target].sort().join('|'), e.viaTalk ? e.target : e.nationId);
        }
        if ((e.type === 'betrayal' && !e.truce) || e.type === 'alliance-broken') {
          const key = [e.nationId, e.target].sort().join('|');
          if (traitors.includes(e.nationId) && proposedBy.get(key) === e.nationId) proposedThenBroken++;
        }
      }
      ev = s.events.length;
    }
    games++;
  }
  // V19.2 : une trahison par paire, et seulement s'il peut frapper (« une trahison, c'est une attaque ») : 1 sur 8 parties de 1 500 jours.
  assert.ok(proposedThenBroken >= 1, `alliances proposées puis rompues par le Traître : ${proposedThenBroken} sur ${games} parties`);
});

test('V17.17 Traître : son coup porté, il se fait oublier (demande la paix), pour courtiser une nouvelle victime', () => {
  assert.ok(P.traitre.peacePeriods > 0);
  assert.match(readSource('src/domain/engine/ai.js'), /arch === 'traitre' && rt0 && state\.turn < \(mem\.restUntil \?\? -1\) && since >= PERS\(\)\.traitre\.peacePeriods/);
});

// --- Rencontre en mer : laisser passer… puis attaque quand même -----------------------------------------------------
/** Convoi du joueur (port p03) et convoi de Roc-Épine (port p07) en sens opposés ; Roc-Épine a `ships` navires. */
function seaMeeting({ arch = 'conquerant', ships = 4, mine = 1, difficulty, turn = 12, seed = 'mer' } = {}) {
  const s = game({ seed, arch: { 'roc-epine': arch }, difficulty });
  s.provinces.p03.warships = 5; s.provinces.p07.warships = 6;
  assert.ok(E.queueMoveOrder(s, map, { nationId: ME, fromId: 'p03', toId: 'p07', units: { infantry: 20 }, warships: mine }).ok);
  assert.ok(E.queueMoveOrder(s, map, { nationId: 'roc-epine', fromId: 'p07', toId: 'p03', units: { infantry: 20 }, warships: ships }).ok);
  E.executePendingOrders(s, map);
  E.advanceDays(s, map, Math.ceil(s.transports[0].turns / 2) + 5);
  assert.equal(E.seaContactPending(s), true);
  s.controllers['roc-epine'] = 'ai'; // le dirigeant de l'autre convoi décide
  s.turn = Math.max(s.turn, turn);
  return s;
}

test('V17.17 mer : « Laisser passer » mais le Conquérant attaque quand même → guerre, bataille navale, message clair au journal', () => {
  const s = seaMeeting({ arch: 'conquerant' });
  const [c] = E.pendingSeaContacts(s), ev = s.events.length;
  const r = E.answerSeaContact(s, { contactId: c.id, engage: false });
  assert.ok(r.ok); assert.equal(r.ambushed, true); assert.equal(r.reason, 'conquest');
  assert.ok(atWar(s, ME, 'roc-epine'), 'guerre');
  const evs = s.events.slice(ev);
  assert.ok(evs.some(e => e.type === 'sea-contact-pass'), 'le joueur a bien laissé passer');
  const amb = evs.find(e => e.type === 'sea-ambush'); assert.ok(amb);
  const fight = evs.find(e => e.type === 'interception'); assert.ok(fight, 'bataille navale (règles existantes)');
  assert.equal(fight.attacker, 'roc-epine');
  const text = journalEntry(amb, map, ME).text;
  assert.match(text, /Vous aviez laissé passer le convoi de Roc-Épine, mais il attaque quand même le vôtre en pleine mer/);
  assert.match(text, /vous déclare la guerre/);
  assert.ok(eventBanners([amb], ME, { nation: id => id, province: id => id }).some(b => /attaque quand même/.test(b.text)));
  assert.equal(E.seaContactPending(s), false);
  // Le temps repart.
  const d = s.day; E.advanceDay(s, map); assert.equal(s.day, d + 1);
});

test('V17.17 mer : le Bâtisseur laisse passer ; sans navire de guerre, personne n’attaque ; trop faible, le Conquérant non plus', () => {
  for (const [opt, why] of [[{ arch: 'batisseur' }, 'Bâtisseur'], [{ arch: 'conquerant', ships: 0 }, 'sans navire'], [{ arch: 'conquerant', ships: 1, mine: 3 }, 'trop faible']]) {
    const s = seaMeeting(opt);
    const [c] = E.pendingSeaContacts(s), r = E.answerSeaContact(s, { contactId: c.id, engage: false });
    assert.ok(r.ok && !r.ambushed, why);
    assert.equal(s.diplomacy.wars.length, 0, `${why} : pas de guerre`);
  }
});

test('V17.17 mer : difficulté — en Facile le Traître n’attaque jamais et le Conquérant attend son délai de guerre', () => {
  const easyTraitor = seaMeeting({ arch: 'traitre', difficulty: 'facile', mine: 0 });
  const t = easyTraitor.transports;
  assert.equal(seaAmbushReason(easyTraitor, t.find(x => x.nationId === 'roc-epine'), t.find(x => x.nationId === ME)), null);
  const early = seaMeeting({ arch: 'conquerant', difficulty: 'facile', turn: 1 });
  early.turn = P.conquerant.startPeriods[0] + RULES.difficulty.facile.warDelay - 1;
  const e = early.transports;
  assert.equal(seaAmbushReason(early, e.find(x => x.nationId === 'roc-epine'), e.find(x => x.nationId === ME)), null);
  early.turn += 1;
  assert.equal(seaAmbushReason(early, e.find(x => x.nationId === 'roc-epine'), e.find(x => x.nationId === ME)), 'conquest');
  // Le Héros : seulement contre un joueur belliqueux.
  const h = seaMeeting({ arch: 'heros' }), ht = h.transports;
  assert.equal(seaAmbushReason(h, ht.find(x => x.nationId === 'roc-epine'), ht.find(x => x.nationId === ME)), null);
  aggress(h, ME, 'aurel'); aggress(h, ME, 'oroel');
  assert.equal(seaAmbushReason(h, ht.find(x => x.nationId === 'roc-epine'), ht.find(x => x.nationId === ME)), 'menace');
});

test('V17.17 mer : la fenêtre prévient que l’autre peut attaquer quand même ; toast adapté', () => {
  const ui = readSource('src/presentation/ui/sea-contact-ui.js');
  assert.match(ui, /son dirigeant peut décider d’attaquer quand même/);
  assert.match(ui, /r\.ambushed \?/);
});

// --- Tutoriel --------------------------------------------------------------------------------------------------------
function memoryStorage() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }

test('V17.17 tutoriel : OBLIGATOIRE au premier lancement (jamais proposé, aucune partie), jusqu’à ce qu’il soit terminé', () => {
  const store = memoryStorage();
  assert.equal(tutorialRequired(store, false), true, 'premier lancement');
  assert.equal(tutorialRequired(store, true), false, 'un joueur qui a déjà une partie n’est pas bloqué');
  markTutorialOffered(store, TUTO_REQUIRED);
  assert.equal(tutorialRequired(store, true), true, 'reste obligatoire tant qu’il n’est pas fini');
  markTutorialOffered(store, 'termine'); markTutorialDoneVersion(store);
  assert.equal(tutorialRequired(store, false), false);
  assert.equal(tutorialUpdatedSinceDone(store), false);
  store.setItem('frontieres-arken-tutoriel-version', String(TUTO_VERSION - 1));
  assert.equal(tutorialUpdatedSinceDone(store), true, 'nouvelle version : « Tutoriel (mis à jour) » sur l’accueil');
  assert.equal(TUTO_OFFER_KEY, 'frontieres-arken-tutoriel-propose');
  const app = readSource('app.js');
  assert.match(app, /setup\(\)\{[^\n]*tutorialGate\(Boolean\(raw\)\);\}/, 'au démarrage');
  assert.match(app, /export function beginNewGame\(\)\{\n  if\(requireTutorialFirst\(\)\)return;/, '« Nouvelle partie » reprend le tutoriel obligatoire');
  assert.match(app, /markTutorialOffered\(undefined,was==='termine'\|\|was===TUTO_REQUIRED\?was:'propose'\)/, 'l’obligation n’est pas effacée en le relançant');
});

test('V17.17 tutoriel : à jour — un port relié à toutes les nations, itinéraire, issue probable, attaque commune ⚑, troupes détectées, vitesse, capitales', () => {
  assert.ok(TUTO_VERSION >= 190);
  // V18.3 : bulles courtes ; les détails (durées, vitesse, issue probable) sont dans les fenêtres du jeu, et les étapes de
  // lecture sont devenues des bulles contextuelles (TUTORIAL_TIPS). « Troupes détectées » : la fenêtre s'explique d'elle-même.
  assert.ok(TUTORIAL_STEPS.length < 41);
  assert.match(tutorialText('port'), /le seul de Valmorne/); assert.match(tutorialText('port'), /toutes les nations/);
  assert.match(tutorialText('armee-en-route'), /Un seul ordre suffit/);
  assert.match(tutorialText('aide-bloquee'), /90 jours/); assert.match(tutorialText('aide-bloquee'), /Trahir/);
  assert.match(tutorialText('commune'), /point de rassemblement ⚑/); assert.match(tutorialText('commune'), /le même jour/);
  assert.match(tutorialText('date'), /▶/);
  // Règle écrite dans le cahier et dans le code.
  assert.match(readFileSync(new URL('../docs/V17-cahier-des-charges.md', import.meta.url), 'utf8'), /chaque nouvelle version met le tutoriel à jour/i);
  assert.match(readSource('src/presentation/tutorial.js'), /CHAQUE NOUVELLE VERSION MET LE TUTORIEL À JOUR/);
});

// --- Valmorne : bonus juste ---------------------------------------------------------------------------------------------
test('V17.17 bonus juste : Valmorne sans bonus (elle gagnait le plus), or de départ en plus pour les 4 autres nations', () => {
  const S = RULES.realtime.start.nation;
  assert.equal(S.valmorne, undefined);
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'bonus' });
  const base = s.nations.valmorne.treasury;
  for (const id of ['roc-epine', 'noireflamme', 'oroel', 'aurel']) assert.equal(s.nations[id].treasury, base + S[id].gold, id);
});

test('V17.17 relecture : le temps du tutoriel ne compte pas pour le minuteur des pubs (pas de pub imposée juste après)', () => {
  const ui = readFileSync(new URL('../src/presentation/ui/ad-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /running: onScreen && running && !inTutorialNow\(\)/);
});
