// V17.6 — carte « façon AM 3 » : fonctions PURES (sans DOM), testables sous Node (tests/v17-6.test.js).
//  1. Défilement horizontal sans fin : la carte est dessinée en plusieurs copies côte à côte ; la translation
//     horizontale est ramenée « modulo » la largeur d'une copie (on sort à droite, on revient par la gauche, sans à-coup
//     puisque les copies sont identiques). Le vertical reste borné (mapFrameTransform).
//  2. Niveaux de détail selon le zoom (monde → région → province).
//  3. Pastille du nombre de troupes : texte et couleur selon la vision du joueur (src/domain/vision.js, lu sans modification).
//  4. Grands noms de nations en travers de leur île (position, angle, taille dans le repère de la carte).
import { mapFrameTransform } from './map-orders-view.js';
import { WILD_NAME, isBarbarianProvince, troopCount } from '../domain/barbarians.js';
import { isGuardianHeld } from '../domain/guardians.js';
import { barbarianBadgeText } from './barbarians-view.js';
import { provinceTroopBreakdown } from './vision-view.js';
import { provinceIntel, perceivedForce, visibleProvinces } from '../domain/vision.js';

// --- 1. Bouclage horizontal --------------------------------------------------------------------------------------------

/**
 * V17.10.2 (retour de Jack : « on a l'impression qu'il y a 15 territoires », « deux fois le même ennemi autour de moi ») :
 * océan entre deux répétitions du monde, en LARGEURS DE CARTE. C'est la constante unique du bouclage : si la carte
 * change (nations espacées, île déplacée), tout suit (période, copies, zoom minimal). Avec 2,25, la période vaut
 * 3,25 largeurs : sur un téléphone couché (~860 × 390), le zoom minimal (WORLD_FIT) montre le monde entier, et jamais
 * deux fois le même point à l'écran (au plus un bout de répétition sur un bord quand on fait défiler).
 */
export const WRAP_OCEAN = 2.25;
/**
 * V17.10.2 : au zoom minimal, la carte n'occupe que 72 % de la vue « contain » : le monde entier reste visible ENTRE la
 * barre d'infos (en haut) et la barre du temps (en bas), avec de la marge (l'autre équipe peut écarter les nations).
 */
export const WORLD_FIT = .72;
/**
 * V17.12 (retour de Jack du 23/11 : « une espèce de grosse tache » au zoom minimal) : les îles sont écartées, le cadre de la
 * carte grandit (1536 × 1536 → 1826 × 1900) sans que les îles changent de taille. Le ZOOM reste défini par rapport à
 * l'ancien cadre : zoom 1 = autant de pixels par unité de carte qu'avant (« cover » d'un cadre de 1536 × 1536). Zoom
 * maximal, vue de lancement, taille des icônes et niveaux de détail sont donc identiques à la V17.11 ; seul le zoom
 * minimal descend plus bas, pour montrer le monde entier.
 */
export const ZOOM_REFERENCE = Object.freeze({ width: 1536, height: 1536 });
/** Pixels par unité de carte au zoom 1 (« cover » du cadre de référence). */
export const zoomOneScale = (viewport, ref = ZOOM_REFERENCE) => Math.max(Number(viewport?.width) / ref.width, Number(viewport?.height) / ref.height);
/** Période horizontale du bouclage (repère de la carte) : largeur de la carte + océan. */
export const wrapPeriod = (frame, ocean = WRAP_OCEAN) => Number(frame?.width) * (1 + ocean);
/** Même période, en pixels au zoom 1, pour une carte de largeur `contentWidth` pixels. */
export const wrapPeriodPx = (contentWidth, ocean = WRAP_OCEAN) => Number(contentWidth) * (1 + ocean);

/** Ramène x dans [-width/2, width/2[ (width = période du bouclage à l'écran, en pixels). */
export function wrapX(x, width) {
  const w = Number(width), v = Number(x) || 0;
  if (!(w > 0)) return v;
  const r = ((v + w / 2) % w + w) % w - w / 2;
  return Math.abs(r) < 1e-9 ? 0 : r;
}

