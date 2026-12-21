// V19.3 — écran « Échanges » : propositions et annonces seulement (demande de Jack, 14/12/2026).
// « Les seules communications qu'on ait, ce doit être les propositions des autres nations (guerre ou alliance avec nous) et le
// fait que d'autres nations sont en guerre ou en alliance. On ne supprime pas le reste, on le MASQUE. »
// Module pur (aucun DOM) : il ne change ni le moteur, ni les décisions des IA, ni les sauvegardes — seulement ce qui est montré.
import { proposalsToAnswer } from '../domain/game-engine.js';
import { talkBadgeCount } from './leaders-view.js';

/**
 * RÉGLAGE UNIQUE. `chatter: false` = le « blabla » des dirigeants (menaces, compliments, bavardages, réponses, phrases
 * d'ambiance du fil public) est masqué partout : écran Échanges, badge, journal, bandeau du haut, annonces du tour.
 * Pour tout remettre comme en V19.2 : passer `chatter` à `true` (rien d'autre à changer ; docs/V19.3-cahier-des-charges.md).
 */
export const ECHANGES = Object.freeze({ chatter: false, maxAnnouncements: 40 });

/** Le blabla est-il affiché ? (`opts.chatter` permet aux tests de vérifier les deux réglages.) */
export const chatterOn = (opts = {}) => (opts.chatter ?? ECHANGES.chatter) === true;

/** Une entrée de journal (ou un événement) masquée avec le blabla : les lignes « ÉCHANGE » du fil public. */
export function isChatterEntry(entry) {
  return Boolean(entry) && (entry.category === 'talk' || entry.type === 'talk');
}
/** Journal (récent, historique, récapitulatif) : sans les lignes de blabla quand il est masqué. */
export function visibleJournalEntries(entries, opts = {}) {
  return chatterOn(opts) ? (entries || []) : (entries || []).filter(e => !isChatterEntry(e));
}

/**
 * Propositions qui attendent la réponse du joueur (alliance, cessez-le-feu, avec ou sans or) — une ligne chacune.
 * Toute offre que le moteur range dans `state.diplomacy.proposals` y apparaît, quelle que soit sa raison.
 */
export function proposalLines(state, name, me = state.playerNationId) {
  return proposalsToAnswer(state, me).map(p => {
    const gold = Math.max(0, Number(p.amount) || 0), demand = Math.max(0, Number(p.demand) || 0), A = name(p.from);
    const text = p.action === 'alliance' ? `${A} vous propose une alliance.`
      : `${A} vous propose un cessez-le-feu${gold > 0 ? ` et vous offre ${gold} or` : demand > 0 ? ` contre ${demand} or` : ''}.`;
    return { key: `proposal:${p.from}:${p.action}:${p.turn}`, from: p.from, action: p.action, gold, demand, text,
      turn: p.turn, day: Number.isFinite(p.day) ? p.day : null, again: Math.max(0, Number(p.refusedBefore) || 0) };
  });
}

const pairKey = (a, b) => [a, b].sort().join('|');
const whenKey = e => Number.isFinite(e.day) ? `d${e.day}` : `t${e.turn}`;
function helpWhat(e, name, provinceName) {
  const x = e.against ? name(e.against) : null;
  return e.help === 'island' ? 'de prendre l’île mystérieuse avec vous' : e.help === 'attack' ? `d’attaquer ${x} avec vous`
    : x ? `de vous défendre contre ${x}` : e.provinceId ? `de défendre ${provinceName(e.provinceId)}` : 'de vous défendre';
}
/**
 * Annonce courte d'un événement (guerre, alliance, rupture, trahison, cessez-le-feu, réponse à une demande d'aide), ou null.
 * `kind` : war | betrayal | alliance | break | peace | refusal | help. `mine` : le joueur est concerné.
 */
