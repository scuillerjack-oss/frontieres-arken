// V19.4 — Pastille de troupes touchable et surface touchable des provinces (docs/V19.4-cahier-des-charges.md).
// Module PUR (aucun DOM) : la géométrie de la pastille est la même pour le dessin (ui/map-view.js) et pour la mesure
// (tests/v19-4-pastilles.test.js, tools/carte/mesure-touchable.mjs).
//
// Repère : unités de la carte, autour du point de la province (markerAnchor), AVANT le facteur « ui-scale » (--ui).
// À l'écran : 1 unité = pxPerUnit × zoom pixels CSS ; la pastille est en plus multipliée par --ui = zoom^-0,6.
// Au zoom 1 (zoom de lancement minimal) en paysage 915 × 412 : pxPerUnit = 915 / 1536 ≈ 0,596 px CSS par unité.

/** Paysage de référence (téléphone de Jack, Chrome mobile) et zoom de lancement minimal. */
export const REFERENCE_VIEWPORT = Object.freeze({ width: 915, height: 412 });
export const REFERENCE_ZOOM_SIDE = 1536; // ZOOM_REFERENCE de map-am3-view.js (zoom 1 = « cover » d'un cadre 1536 × 1536)
export const referencePxPerUnit = (viewport = REFERENCE_VIEWPORT) => Math.max(viewport.width, viewport.height) / REFERENCE_ZOOM_SIDE;

/**
 * V19.4 : agrandissement de TOUTE la carte, par carte (« si toute la carte doit être un peu agrandie, ce n'est pas grave ») :
 * au zoom 1, la carte est dessinée viewScale fois plus grande, les icônes (pastilles, noms, drapeaux) gardent leur taille à
 * l'écran. Les îles (provinces dessinées sur la carte Leonardo, impossibles à redécouper) : × ISLANDS_VIEW_SCALE ; le
 * super-continent garde 1 (ses petites provinces sont agrandies par le générateur, tools/carte/continent-v18.py).
 */
export const ISLANDS_MAP_ID_V19_4 = 'arken-v9-leonardo';
export const ISLANDS_VIEW_SCALE = 1.6;
// V22 : une carte peut fixer son agrandissement (`viewScale`, super-carte : 2 — 48 provinces dans le même cadre).
export const viewScaleOf = m => Number(m?.viewScale) > 0 ? Number(m.viewScale) : m?.id === ISLANDS_MAP_ID_V19_4 ? ISLANDS_VIEW_SCALE : 1;

/** Taille minimale d'une cible tactile (px CSS), recommandation courante (Apple 44 pt, Android 48 dp). */
export const TOUCH_TARGET_PX = 44;

/**
 * Pastille principale : V19.1.1 → 42 unités de haut, texte 30 ; V19.4 → 50 de haut, texte 36 (« un peu plus grosse »).
 * Zone tactile : rectangle transparent d'au moins HIT_MIN unités (≥ 44 px CSS au zoom 1 en 915 × 412), centré sur la pastille.
 */
export const BADGE = Object.freeze({ y: -56, height: 50, font: 36, charWidth: 22, pad: 26, minWidth: 52, hitMin: 76, hitPad: 6,
  mini: Object.freeze({ height: 32, font: 22, charWidth: 15, pad: 14, minWidth: 36, gap: 4, dy: -12 }) });

/** Largeur de la pastille principale pour un texte donné. */
export const badgeWidth = text => Math.max(BADGE.minWidth, BADGE.pad + String(text ?? '').length * BADGE.charWidth);
/** Largeur d'une petite pastille (➜ N, 🤝 N, vos troupes chez l'allié). */
export const miniWidth = text => Math.max(BADGE.mini.minWidth, BADGE.mini.pad + String(text ?? '').length * BADGE.mini.charWidth);

/**
 * Disposition complète d'une pastille : pastille principale, petites pastilles à droite, zone tactile englobante.
 * @param {string} text  texte principal (« 218 », « ≈250 », « ? »)
 * @param {string[]} minis textes des petites pastilles, dans l'ordre d'affichage
 * @returns {{ pill:{x,y,width,height}, minis:Array<{x,y,width,height,text}>, hit:{x,y,width,height} }} (coins haut-gauche)
 */