/**
 * Nombre de copies à dessiner DE CHAQUE CÔTÉ de la carte d'origine pour que l'écran soit toujours couvert, quel que soit
 * x dans [-W/2, W/2[ : la carte d'origine (centrée sur le milieu de l'écran + x) peut finir au milieu de l'écran, il faut
 * alors ceil((largeur écran / 2) / W) copies pour aller jusqu'au bord. W = période au zoom minimal (le pire cas).
 */
export function wrapCopyCount(viewportWidth, periodAtMinZoom) {
  const vw = Number(viewportWidth), w = Number(periodAtMinZoom);
  if (!(vw > 0) || !(w > 0)) return 1;
  return Math.max(1, Math.ceil(vw / 2 / w - 1e-9));
}

/** Transformation de la carte : zoom borné, vertical borné (comme avant), horizontal bouclé sur la période (pixels au zoom 1). */
export function wrapTransform(transform, viewport, content, maxZoom, minZoom, edgeSlack, periodWidth = wrapPeriodPx(content.width)) {
  const bounded = mapFrameTransform(transform, viewport, content, maxZoom, minZoom, edgeSlack);
  return { scale: bounded.scale, x: wrapX(transform.x, periodWidth * bounded.scale), y: bounded.y };
}

/**
 * Toucher une copie : de combien déplacer la carte (en pixels) pour amener la carte d'origine sous le doigt.
 * La copie n°k est dessinée k périodes à droite de l'origine : on décale de k périodes (invisible, copies identiques).
 */
export const copyShift = (copyIndex, content, scale, periodWidth = wrapPeriodPx(content.width)) => (Number(copyIndex) || 0) * periodWidth * scale;

/**
 * Zoom minimal. V17.10.2 (retour de Jack : « il faut réellement pouvoir dézoomer », « je ne vois même pas les informations
 * complètes de mon pays ») : on descend jusqu'à WORLD_FIT × la vue « contain » (le monde entier, 5 nations et île
 * mystérieuse, tient à l'écran hors des barres d'interface), sauf si l'écran est plus large qu'une PÉRIODE (carte +
 * océan) : jamais deux fois le même point à l'écran. Zoom 1 = carte « cover ». Résultat ≤ 1.
 * Avant (V17.6) : jamais plus d'une largeur de carte, d'où un zoom minimal de 1 en paysage.
 */
export function wrapMinZoom(viewport, frame, period = wrapPeriod(frame), fit = WORLD_FIT, ref = frame) {
  const vw = Number(viewport?.width), vh = Number(viewport?.height);
  if (!(vw > 0) || !(vh > 0)) return 1;
  // V17.12 : `ref` = cadre qui définit le zoom 1 (ZOOM_REFERENCE dans l'interface ; par défaut le cadre lui-même).
  const cover = Math.max(vw / ref.width, vh / ref.height), contain = Math.min(vw / frame.width, vh / frame.height);
  return Math.min(1, Math.max(fit * contain / cover, vw / (period * cover)));
}

/**
 * V17.18.1 (bêta de Jack : « un voile noir qui prend la moitié de l'écran, qui disparaît quand on zoome et réapparaît quand
 * on dézoome ») : au zoom minimal, la carte n'occupe que WORLD_FIT de la hauteur, et la marge de glisse verticale (PAN_SLACK)
 * permet de la pousser vers le bas ou le haut : jusqu'à ~45 % de l'écran n'était plus couvert par la carte (fond du cadre,
 * noir sur le téléphone). Fond de mer ajouté AUTOUR de la carte, dans le même calque : bande de `seaBackdropMargin` unités
 * au-dessus et au-dessous du cadre, sur toute la largeur du SVG (copies comprises).
 * Marge = 1,5 hauteur d'écran au zoom minimal (en unités de carte) : plus que tout ce que la glisse permet de découvrir.
 */
export function seaBackdropMargin(viewport, minZoom, pixelsPerUnitAtZoomOne) {
  const vh = Number(viewport?.height), z = Number(minZoom), k = Number(pixelsPerUnitAtZoomOne);
  if (!(vh > 0) || !(z > 0) || !(k > 0)) return 0;
  return Math.ceil(1.5 * vh / (z * k));
}