export function announcementOf(e, me, name, provinceName = id => id) {
  if (!e) return null;
  const A = e.nationId, B = e.target, mine = A === me || B === me;
  const other = A === me ? B : A;
  const out = (kind, text) => ({ kind, text, mine, a: A, b: B, pair: pairKey(A, B), when: whenKey(e), turn: e.turn, day: Number.isFinite(e.day) ? e.day : null });
  switch (e.type) {
    case 'diplomatic-action':
      if (e.proposal) return null; // une offre entre deux autres nations n'est pas encore un fait ; la nôtre a sa ligne « à répondre »
      if (e.action === 'war') return out('war', A === me ? `⚔ Vous déclarez la guerre à ${name(B)}.` : B === me ? `⚔ ${name(A)} vous déclare la guerre.` : `⚔ ${name(A)} déclare la guerre à ${name(B)}.`);
      if (e.action === 'alliance' && e.accepted === true) return out('alliance', mine ? `🤝 Alliance conclue avec ${name(other)}.` : `🤝 Alliance conclue entre ${name(A)} et ${name(B)}.`);
      if (e.action === 'ceasefire' && e.accepted === true) return out('peace', mine ? `🕊 Cessez-le-feu avec ${name(other)}.` : `🕊 Cessez-le-feu entre ${name(A)} et ${name(B)}.`);
      if (!mine || e.accepted !== false) return null;
      // Refus : seulement ceux qui concernent le joueur (sa proposition refusée, ou son propre refus).
      if (e.viaTalk) return out('refusal', A === me ? `Vous refusez ${e.action === 'alliance' ? 'l’alliance' : 'le cessez-le-feu'} de ${name(B)}.` : `${name(A)} refuse ${e.action === 'alliance' ? 'votre alliance' : 'votre cessez-le-feu'}.`);
      return e.action === 'alliance' ? out('refusal', A === me ? `${name(B)} refuse votre alliance.` : `Vous refusez l’alliance de ${name(A)}.`) : null;
    case 'ceasefire-offer':
      if (e.accepted) return out('peace', mine ? `🕊 Cessez-le-feu avec ${name(other)}.` : `🕊 Cessez-le-feu entre ${name(A)} et ${name(B)}.`);
      return mine ? out('refusal', A === me ? `${name(B)} refuse votre cessez-le-feu.` : `Vous refusez le cessez-le-feu de ${name(A)}.`) : null;
    case 'diplomacy':
      if (e.relation === 'war') return out('war', e.reason === 'combat' ? (A === me ? `⚔ Vous attaquez ${name(B)} : c’est la guerre.` : B === me ? `⚔ ${name(A)} vous attaque : c’est la guerre.` : `⚔ ${name(A)} attaque ${name(B)} : c’est la guerre.`)
        : mine ? `⚔ Guerre avec ${name(other)}.` : `⚔ Guerre entre ${name(A)} et ${name(B)}.`);
      if (e.relation === 'alliance') return out('alliance', mine ? `🤝 Alliance conclue avec ${name(other)}.` : `🤝 Alliance conclue entre ${name(A)} et ${name(B)}.`);
      if (e.relation === 'ceasefire') return out('peace', mine ? `🕊 Cessez-le-feu avec ${name(other)}.` : `🕊 Cessez-le-feu entre ${name(A)} et ${name(B)}.`);
      return null;
    case 'hostility-war': return out('war', mine ? `⚔ Guerre avec ${name(other)} : l’hostilité a dépassé le seuil.` : `⚔ Guerre entre ${name(A)} et ${name(B)} : l’hostilité a dépassé le seuil.`);
    case 'auto-war': return out('war', mine ? `⚔ Guerre avec ${name(other)} : vos troupes se sont affrontées.` : `⚔ Guerre entre ${name(A)} et ${name(B)} : leurs troupes se sont affrontées.`);
    case 'betrayal':
      if (e.truce) return out('betrayal', B === me ? `🗡 Trahison : ${name(A)} rompt la trêve et vous attaque.` : A === me ? `🗡 Vous rompez la trêve avec ${name(B)} : c’est la guerre.` : `🗡 Trahison : ${name(A)} rompt la trêve et attaque ${name(B)}.`);
      return out('betrayal', B === me ? `🗡 Trahison : ${name(A)}, votre allié, vous attaque.` : A === me ? `🗡 Vous trahissez ${name(B)}, votre allié : c’est la guerre.` : `🗡 Trahison : ${name(A)} attaque son allié ${name(B)}.`);
    case 'alliance-broken': return out('break', B === me ? `💔 ${name(A)} rompt son alliance avec vous.` : A === me ? `💔 Vous rompez votre alliance avec ${name(B)}.` : `💔 ${name(A)} rompt son alliance avec ${name(B)}.`);
    // V19.2 : abandon d'un allié en perdition (rupture + cessez-le-feu demandé à son ennemi, avec tribut) — public.
    case 'ally-abandoned': {
      const C = e.enemy, left = B === me ? `${name(A)} vous abandonne` : A === me ? `Vous abandonnez ${name(B)}` : `${name(A)} abandonne ${name(B)}`;
      const peace = C === me ? 'vous demande la paix' : A === me ? `demandez la paix à ${name(C)}` : `demande la paix à ${name(C)}`;
      return { ...out('break', `💔 ${left} et ${peace}.`), mine: mine || C === me };
    }
    case 'help-answer': if (B !== me) return null;
      return out('help', `${e.accepted ? '🤝' : '✋'} ${name(A)} ${e.accepted ? 'accepte' : 'refuse'} ${helpWhat(e, name, provinceName)}.`);
    case 'help-broken': if (B !== me) return null;
      return out('help', `✋ ${name(A)} avait promis ${helpWhat(e, name, provinceName)}… et n’est pas venu.`);
    default: return null;
  }
}
/**
 * Annonces, les plus récentes d'abord. Une seule ligne par fait : même paire de nations, même sorte, même jour
 * (une guerre annoncée deux fois — « X vous déclare la guerre » puis « Guerre avec X », ou une trahison suivie de
 * « c'est la guerre » — n'en fait qu'une). La ligne gardée est la plus parlante (WAR_RANK), à défaut la première publiée.
 * Seulement entre nations de la carte (`nationIds`).
 */