export function badgeLayout(text, minis = []) {
  const w = badgeWidth(text), pill = { x: -w / 2, y: BADGE.y - BADGE.height / 2, width: w, height: BADGE.height };
  let x = w / 2 + BADGE.mini.gap;
  const out = minis.map(t => { const mw = miniWidth(t), m = { x, y: BADGE.y + BADGE.mini.dy - BADGE.mini.height / 2, width: mw, height: BADGE.mini.height, text: t }; x += mw + BADGE.mini.gap; return m; });
  const left = pill.x - BADGE.hitPad, right = (out.length ? out.at(-1).x + out.at(-1).width : pill.x + pill.width) + BADGE.hitPad;
  const width = Math.max(BADGE.hitMin, right - left), cx = (left + right) / 2;
  const top = Math.min(pill.y, ...out.map(m => m.y)) - BADGE.hitPad, bottom = pill.y + pill.height + BADGE.hitPad;
  const height = Math.max(BADGE.hitMin, bottom - top), cy = (top + bottom) / 2;
  return { pill, minis: out, hit: { x: cx - width / 2, y: cy - height / 2, width, height } };
}

/**
 * Étiquette d'une province (sans la pastille), approximée par des rectangles : ville (ou étoile de capitale), drapeau de
 * capitale / place forte, nom (police 36, ~0,62 em par lettre). Ces éléments laissent passer le doigt (pointer-events:none) :
 * le territoire reste touchable dessous, mais on ne le VOIT plus — d'où la mesure « libre » (hors pastille et hors étiquette).
 */
export function labelBoxes(name, { capital = false, flag = false } = {}) {
  const nameW = Math.max(40, String(name ?? '').length * 22.5 + 10);
  const boxes = [{ x: -nameW / 2, y: 46 - 24, width: nameW, height: 48 }];
  boxes.push(capital ? { x: -26, y: -24, width: 52, height: 52 } : { x: -17, y: -17, width: 34, height: 34 });
  if (capital || flag) boxes.push({ x: -86, y: -40, width: 58, height: 62 });
  return boxes;
}

// --- Mesure sur une grille de pixels CSS -------------------------------------------------------------------------------

function fillPolygon(mask, w, h, pts, ox, oy, k) {
  // Remplissage par lignes de balayage (règle pair-impair), centre des pixels.
  const P = pts.map(([x, y]) => [x * k - ox, y * k - oy]);
  for (let row = 0; row < h; row++) {
    const y = row + .5, xs = [];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [x1, y1] = P[i], [x2, y2] = P[j];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let n = 0; n + 1 < xs.length; n += 2) {
      const a = Math.max(0, Math.ceil(xs[n] - .5)), b = Math.min(w - 1, Math.floor(xs[n + 1] - .5));
      for (let c = a; c <= b; c++) mask[row * w + c] = 1;
    }
  }
}
function clearRect(mask, w, h, r, ox, oy, k) {
  const x0 = Math.max(0, Math.floor(r.x * k - ox)), x1 = Math.min(w, Math.ceil((r.x + r.width) * k - ox));
  const y0 = Math.max(0, Math.floor(r.y * k - oy)), y1 = Math.min(h, Math.ceil((r.y + r.height) * k - oy));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * w + x] = 0;
}
/** Côté (px) du plus grand carré entièrement dans le masque (programmation dynamique). */
function largestSquare(mask, w, h) {
  const dp = new Uint16Array(w * h); let best = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!mask[i]) continue;
    dp[i] = x && y ? 1 + Math.min(dp[i - 1], dp[i - w], dp[i - w - 1]) : 1;
    if (dp[i] > best) best = dp[i];
  }
  return best;
}
const count = mask => mask.reduce((n, v) => n + v, 0);
const shift = (r, a, s) => ({ x: a.x + r.x * s, y: a.y + r.y * s, width: r.width * s, height: r.height * s });