/**
 * Rectangle (pixels de l'écran, repère du cadre) couvert par le SVG de la carte, fond de mer compris, pour une transformation
 * { scale, x, y } — même géométrie que measureFrame / applyTransform (map-view.js) : SVG large de la carte + 2 × copies
 * périodes (pixels au zoom 1), centré sur le cadre, origine de la transformation au centre de la carte d'origine.
 * `margin` en unités de carte, `pixelsPerUnit` = pixels par unité au zoom 1. Sert aux tests (« la carte couvre tout l'écran »).
 */
export function mapScreenRect({ viewport, content, periodPx, copies, margin = 0, pixelsPerUnit = 1 }, transform) {
  const vw = viewport.width, vh = viewport.height, s = transform.scale, half = copies * periodPx + content.width / 2;
  const halfH = content.height / 2 + margin * pixelsPerUnit;
  return {
    left: vw / 2 + transform.x - s * half, right: vw / 2 + transform.x + s * half,
    top: vh / 2 + transform.y - s * halfH, bottom: vh / 2 + transform.y + s * halfH
  };
}

/** Repère de la carte (x) ramené dans la période d'origine [0, période[ (période = largeur de carte + océan). */
export const wrapMapX = (x, period) => ((Number(x) % period) + period) % period;

// --- 2. Niveaux de détail ------------------------------------------------------------------------------------------------

/** Seuils en pixels d'écran par unité de carte (indépendant de la taille du téléphone). */
export const DETAIL_THRESHOLDS = Object.freeze({ region: .6, province: 1.0 });
export const DETAIL_NAMES = Object.freeze(['monde', 'region', 'province']);
/**
 * 0 = « monde » (zoom minimal) : grands noms de nations, pastilles de troupes, drapeaux des capitales ; noms de provinces,
 *     bâtiments et points d'embarquement masqués.
 * 1 = « région » : + noms de provinces, bâtiments, ports.
 * 2 = « province » (zoom fort) : tout, noms de nations estompés.
 */
export function detailLevel(pixelsPerUnit) {
  const k = Number(pixelsPerUnit) || 0;
  return k >= DETAIL_THRESHOLDS.province ? 2 : k >= DETAIL_THRESHOLDS.region ? 1 : 0;
}

/**
 * Échelle des icônes (--ui) : les pastilles et noms grossissent un peu dans le repère de la carte quand on dézoome
 * (sinon illisibles vue du monde entier) et rétrécissent quand on zoome (sinon énormes) : zoom^-0,6.
 */
export const iconScale = scale => Math.pow(Math.max(.05, Number(scale) || 1), -.6);

// --- 3. Pastilles de troupes ---------------------------------------------------------------------------------------------

/** Nombre court : 950 → « 950 », 1 234 → « 1,2k », 12 500 → « 13k ». */
export function formatTroops(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  if (v < 1000) return String(v);
  if (v < 10000) return `${(Math.round(v / 100) / 10).toString().replace('.', ',')}k`;
  return `${Math.round(v / 1000)}k`;
}

const allied = (state, a, b) => (state.diplomacy?.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties?.includes(a) && t.parties?.includes(b));

/** Couleur de la pastille : 'own' (vert), 'ally' (bleu), 'enemy' (rouge), 'neutral' (gris : garnison neutre). */
export function badgeTone(state, ownerId, viewer = state.playerNationId) {
  if (ownerId === null || ownerId === undefined) return 'neutral';
  if (ownerId === viewer) return 'own';
  return allied(state, viewer, ownerId) ? 'ally' : 'enemy';
}

/**
 * Pastille d'une province pour `viewer` : { text, tone, known, count }.
 * Troupes connues (ses provinces, celles des alliés, provinces ennemies visibles et non retranchées) : effectif exact
 * (unités terrestres + navires, renforts stationnés compris, comme la force perçue) ; sinon « ? ».
 * `seen` : ensemble visibleProvinces déjà calculé (facultatif).
 */
