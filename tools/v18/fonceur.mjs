// V18.2 — Joueur simulé « fonceur » : la stratégie de Jack sur sa bêta du 11/12/2026 (« gagné en Normal en un peu plus de
// 2 ans sans construire un seul bâtiment »). Il ne construit RIEN ; tout son or part en infanterie ; il masse ses troupes sur
// une seule province de front et fonce vers la capitale ennemie la plus proche, une province après l'autre, dès que sa masse
// bat la garnison qu'il voit. Il passe par les mêmes ordres que le vrai joueur (aucune triche, aucune vision en plus).
// Diplomatie : il accepte les alliances des nations qu'il ne vise pas (protection gratuite), refuse les trêves de sa cible
// et accepte celles des autres. Variante « fonceur » (défaut, comme un humain) : tous les 30 jours, il propose aussi son
// alliance aux nations qu'il ne vise pas et une trêve à celles qui l'attaquent ; « fonceur-pur » : jamais.
import { aiSeaWildAttacks, seaWildOptions, stageToSea } from '../../src/domain/engine/ai-sea-lands.js';
import { RULES } from '../../src/domain/constants.js';
import { aiAttackSlice } from '../../src/domain/engine/ai.js';

const LAND = ['infantry', 'cavalry', 'armor', 'artillery'];
const atWar = (s, a, b) => (s.diplomacy.wars || []).some(w => w.active !== false && w.participants.includes(a) && w.participants.includes(b));
const allied = (s, a, b) => (s.diplomacy.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(a) && t.parties.includes(b));
const count = units => LAND.reduce((n, k) => n + (units?.[k] || 0), 0);

/** Distances (en provinces) depuis `fromIds` par la terre, en ne traversant que des provinces qui ne sont pas à moi. */
function hops(map, s, me, fromIds) {
  const d = new Map(fromIds.map(id => [id, 0])), q = [...fromIds];
  while (q.length) {
    const id = q.shift(), def = map.provinces.find(p => p.id === id);
    for (const n of def?.landConnections || []) if (s.provinces[n] && !d.has(n) && s.provinces[n].ownerId !== me) { d.set(n, d.get(id) + 1); q.push(n); }
  }
  return d;
}