const GROUP = { war: 'war', betrayal: 'war', break: 'break' };
// Ligne gardée : trahison > déclaration > autre guerre ; abandon d'un allié (V19.2, plus parlant) > simple rupture.
const warRank = (e, a) => a.kind === 'betrayal' ? 3 : e.type === 'diplomatic-action' || e.type === 'ally-abandoned' ? 2 : 1;
export function announcementLines(state, name, { me = state.playerNationId, nationIds = null, provinceName, limit = ECHANGES.maxAnnouncements } = {}) {
  const known = nationIds ? new Set(nationIds) : null, best = new Map();
  (state.events || []).forEach((e, index) => {
    const a = announcementOf(e, me, name, provinceName);
    if (!a || (known && !(known.has(a.a) && known.has(a.b)))) return;
    const key = `${GROUP[a.kind] || a.kind}|${a.pair}|${a.when}`, rank = GROUP[a.kind] ? warRank(e, a) : 0, old = best.get(key);
    if (!old || rank > old.rank) best.set(key, { ...a, rank, index: old ? Math.min(old.index, index) : index });
  });
  return [...best.values()].sort((x, y) => y.index - x.index).slice(0, limit).map(({ rank, index, ...a }) => ({ ...a, key: `a${index}` }));
}
/**
 * Badge du bouton « Échanges ». Blabla masqué : les propositions qui attendent une réponse (rien d'autre n'en demande).
 * Blabla affiché : le compte d'avant (messages adressés au joueur et sans réponse).
 */
export function echangesBadgeCount(state, me = state.playerNationId, opts = {}) {
  if (chatterOn(opts)) return talkBadgeCount(state, me);
  try { return proposalsToAnswer(state, me).length; } catch { return 0; }
}