export function troopBadge(state, map, provinceId, seen = null, viewer = state.playerNationId) {
  const visible = seen || visibleProvinces(state, map, viewer);
  const intel = provinceIntel(state, map, viewer, provinceId, visible);
  // V19 : garnison barbare, toujours connue, montrée arrondie (« ≈400 » au départ en Normal), pastille brune.
  // V22 : les Gardiens de l'île mystérieuse, même règle (arrondie, toujours connue), pastille violette.
  if (isBarbarianProvince(state, provinceId)) { const count = troopCount(state.provinces[provinceId].units); return { text: barbarianBadgeText(state.provinces[provinceId].units), tone: isGuardianHeld(state, provinceId) ? 'guardian' : 'barbarian', known: true, count }; }
  const tone = badgeTone(state, intel?.ownerId ?? null, viewer);
  if (!intel || !intel.troopsKnown) return { text: '?', tone, known: false, count: null };
  const force = perceivedForce(state, map, viewer, provinceId, visible);
  const count = Object.values(force.units || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  // V19.1.1 (bêta de Jack : « 280 troupes annoncées alors que je n'en ai plus ») : la pastille de SES provinces ne compte plus
  // les renforts alliés stationnés comme « vos troupes », ni les troupes déjà engagées dans un départ (groupe ⚑). Chiffre
  // principal = ses troupes libres ; à côté, petites pastilles : ➜ en partance, 🤝 alliés stationnés (ou, chez un allié,
  // ses propres troupes stationnées en vert). Même total que la force perçue (rien n'est caché, rien n'est compté deux fois).
  const t = provinceTroopBreakdown(state, provinceId, viewer);
  if (!t.mine && intel.ownerId !== viewer) return { text: formatTroops(count), tone, known: true, count };
  const main = intel.ownerId === viewer ? t.free : Math.max(0, count - t.mine);
  const out = { text: formatTroops(main), tone, known: true, count: main };
  if (intel.ownerId !== viewer && t.free) out.mine = t.free;
  if (t.leaving) out.leaving = t.leaving;
  if (intel.ownerId === viewer && count - t.mine > 0) out.allies = count - t.mine;
  return out;
}

/** Toutes les pastilles d'un coup (une seule passe de vision). */
export function troopBadges(state, map, viewer = state.playerNationId) {
  const seen = visibleProvinces(state, map, viewer);
  return Object.fromEntries(map.provinces.map(d => [d.id, troopBadge(state, map, d.id, seen, viewer)]));
}

// --- 4. Grands noms de nations -------------------------------------------------------------------------------------------

function polygonStats(points) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i], [x1, y1] = points[(i + 1) % points.length], f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  a /= 2;
  if (Math.abs(a) < 1e-9) { const n = points.length || 1; return { area: 0, x: points.reduce((s, p) => s + p[0], 0) / n, y: points.reduce((s, p) => s + p[1], 0) / n }; }
  return { area: Math.abs(a), x: cx / (6 * a), y: cy / (6 * a) };
}

/** Point dans un polygone [[x, y]…] (règle pair-impair). */
function insidePoly(x, y, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi || 1e-12) + xi) c = !c;
  }
  return c;
}
/**
 * V19.1 : nom d'une bande sauvage de l'anneau (longue, étroite, courbe). Points intérieurs de la bande sur une grille ; le nom
 * se pose à côté du repère de la province (pastille, ville), là où la bande est la plus droite, et suit sa direction locale.
 * { x, y, angle, size } ou null.
 */