/** Une décision du fonceur (appelée tous les quelques jours par la batterie). */
export function fonceur(s, map, E, { diplomate = true } = {}) {
  const me = s.playerNationId, mine = map.provinces.filter(p => s.provinces[p.id]?.ownerId === me);
  if (!mine.length) return;
  const others = Object.keys(s.nations).filter(id => id !== me && !s.nations[id].eliminated);
  // Cible : la capitale ennemie (non alliée) la plus proche par la terre ; déjà en guerre d'abord.
  const border = mine.filter(p => (p.landConnections || []).some(n => s.provinces[n] && s.provinces[n].ownerId !== me));
  const dist = hops(map, s, me, border.map(p => p.id));
  const capitals = others.filter(id => !allied(s, me, id)).map(id => ({ id, cap: s.nations[id].capitalId })).filter(x => s.provinces[x.cap]?.ownerId === x.id && dist.has(x.cap));
  capitals.sort((a, b) => Number(atWar(s, me, b.id)) - Number(atWar(s, me, a.id)) || dist.get(a.cap) - dist.get(b.cap) || a.id.localeCompare(b.id));
  const prey = capitals[0]?.id || others.find(id => !allied(s, me, id) && mine.some(p => (p.landConnections || []).some(n => s.provinces[n]?.ownerId === id)))
    // V22 (super-carte) : une nation qui ne tient plus que son île (aucune frontière terrestre) reste une proie, par la mer.
    || others.find(id => !allied(s, me, id));
  for (const p of E.proposalsToAnswer(s, me)) E.respondToProposal(s, { nationId: me, from: p.from, accept: p.from !== prey });
  // V19.1 (« pas de victoire tant qu'il reste des Barbares ») : plus aucune capitale ennemie à viser → il soumet les Barbares,
  // comme le ferait Jack (la province barbare la plus proche de ses terres, la moins gardée d'abord).
  const barbs = new Set(Object.keys(s.barbarians?.lands || {}).filter(id => s.provinces[id] && s.provinces[id].ownerId == null));
  const hunt = !capitals.length && barbs.size > 0;
  if (!prey && !hunt) return;
  // Province ennemie à prendre : voisine de mes terres, sur le plus court chemin vers la capitale visée.
  const capId = prey ? s.nations[prey].capitalId : null, toCap = prey && s.provinces[capId]?.ownerId === prey ? hops(map, s, me, [capId]) : null;
  const options = [];
  for (const p of mine) for (const n of p.landConnections || []) {
    const o = s.provinces[n]?.ownerId;
    if (hunt && barbs.has(n)) { options.push({ from: p.id, to: n, score: 100 + count(s.provinces[n].units) / 100 }); continue; }
    if (o === me || !o || allied(s, me, o) || (o !== prey && !atWar(s, me, o))) continue;
    options.push({ from: p.id, to: n, score: (o === prey ? 0 : 50) + (toCap?.get(n) ?? 20) });
  }
  options.sort((a, b) => a.score - b.score || a.to.localeCompare(b.to) || a.from.localeCompare(b.from));
  // V19.1 : terres barbares hors de portée directe (elles ne touchent que des alliés) : ordre lointain depuis sa plus grosse
  // armée, à travers ses provinces et celles de ses alliés, si elle bat la garnison (marge 1,2) ; sinon il masse ses troupes.
  if (hunt && !options.length) {
    // V22 (super-carte) : terres muettes (ou provinces ennemies) au-delà de la mer : débarquement (voir seaStrike).
    if (seaStrike(s, map, E, me, prey, hunt, barbs)) return;
    const target = [...barbs].sort((a, b) => count(s.provinces[a].units) - count(s.provinces[b].units) || a.localeCompare(b))[0];
    const big = [...mine].sort((a, b) => count(E.availableForces(s, b.id, me)) - count(E.availableForces(s, a.id, me)) || a.id.localeCompare(b.id))[0];
    const gold = Math.max(0, Math.floor(E.spendableTreasury(s, me))), lots = Math.floor(gold / RULES.units.infantry.cost);
    if (lots > 0) E.queueRecruitment(s, { nationId: me, provinceId: big.id, type: 'infantry', lots });
    const busy = (s.marches || []).some(m => m.nationId === me && (m.toId === target || m.finalId === target));
    const av = E.availableForces(s, big.id, me), units = Object.fromEntries(LAND.map(k => [k, Math.floor((av[k] || 0) * .9)]));
    if (!busy && E.combatValue({ units }) >= 1.2 * E.combatValue({ units: s.provinces[target].units })) E.queueRouteOrder(s, map, { nationId: me, fromId: big.id, toId: target, units });
    for (const p of mine) if (p.id !== big.id) { const a = E.availableForces(s, p.id, me), u = Object.fromEntries(LAND.map(k => [k, Math.floor((a[k] || 0) * .9)])); if (count(u) >= 20) E.queueRouteOrder(s, map, { nationId: me, fromId: p.id, toId: big.id, units: u }); }
    return;
  }
  const front = options[0];
  // V22 (super-carte) : plus rien à prendre par la terre (la nation visée ne tient plus que des îles, ou les terres muettes
  // sont au-delà de la mer) → débarquement depuis ses points de port, comme le ferait Jack ; sinon il rassemble sur son île.
  if (!front) { seaStrike(s, map, E, me, prey, hunt, barbs); return; }
  // Tout l'or en infanterie, sur la province de front (jamais de bâtiment).
  const gold = Math.max(0, Math.floor(E.spendableTreasury(s, me)));
  const lots = Math.floor(gold / RULES.units.infantry.cost);
  if (lots > 0) E.queueRecruitment(s, { nationId: me, provinceId: front.from, type: 'infantry', lots });
  // Attaque en masse : si la masse du front bat la garnison vue (marge 1,2), elle part presque entière.
  const launched = new Set();
  const slice = aiAttackSlice(s, map, me, front.from, front.to, 1.2, 'land');
  if (slice) {
    const av = E.availableForces(s, front.from, me), units = Object.fromEntries(LAND.map(k => [k, Math.floor((av[k] || 0) * .9)]));
    if (count(units) && E.queueMoveOrder(s, map, { nationId: me, fromId: front.from, toId: front.to, units }).ok) launched.add(front.from);
  }
  // Opportuniste (un humain regarde toute la carte) : toute province ennemie voisine que l'on peut prendre (capitale d'abord).
  for (const o of options.slice(1).sort((a, b) => Number(s.nations[s.provinces[b.to].ownerId]?.capitalId === b.to) - Number(s.nations[s.provinces[a.to].ownerId]?.capitalId === a.to) || a.score - b.score)) {
    if (launched.has(o.from)) continue;
    const sl = aiAttackSlice(s, map, me, o.from, o.to, 1.2, 'land');
    if (sl && E.queueMoveOrder(s, map, { nationId: me, fromId: o.from, toId: o.to, units: sl }).ok) launched.add(o.from);
  }
  // V22 : rien de lancé par la terre ce jour-là → la mer (une île ennemie ou muette au bout d'une route).
  if (!launched.size) seaStrike(s, map, E, me, prey, hunt, barbs);
  // Diplomatie d'un humain : alliance proposée aux voisines qu'il ne vise pas, trêve proposée à ceux qui l'attaquent.
  if (diplomate && s.day % 30 === 0) for (const id of others) {
    if (id === prey || allied(s, me, id)) continue;
    E.queueDiplomaticOrder(s, { nationId: me, target: id, action: atWar(s, me, id) ? 'ceasefire' : 'alliance' });
  }
  // Le reste rejoint le front : provinces de l'intérieur (90 %), autres frontières (60 %, le reste garde la porte).
  for (const p of mine) {
    if (p.id === front.from || launched.has(p.id)) continue;
    if ((s.marches || []).some(m => m.nationId === me && m.fromId === p.id && m.startDay === s.day)) continue;
    const av = E.availableForces(s, p.id, me), exposed = (p.landConnections || []).some(n => s.provinces[n] && s.provinces[n].ownerId !== me && !allied(s, me, s.provinces[n].ownerId));
    const share = exposed ? .6 : .9, units = Object.fromEntries(LAND.map(k => [k, Math.floor((av[k] || 0) * share)]));
    if (count(units) < 20) continue;
    E.queueRouteOrder(s, map, { nationId: me, fromId: p.id, toId: front.from, units });
  }
}
/**
 * V22 (super-carte) : plus rien à prendre par la terre (la nation visée ne tient plus que des îles, ou les terres muettes sont
 * au-delà de la mer) → débarquement depuis ses points de port, comme le ferait Jack ; sinon il rassemble vers le point de départ.
 * Renvoie true s'il y a une cible par la mer.
 */
function seaStrike(s, map, E, me, prey, hunt, barbs) {
  const target = id => { const o = s.provinces[id]?.ownerId; return o == null ? hunt && barbs.has(id) : o !== me && !allied(s, me, o) && (o === prey || atWar(s, me, o)); };
  const sea = seaWildOptions(s, map, me, target);
  if (!sea.length) return false;
  const gold = Math.max(0, Math.floor(E.spendableTreasury(s, me))), lots = Math.floor(gold / RULES.units.infantry.cost);
  if (lots > 0) E.queueRecruitment(s, { nationId: me, provinceId: sea[0].from, type: 'infantry', lots });
  const owner = s.provinces[sea[0].to]?.ownerId;
  if (owner && !atWar(s, me, owner)) E.queueDiplomaticOrder(s, { nationId: me, target: owner, action: 'war' });
  if (!aiSeaWildAttacks(s, map, me, { finishing: true, isTarget: target, margin: 1.2 })) stageToSea(s, map, me, target);
  return true;
}