/**
 * Mesure, pour chaque province d'une carte, à un zoom donné :
 *   area      : surface du territoire (px² CSS) ;
 *   square    : côté du plus grand carré inscrit dans le territoire (px) — sa « plus petite largeur » utile ;
 *   touchable : surface touchable hors pastilles (toutes les pastilles de la carte : une voisine peut déborder) ;
 *   touchSquare : plus grand carré touchable hors pastilles ;
 *   free      : surface hors pastilles ET hors étiquettes (nom, ville, drapeau) — territoire visible et touchable ;
 *   freeSquare: plus grand carré libre.
 * @param {object} map carte (provinces : geometry.points, markerAnchor, name)
 * @param {object} o
 * @param {number} [o.pxPerUnit] px CSS par unité au zoom 1 (défaut : paysage 915 × 412)
 * @param {number} [o.zoom=1]    zoom de la carte ; --ui = zoom^-0,6 ÷ viewScale
 * @param {number} [o.viewScale] agrandissement de toute la carte (viewScaleOf) : territoires × viewScale, icônes inchangées
 * @param {Set<string>} [o.capitals] provinces avec étoile et drapeau
 * @param {Set<string>} [o.flags]    autres provinces avec drapeau (places fortes barbares)
 * @param {string} [o.badgeText='≈250'] texte de pastille supposé (4 caractères : cas large courant)
 * @param {boolean} [o.badges=true] compter les pastilles touchables (false : mesure « avant », pastilles non touchables)
 */
export function measureTouch(map, { pxPerUnit = referencePxPerUnit(), zoom = 1, viewScale = viewScaleOf(map), capitals = new Set(), flags = new Set(), badgeText = '≈250', badges = true } = {}) {
  const k = pxPerUnit * viewScale * zoom, ui = Math.pow(zoom, -.6) / viewScale, layout = badgeLayout(badgeText);
  const hits = badges ? map.provinces.map(d => shift(layout.hit, d.markerAnchor, ui)) : [];
  const labels = map.provinces.flatMap(d => labelBoxes(d.name, { capital: capitals.has(d.id), flag: flags.has(d.id) }).map(r => shift(r, d.markerAnchor, ui))
    .concat(badges ? [] : [shift(layout.pill, d.markerAnchor, ui)])); // pastille non touchable : elle cache quand même le territoire
  const out = {};
  for (const d of map.provinces) {
    const pts = d.geometry.points, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const ox = Math.floor(Math.min(...xs) * k) - 1, oy = Math.floor(Math.min(...ys) * k) - 1;
    const w = Math.ceil(Math.max(...xs) * k) - ox + 2, h = Math.ceil(Math.max(...ys) * k) - oy + 2;
    const mask = new Uint8Array(w * h); fillPolygon(mask, w, h, pts, ox, oy, k);
    const area = count(mask), square = largestSquare(mask, w, h);
    const touch = mask.slice(); for (const r of hits) clearRect(touch, w, h, r, ox, oy, k);
    const free = touch.slice(); for (const r of labels) clearRect(free, w, h, r, ox, oy, k);
    out[d.id] = { id: d.id, name: d.name, area, square, touchable: count(touch), touchSquare: largestSquare(touch, w, h), free: count(free), freeSquare: largestSquare(free, w, h) };
  }
  return out;
}

/**
 * Seuils retenus (V19.4) au zoom de lancement (zoom 1, × viewScale) en paysage 915 × 412 :
 *   - touchSquare ≥ 36 px : hors pastilles, le territoire garde une épaisseur d'au moins 36 px (bandes sauvages, longues et
 *     étroites, comprises) — on le touche sans viser, à côté de la pastille ;
 *   - touchable ≥ 4 × 44² px² (~7 700 px²) : au moins quatre endroits où poser le doigt hors pastilles ;
 *   - free ≥ 2 × 44² px² (~3 900 px²) : hors pastilles ET étiquettes (nom, ville, drapeau), il reste un vrai morceau de territoire
 *     visible à toucher.
 * Seule exception : l'îlot de l'île mystérieuse (p21, TOUCH_EXEMPT), minuscule par nature ; sa pastille touchable mène à sa
 * fiche (bouton « 🏰 Territoire »), et son nom reste affiché à tous les zooms.
 */
export const TOUCH_THRESHOLDS = Object.freeze({ touchSquare: 36, touchable: 4 * TOUCH_TARGET_PX * TOUCH_TARGET_PX, free: 2 * TOUCH_TARGET_PX * TOUCH_TARGET_PX });
export const TOUCH_EXEMPT = Object.freeze(['p21']);
/** Les mesures d'une province respectent-elles les seuils ? Renvoie la liste des seuils manqués (vide si tout va bien). */
export const touchFailures = m => Object.entries(TOUCH_THRESHOLDS).filter(([key, min]) => m[key] < min).map(([key]) => key);