/** Points le long de la ligne d'un nom (pour tester les chevauchements). */
function labelLine(l, chars) {
  const len = chars * .9 * l.size, r = l.angle * Math.PI / 180, out = [];
  for (let t = -len / 2; t <= len / 2; t += 20) out.push([l.x + t * Math.cos(r), l.y + t * Math.sin(r)]);
  return out;
}
function ringLabel(d, others = [], chars = 15) {
  const pts = d.geometry.points, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), STEP = 10, R = 230;
  const inner = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += STEP) for (let y = Math.min(...ys); y <= Math.max(...ys); y += STEP) if (insidePoly(x, y, pts)) inner.push([x, y]);
  if (inner.length < 10) return null;
  const a = d.markerAnchor, local = ([cx, cy]) => {
    const near = inner.filter(([x, y]) => (x - cx) ** 2 + (y - cy) ** 2 <= R * R);
    const mx = near.reduce((n, p) => n + p[0], 0) / near.length, my = near.reduce((n, p) => n + p[1], 0) / near.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of near) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = Math.max(1e-6, tr - l1);
    return { x: mx, y: my, angle: 0.5 * Math.atan2(2 * sxy, sxx - syy) * 180 / Math.PI, straight: l1 / l2, n: near.length };
  };
  const SIZE = 30, taken = others.flatMap(o => labelLine(o, Math.max(3, [...o.text].length)).map(p => ({ p, gap: (o.size + SIZE) * .7 })));
  const clear = l => labelLine({ ...l, size: SIZE }, chars).every(([x, y]) => taken.every(({ p, gap }) => Math.hypot(p[0] - x, p[1] - y) > gap));
  const cands = [];
  for (let k = 0; k < inner.length; k += 3) {
    const [x, y] = inner[k], dist = Math.hypot(x - a.x, y - a.y);
    if (dist < 230 || dist > 600) continue;
    cands.push(local(inner[k]));
  }
  cands.sort((p, q) => q.straight * q.n - p.straight * p.n);
  const best = cands.find(clear) || cands[0] || local([a.x, a.y]);
  let angle = best.angle;
  if (angle > 90) angle -= 180; else if (angle < -90) angle += 180;
  return { x: Math.round(best.x), y: Math.round(best.y), angle: Math.round(angle * 10) / 10, size: SIZE };
}
/**
 * Étiquettes de nations : une par groupe de provinces d'un même propriétaire sur une même île (landmassId), quand le
 * groupe compte au moins 2 provinces ou que c'est le plus grand groupe de la nation (une nation réduite à une province
 * garde son nom). La garnison neutre (propriétaire null) n'a pas d'étiquette.
 * @returns {{ nationId, text, x, y, angle, size, provinceIds }[]} dans le repère de la carte ; angle en degrés (±22 max).
 */
