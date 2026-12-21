// V19 — Les Barbares dans l'interface : fiche d'une province barbare, puce « terres fertiles », position de la horde sur la
// carte. Fonctions pures, sans DOM : testables sous Node.
import { LAND_UNIT_TYPES, RULES } from '../domain/constants.js';
import { formatDate } from '../domain/realtime/clock.js';
import { BARBARIANS_NAME, WILD_NAME, atWarWithBarbarians, barbariansLeft, isBarbarianProvince, isWildLand, roughly, troopCount } from '../domain/barbarians.js';

const B = () => RULES.realtime.barbarians;
const F = () => RULES.realtime.food;
/** Couleur des Barbares (provinces, pastille, horde) : brun sombre des Terres sauvages. */
export const BARBARIAN_COLOR = '#6b5643';
export const BARBARIAN_CREST = '🪓';
/** Pastille de troupes d'une province barbare : « ≈600 » (effectif arrondi, toujours connu). */
export const barbarianBadgeText = units => `≈${roughly(troopCount(units))}`;
const perMonth = n => String(Math.round(n * RULES.realtime.daysPerPeriod / RULES.realtime.incomeDays * 10) / 10).replace('.', ',');

/** Puce « terres fertiles » d'une province (sauvage) : vivres et or. Vide hors des Terres sauvages. */
export function wildYieldText(state, provinceId) {
  if (!isWildLand(state, provinceId)) return '';
  const food = F().provinceDaily * B().foodFactor, gold = Math.floor(RULES.baseIncome * B().goldFactor);
  return `🌾 Terres fertiles : ${food} vivres / jour (3 × une province, + ${F().farmDaily} par niveau de ferme) · 💰 or : +${perMonth(gold)} / mois (moitié d’une province)`;
}
/**
 * Fiche d'une province tenue par les Barbares, pour le joueur. { kicker, chips, sources } ; sources = provinces du joueur
 * voisines (de la plus fournie à la moins fournie) d'où attaquer directement.
 */
export function barbarianSheetView(state, map, provinceId, available = () => ({})) {
  const p = state.provinces[provinceId], d = map.provinces.find(x => x.id === provinceId);
  const count = troopCount(p.units), base = state.barbarians?.lands?.[provinceId] || {}, cap = Math.round(troopCount(base) * B().growthCap);
  const stronghold = (state.barbarians?.strongholds || []).includes(provinceId);
  // V19.1 : détail arrondi à 5 près (à 50 près, « 250 guerriers (250 fantassins et 50 cavaliers) » ne s'additionnait pas).
  const units = [['infantry', 'fantassins'], ['cavalry', 'cavaliers']].filter(([k]) => p.units[k]).map(([k, l]) => `${Math.max(5, Math.round(p.units[k] / 5) * 5)} ${l}`).join(' et ');
  const me = state.playerNationId;
  const sources = (d?.landConnections || []).filter(id => state.provinces[id]?.ownerId === me)
    .map(id => ({ id, n: LAND_UNIT_TYPES.reduce((s, k) => s + (available(id)[k] || 0), 0) })).sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
  const inv = state.barbarians?.invasion;
  const chips = [
    `🪓 ${stronghold ? 'Place forte barbare' : 'Terre barbare'} : garnison d’environ ${roughly(count)} guerriers${units ? ` (${units})` : ''}, toujours visible`,
    `📈 Elle grossit de ${B().growthPct} % par an (au plus ${roughly(cap)} guerriers). Elle ne bouge jamais et n’attaque pas : seules les invasions sortent des Terres sauvages`,
    isWildLand(state, provinceId) ? wildYieldText(state, provinceId) : '🌾 Province reprise par les Barbares : la reprendre rend ses vivres et son or habituels',
    // V19.6 : attaquer les Barbares = guerre avec eux, pour toujours (ligne rouge quand le joueur l'est déjà).
    atWarWithBarbarians(state, me) ? '⚔ EN GUERRE avec les Barbares : ni paix, ni trêve, ni alliance possible' : '⚔ Pas de diplomatie avec les Barbares : les attaquer, c’est entrer en guerre avec eux pour toujours (ni paix ni alliance)',
    `Prenez-les par la force, seul ou à plusieurs (＋ Grouper, ⚑). Venez nombreux : une attaque repoussée rentre chez elle`,
    // V19.6 : la victoire solo demande tout le territoire, terres barbares comprises.
    `🏁 Victoire solo : tout le territoire, terres barbares comprises (encore ${barbariansLeft(state)} ${barbariansLeft(state) > 1 ? 'terres barbares' : 'terre barbare'})`,
    inv && inv.phase !== 'return' ? `🪓 Une horde est en campagne contre ${map.nations.find(n => n.id === inv.targetId)?.short || '?'} (${troopCount(inv.units)} guerriers)` : '',
    sources.length ? '' : '🧭 Aucune de vos provinces ne touche celle-ci : un ordre lointain passe par vos provinces et celles de vos alliés'
  ].filter(Boolean);
  return { kicker: `${WILD_NAME} · ${BARBARIANS_NAME}`, chips, sources: sources.map(s => s.id), stronghold, atWar: atWarWithBarbarians(state, me) };
}
/**
 * Position de la horde sur la carte (repère de la carte) : { x, y, count, phase, toId, fromId, text } ou null.
 * En marche : sur la droite entre les deux repères ; au siège : à côté de la province assiégée.
 */
export function hordeToken(state, map, day = state.day) {
  const inv = state.barbarians?.invasion;
  if (!inv) return null;
  const at = id => map.provinces.find(p => p.id === id)?.markerAnchor;
  const a = at(inv.fromId), b = at(inv.toId);
  if (!a || !b) return null;
  let x = b.x, y = b.y;
  if (inv.phase === 'siege') { x = b.x - 70; y = b.y + 40; }
  else {
    const f = Math.max(0, Math.min(1, (day + 1 - inv.departDay) / Math.max(1, inv.arriveDay - inv.departDay)));
    const g = .15 + .7 * f;
    x = a.x + (b.x - a.x) * g; y = a.y + (b.y - a.y) * g;
  }
  const count = troopCount(inv.units), name = id => map.provinces.find(p => p.id === id)?.name || '?';
  const text = inv.phase === 'siege' ? `Horde barbare (${count} guerriers) : siège de ${name(inv.toId)}, assaut ${Math.min(RULES.realtime.battle.assaults, (inv.assaults || 0) + 1)} / ${RULES.realtime.battle.assaults}`
    : inv.phase === 'return' ? `Horde barbare (${count} guerriers) : retour aux Terres sauvages`
    : `Horde barbare (${count} guerriers) en marche vers ${name(inv.toId)}, arrivée le ${formatDate(inv.arriveDay)}`;
  return { x: Math.round(x), y: Math.round(y), count, phase: inv.phase, toId: inv.toId, fromId: inv.fromId, text };
}
/** Province annoncée par le préavis (cible de la horde avant son départ) : { provinceId, launchDay, targetId } ou null. */
export const noticeMarker = state => state.barbarians?.notice ? { provinceId: state.barbarians.notice.toId, launchDay: state.barbarians.notice.launchDay, targetId: state.barbarians.notice.targetId } : null;
export { isBarbarianProvince, isWildLand };