export function nationLabels(map, state, shortName = id => map.nations.find(n => n.id === id)?.short || id) {
  const groups = new Map();
  for (const d of map.provinces) {
    // V19 : les provinces des Barbares ont leur grand nom (« TERRES SAUVAGES »), comme une nation.
    // V22 (super-carte) : l'île des Gardiens a son nom (« ÎLE MYSTÉRIEUSE ») ; les petites îles barbares n'en ont pas (la
    // pastille et le nom de la province suffisent : 5 grands noms de plus dans la mer intérieure feraient fouillis).
    if (isGuardianHeld(state, d.id)) { const key = `gardiens|${d.landmassId}`; if (!groups.has(key)) groups.set(key, { nationId: 'gardiens', provinceIds: [] }); groups.get(key).provinceIds.push(d.id); continue; }
    if (d.isle && isBarbarianProvince(state, d.id)) continue;
    const owner = map.wild && isBarbarianProvince(state, d.id) ? 'barbares' : state.provinces[d.id]?.ownerId;
    if (owner === null || owner === undefined) continue;
    const key = `${owner}|${d.landmassId}`;
    if (!groups.has(key)) groups.set(key, { nationId: owner, provinceIds: [] });
    groups.get(key).provinceIds.push(d.id);
  }
  // V18 (super-continent : une seule terre) : un groupe = des provinces d'un même propriétaire reliées par la terre ; sinon le
  // nom d'une nation aux provinces dispersées tomberait au milieu d'une autre. Sur les îles, un groupe d'une île reste entier
  // quand ses provinces se touchent (cas de départ).
  const byId = new Map(map.provinces.map(d => [d.id, d]));
  const split = g => {
    if (!map.landOnly && !map.provincesPerNation) return [g]; // V22 : la super-carte (un grand continent) aussi
    const left = new Set(g.provinceIds), parts = [];
    while (left.size) {
      const start = [...left][0], part = [], todo = [start];
      left.delete(start);
      while (todo.length) { const id = todo.pop(); part.push(id); for (const n of byId.get(id)?.landConnections || []) if (left.has(n)) { left.delete(n); todo.push(n); } }
      parts.push({ nationId: g.nationId, provinceIds: g.provinceIds.filter(id => part.includes(id)) });
    }
    return parts;
  };
  // V19 : la terre sauvage est une longue bande en L : son nom se répète sur des tronçons d'au plus 4 provinces voisines (ordre
  // b01…b12 = le long de la bande), sinon il tomberait au milieu du continent.
  const chunk = g => {
    // V19.1 : l'anneau de bandes sauvages séparées (map.wild.ring) — un nom par bande, même seule.
    if (g.nationId === 'barbares' && map.wild?.ring) return g.provinceIds.map(id => ({ nationId: g.nationId, provinceIds: [id], ring: true }));
    if (g.nationId !== 'barbares' || g.provinceIds.length <= 4) return [g];
    const ids = [...g.provinceIds].sort(), n = Math.ceil(ids.length / 4), size = Math.ceil(ids.length / n);
    return Array.from({ length: n }, (_, i) => ({ nationId: g.nationId, provinceIds: ids.slice(i * size, (i + 1) * size) })).filter(x => x.provinceIds.length);
  };
  const all = [...groups.values()].flatMap(split).flatMap(chunk), largest = new Map(), ringGroups = [];
  for (const g of all) { const best = largest.get(g.nationId); if (!best || g.provinceIds.length > best.provinceIds.length) largest.set(g.nationId, g); }
  const out = [];
  for (const g of all) {
    if (g.provinceIds.length < 2 && !g.ring && g.nationId !== 'gardiens' && (largest.get(g.nationId) !== g || g.nationId === 'barbares')) continue;
    const defs = g.provinceIds.map(id => map.provinces.find(p => p.id === id));
    if (g.ring) { ringGroups.push({ g, d: defs[0] }); continue; }
    // Centre = barycentre des polygones pondéré par leur aire.
    let area = 0, x = 0, y = 0;
    for (const d of defs) { const s = polygonStats(d.geometry.points); const w = s.area || 1; area += w; x += s.x * w; y += s.y * w; }
    x /= area; y /= area;
    // Axe principal des sommets (ACP 2 × 2) : le nom suit la longueur de l'île.
    const pts = defs.flatMap(d => d.geometry.points);
    let sxx = 0, syy = 0, sxy = 0;
    for (const [px, py] of pts) { sxx += (px - x) ** 2; syy += (py - y) ** 2; sxy += (px - x) * (py - y); }
    let angle = 0.5 * Math.atan2(2 * sxy, sxx - syy) * 180 / Math.PI;
    // Île plus haute que large : le nom la traverse à l'horizontale ; sinon il suit l'île, incliné de 22° au plus.
    // V19 : le nom des Terres sauvages suit la bande, même à la verticale (bande de l'est).
    angle = g.nationId === 'barbares' ? angle : Math.abs(angle) > 45 ? 0 : Math.max(-22, Math.min(22, angle));
    // Étendue le long de l'axe retenu et en travers : taille des lettres.
    const r = angle * Math.PI / 180, ux = Math.cos(r), uy = Math.sin(r);
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    for (const [px, py] of pts) { const a = (px - x) * ux + (py - y) * uy, b = -(px - x) * uy + (py - y) * ux; minA = Math.min(minA, a); maxA = Math.max(maxA, a); minB = Math.min(minB, b); maxB = Math.max(maxB, b); }
    const text = (g.nationId === 'barbares' ? WILD_NAME : g.nationId === 'gardiens' ? (map.guardians?.name || 'Île mystérieuse') : String(shortName(g.nationId))).toLocaleUpperCase('fr');
    const chars = Math.max(3, [...text].length);
    // Lettres espacées de 0,22 em : largeur ≈ chars × 0,9 em. Le nom occupe ~85 % de la longueur de l'île.
    const mute = g.nationId === 'barbares' || g.nationId === 'gardiens';
    const size = Math.round(Math.max(mute ? 34 : 56, Math.min(mute ? 80 : 120, (maxA - minA) * .85 / (chars * .9), (maxB - minB) * .36)));
    out.push({ nationId: g.nationId, text, x: Math.round(x), y: Math.round(y), angle: Math.round(angle * 10) / 10, size, provinceIds: g.provinceIds });
  }
  // V19.1 : les noms des bandes sauvages, posés après ceux des nations pour ne pas les chevaucher.
  const text = WILD_NAME.toLocaleUpperCase('fr');
  for (const { g, d } of ringGroups) { const r = ringLabel(d, out, [...text].length); if (r) out.push({ nationId: g.nationId, text, ...r, provinceIds: g.provinceIds }); }
  return out.sort((a, b) => a.nationId < b.nationId ? -1 : a.nationId > b.nationId ? 1 : a.x - b.x);
}
