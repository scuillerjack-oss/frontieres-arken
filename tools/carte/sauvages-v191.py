# V19.1 — L'anneau des Terres sauvages (docs/V19.1-cahier-des-charges.md, retour de bêta de Jack du 14/12/2026 :
# « 5-6 territoires max, mais des grands territoires allongés (pas larges), qui viennent prendre le tour du continent »).
#
# Exécuté par `python3 tools/carte/continent-v18.py --v191`, juste après le découpage du super-continent de la V18.1 (variables
# `full`, `land`, fonctions gfbm, connected_fix, inside…) : le continent garde EXACTEMENT ses formes et ses 20 provinces
# (c01…c20, mêmes voisinages entre elles), mis à l'échelle SCALE (la plus grande qui tient dans le cadre avec l'anneau).
# Six bandes sauvages b01…b06, longues et étroites (≈ 1/3 de la largeur d'une province), collées à la côte, font le tour du
# continent comme un anneau DISCONTINU (un bras de mer entre deux bandes) ; chaque bande touche 1 à 3 provinces de nations et
# chacune des 5 nations touche au moins une bande. Une seule place forte.
#
# Sorties (déterministes) :
#   assets/carte-arken-v191-sauvage.jpg          (1826 × 1900)
#   tools/carte/arken-v191-continent-carte.json
#   src/map/arken-v191-continent-data.js          (module généré, ne pas modifier à la main)
# Les sorties de la V18.1 et de la V19 (parties commencées avant) ne sont PAS réécrites.

NB = 6
WIDTH_SHARE = .27                # épaisseur de la bande / largeur d'une province normale (√ aire moyenne)
GAP = 70                         # bras de mer entre deux bandes, en pixels de côte (à l'échelle du cadre)
MIN_CONTACT = 22                 # pixels de frontière commune pour un voisinage
WILD_NAMES = ['Hurlevent', 'Crocsauvage', 'Haute-Lande', 'Ronceloup', 'Brumefange', 'Friche-Rouge']
STRONG_NAME = 'Roc-Tonnerre'
WILD_META = {'id': 'barbares', 'name': 'Terres sauvages', 'people': 'les Barbares', 'color': '#6b5643', 'crest': 'axe'}

ys0, xs0 = np.nonzero(land)
crop = full[ys0.min():ys0.max() + 1, xs0.min():xs0.max() + 1]
PAD = 300
nation_of_lab = lambda v: ID_ORDER[v // 4]


def continent_at(scale_):
    small = cv2.resize((crop + 1).astype(np.uint8), None, fx=scale_, fy=scale_, interpolation=cv2.INTER_NEAREST).astype(int) - 1
    sh, sw = small.shape
    lab_ = np.full((sh + 2 * PAD, sw + 2 * PAD), -1)
    lab_[PAD:PAD + sh, PAD:PAD + sw] = small
    lc = lab_ >= 0
    l_, _ = label(lc)
    lc = binary_fill_holes(l_ == (np.argmax(np.bincount(l_.ravel())[1:]) + 1))
    lab_[~lc] = -1
    return lab_, lc


def coast_walk(lab_, lc):
    """Contour extérieur du continent (ordre de parcours) et province de chaque point de côte."""
    cs, _ = cv2.findContours(lc.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)[:, 0, :]
    prov_ = lab_[c[:, 1], c[:, 0]]
    return c, prov_


def best_span(prov_, i0, i1, P, maxp=3, minrun=12):
    """Plus long sous-arc de [i0, i1) (indices modulo P) qui ne longe que maxp provinces au plus (passages < minrun ignorés)."""
    idx = [(i0 + k) % P for k in range(i1 - i0)]
    seq = [int(prov_[j]) for j in idx]
    # passages trop courts : rattachés au passage précédent (un coin de province n'est pas un voisinage)
    runs = []
    for k, v in enumerate(seq):
        if runs and runs[-1][0] == v:
            runs[-1][2] = k + 1
        else:
            runs.append([v, k, k + 1])
    for r in runs:
        if r[2] - r[1] < minrun and len(runs) > 1:
            r[0] = None
    best = (0, 0, 0)
    lo = 0
    for hi in range(len(runs)):
        while len({r[0] for r in runs[lo:hi + 1] if r[0] is not None}) > maxp:
            lo += 1
        a, b = runs[lo][1], runs[hi][2]
        if b - a > best[0]:
            best = (b - a, a, b)
    return i0 + best[1], i0 + best[2]


def choose_arcs(prov_, P, T, gap):
    """Six arcs de côte (indices de départ et de fin, modulo P) : tour complet découpé en 6, bras de mer entre deux arcs,
    chaque arc ramené à 3 provinces au plus ; décalage choisi pour que les 5 nations touchent un arc, avec les arcs les plus
    longs et les plus réguliers possibles."""
    best = None
    for phi in range(0, P, max(1, P // 360)):
        arcs, ok = [], True
        for k in range(NB):
            a = phi + round(k * P / NB) + gap // 2
            b = phi + round((k + 1) * P / NB) - gap // 2
            a2, b2 = best_span(prov_, a, b, P)
            a2, b2 = a2 + int(.6 * T), b2 - int(.6 * T)   # extrémités arrondies : rien ne déborde sur une 4e province
            if b2 - a2 < 5 * T:
                ok = False
                break
            arcs.append((a2, b2))
        if not ok:
            continue
        # Nations touchées par un arc : passages d'au moins 40 points de côte (un coin ne compte pas).
        touched = []
        for a, b in arcs:
            cnt = {}
            for j in range(a, b):
                v = int(prov_[j % P]); cnt[v] = cnt.get(v, 0) + 1
            touched.append({nation_of_lab(v) for v, c in cnt.items() if c >= 40})
        if len(set().union(*touched)) < 5:
            continue
        per_nation = [sum(n in t for t in touched) for n in ID_ORDER]
        lens = [b - a for a, b in arcs]
        # Équité d'abord (V19.1 : chaque nation au contact d'au moins 2 bandes si possible), puis des bandes longues et régulières.
        score = min(per_nation) * 100000 + min(lens) * 2 + sum(lens) / NB
        if best is None or score > best[0]:
            best = (score, phi, arcs)
    return best


def ring_at(scale_):
    lab_, lc = continent_at(scale_)
    CHb, CWb = lab_.shape
    c, prov_ = coast_walk(lab_, lc)
    P = len(c)
    prov_w = math.sqrt(lc.sum() / 20)
    T = WIDTH_SHARE * prov_w
    best = choose_arcs(prov_, P, int(T), int(GAP * scale_))
    if best is None:
        return None
    _, phi, arcs = best
    # Chaque pixel de mer : point de côte le plus proche (indice le long du contour) et distance à la côte.
    cimg = np.ones((CHb, CWb), bool)
    cimg[c[:, 1], c[:, 0]] = False
    dist_, (iy, ix) = distance_transform_edt(cimg, return_indices=True)
    index_img = np.full((CHb, CWb), -1)
    index_img[c[:, 1], c[:, 0]] = np.arange(P)
    near = index_img[iy, ix]
    wob = cv2.resize(gfbm((CHb // 4, CWb // 4), 4, 3, 1914), (CWb, CHb), interpolation=cv2.INTER_LINEAR)
    fin = cv2.resize(gfbm((CHb // 2, CWb // 2), 3, 14, 1915), (CWb, CHb), interpolation=cv2.INTER_LINEAR)
    wl = np.full((CHb, CWb), -1)
    for k, (a, b) in enumerate(arcs):
        pos = (near - a) % P
        inside_arc = (pos <= b - a) & (near >= 0)
        along = np.minimum(pos, b - a - pos).astype(float)
        taper = np.sqrt(np.clip(along / (1.2 * T), 0, 1))           # bouts arrondis
        reach = T * taper * (1 + .18 * wob) + 5 * fin
        m = inside_arc & ~lc & (dist_ < reach)
        m = gaussian_filter(m.astype(float), 2.5) > .5
        m &= ~lc
        lab_m, n_m = label(m)
        touch = cv2.dilate(lc.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        keep = max((q for q in range(1, n_m + 1) if (touch & (lab_m == q)).any()), key=lambda q: (lab_m == q).sum())
        m = binary_fill_holes((lab_m == keep) | lc) & ~lc & (wl < 0)
        wl[m] = k
    return lab_, lc, wl, T, arcs, P


for SCALE in np.arange(1.0, .70, -.01):
    lab_big, lc_big, wl_big, thick, arcs, P = ring_at(SCALE)
    yb, xb = np.nonzero(lc_big | (wl_big >= 0))
    bw_, bh_ = xb.max() - xb.min() + 1, yb.max() - yb.min() + 1
    if bw_ <= W - 2 * MARGIN_X and bh_ <= H - MARGIN_TOP - MARGIN_BOTTOM:
        break
OX = (W - bw_) // 2 - xb.min()
OY = MARGIN_TOP + ((H - MARGIN_TOP - MARGIN_BOTTOM) - bh_) // 2 - yb.min()


def place(a, fill):
    out = np.full((H, W), fill, dtype=a.dtype)
    ys_, xs_ = np.nonzero(a != fill)
    out[ys_ + OY, xs_ + OX] = a[ys_, xs_]
    return out


full19 = place(lab_big, -1)
land_c = full19 >= 0
lw_full = place(wl_big, -1)
wild = lw_full >= 0
land19 = land_c | wild
yy, xx = np.mgrid[0:H, 0:W].astype(float)
print(f'V19.1 : échelle {SCALE:.2f}, épaisseur {thick:.0f} px, continent {int(land_c.sum())} px, anneau {int(wild.sum())} px '
      f'({wild.sum() / land_c.sum():.2f}), arcs {[b - a for a, b in arcs]} / {P}', file=sys.stderr)

# Ordre b01…b06 : dans le sens des aiguilles d'une montre depuis le nord (angle autour du centre du continent).
cy_c, cx_c = np.nonzero(land_c)[0].mean(), np.nonzero(land_c)[1].mean()
cen = [np.argwhere(lw_full == i).mean(0) for i in range(NB)]
order = sorted(range(NB), key=lambda i: (np.degrees(np.arctan2(cen[i][1] - cx_c, -(cen[i][0] - cy_c))) + 360) % 360)
labels26 = np.where(full19 >= 0, full19, -1)
for rank, i in enumerate(order):
    labels26[lw_full == i] = 20 + rank
labels26[~land19] = -1

# --- Voisinages, polygones, repères ------------------------------------------------------------------------------------
N = 20 + NB
ids191 = [f'c{i + 1:02d}' for i in range(20)] + [f'b{i + 1:02d}' for i in range(NB)]
contact = np.zeros((N, N), int)
for a, b in ((labels26[:, :-1], labels26[:, 1:]), (labels26[:-1, :], labels26[1:, :])):
    mm = (a >= 0) & (b >= 0) & (a != b)
    np.add.at(contact, (a[mm], b[mm]), 1)
contact = contact + contact.T
v18nb = {p['id']: list(p['landNeighbors']) for p in out_provinces}
nb191 = {ids191[i]: sorted(set(ids191[j] for j in range(N) if contact[i, j] >= MIN_CONTACT and (i >= 20 or j >= 20))
                           | set(v18nb[ids191[i]] if i < 20 else [])) for i in range(N)}
sea19 = ~land19
coast19 = cv2.dilate(sea19.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land19
prov191 = []
for i in range(N):
    m = (labels26 == i).astype(np.uint8)
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    poly = cv2.approxPolyDP(c, 1.6, True)[:, 0, :].tolist()
    dt = distance_transform_edt(m)
    if i >= 20:   # repère d'une bande : le point le plus large près du milieu de la bande (pas un bout)
        pts = np.argwhere(m)
        mid = pts[np.argmin(((pts - pts.mean(0)) ** 2).sum(1))]
        dmid = np.hypot(*(np.mgrid[0:H, 0:W] - mid[:, None, None]))
        score = dt - .02 * dmid
        cyx = np.unravel_index(np.argmax(np.where(m > 0, score, -1e9)), dt.shape)
    else:
        cyx = np.unravel_index(np.argmax(dt), dt.shape)
    if i < 20:
        nid = ID_ORDER[i // 4]
        meta = {'name': NATION_META[nid][5][i % 4], 'nation': nid, 'biome': NATION_META[nid][4]}
    else:
        meta = {'name': WILD_NAMES[i - 20], 'nation': None, 'biome': 'wild', 'wild': True}
    # allongement : longueur (axe principal) / largeur moyenne (aire / longueur)
    ptsxy = np.argwhere(m)[:, ::-1].astype(float)
    ev = np.linalg.eigvalsh(np.cov((ptsxy - ptsxy.mean(0)).T)) if i >= 20 else [1, 1]
    prov191.append({'id': ids191[i], **meta, 'center': [int(cyx[1]), int(cyx[0])], 'landNeighbors': nb191[ids191[i]], 'polygon': poly,
                    'coastPixels': int((coast19 & (labels26 == i)).sum()), 'area': int(m.sum()),
                    'width': float(2 * dt.max()) if i >= 20 else 0., 'length': float(cv2.arcLength(c, True) / 2) if i >= 20 else 0.})
FROZEN_C = frozen_centers('tools/carte/arken-v191-continent-carte.json')   # V19.4 : repères figés (durées de marche inchangées)
for p in prov191:
    old = FROZEN_C.get(p['id'])
    if old and inside(old, p['polygon']):
        p['center'] = list(old)
for p in prov191:
    assert inside(p['center'], p['polygon']), p['id']
    for q in p['landNeighbors']:
        assert p['id'] in nb191[q]
v18 = {p['id']: [q for q in p['landNeighbors']] for p in out_provinces}
for p in prov191[:20]:
    mine = [q for q in p['landNeighbors'] if q.startswith('c')]
    assert mine == v18[p['id']], p['id']

# Une seule place forte : une bande dont chaque nation voisine touche aussi une autre bande (personne n'a pour seule porte une
# place forte) ; de préférence face à une seule nation et au front le plus court (le moins de provinces voisines), puis la plus grande.
nation191 = {p['id']: p['nation'] for p in prov191}
wild191 = prov191[20:]
nat_touch = {p['id']: sorted({nation191[q] for q in p['landNeighbors'] if nation191[q]}) for p in wild191}
cands = [p for p in wild191 if all(any(n in nat_touch[o['id']] for o in wild191 if o is not p) for n in nat_touch[p['id']])]
strong = min(cands or wild191, key=lambda p: (len(nat_touch[p['id']]), sum(1 for q in p['landNeighbors'] if nation191[q]), -p['area']))['id']
for p in wild191:
    p['stronghold'] = p['id'] == strong
    if p['stronghold']:
        p['name'] = STRONG_NAME
prov_w_full = math.sqrt(sum(p['area'] for p in prov191[:20]) / 20)
for p in wild191:
    nat_prov = [q for q in p['landNeighbors'] if nation191[q]]
    print(f"V19.1 : {p['id']} {p['name']:14s} voisines {p['landNeighbors']} nations {nat_touch[p['id']]} "
          f"aire {p['area']} largeur {p['width']:.0f} ({p['width'] / prov_w_full:.2f} × province) longueur ≈ {p['length']:.0f} "
          f"(× {p['length'] / max(1, p['width']):.1f})", file=sys.stderr)
    assert 1 <= len(nat_prov) <= 3, (p['id'], nat_prov)
touching = sorted({n for v in nat_touch.values() for n in v})
print(f'V19.1 : nations au contact des Barbares {touching} · place forte {strong} · bandes par nation '
      f'{ {n: sum(n in v for v in nat_touch.values()) for n in ID_ORDER} }', file=sys.stderr)
assert len(touching) == 5

pairs19 = [(a['center'], b['center']) for a in prov191 for b in prov191 if b['id'] in a['landNeighbors'] and a['id'] < b['id']]
d19 = np.array([math.dist(a, b) for a, b in pairs19])
ref19 = min(range(100, 400), key=lambda r: abs(np.clip(20 * d19 / r, 15, 30).mean() - 20))
print(f'V19.1 : référence des marches {ref19} · moyenne {np.clip(20 * d19 / ref19, 15, 30).mean():.1f} j · {len(pairs19)} frontières', file=sys.stderr)

caps19 = {nid: ids191[ID_ORDER.index(nid) * 4] for nid in ID_ORDER}
data19 = {
    'source': 'assets/carte-arken-v191-sauvage.jpg', 'imageSize': [W, H], 'mapVersion': 20,
    'landDistanceReference': ref19, 'decor': DECOR,
    'nations': [{'id': nid, 'name': NATION_META[nid][0], 'short': NATION_META[nid][1], 'color': NATION_META[nid][2], 'crest': NATION_META[nid][3]} for nid in ID_ORDER],
    'wild': WILD_META,
    'capitals': caps19,
    'regions': [{'id': f'terres-{nid}', 'nation': nid, 'provinces': ids191[ID_ORDER.index(nid) * 4:ID_ORDER.index(nid) * 4 + 4]} for nid in ID_ORDER]
               + [{'id': 'terres-sauvages', 'nation': None, 'provinces': ids191[20:]}],
    'provinces': [{k: v for k, v in p.items() if k not in ('area', 'width', 'length')} for p in prov191],
}
with open('tools/carte/arken-v191-continent-carte.json', 'w', encoding='utf-8') as f:
    json.dump(data19, f, ensure_ascii=False, separators=(',', ':'))
with open('src/map/arken-v191-continent-data.js', 'w', encoding='utf-8') as f:
    f.write('// FICHIER GÉNÉRÉ par tools/carte/continent-v18.py --v191 (tools/carte/sauvages-v191.py : V19.1, l’anneau des Terres sauvages).\n')
    f.write('// Ne pas modifier à la main : modifier le script puis le relancer (python3 tools/carte/continent-v18.py --v191).\n')
    f.write('// Coordonnées dans le repère de assets/carte-arken-v191-sauvage.jpg (1826 × 1900, même cadre que la carte des îles).\n')
    f.write('export const ARKEN_V191_CONTINENT_DATA = ' + json.dumps(data19, ensure_ascii=False, separators=(',', ':')) + ';\n')

# --- Image : même rendu que la V19 (continent de la V18.1, landes sombres brun-gris pour les bandes sauvages) -----------
rng19 = np.random.default_rng(20261214)


def fbm19(octaves=7, base=6, persistence=.55):
    out = np.zeros((H, W))
    amp = 1.0
    for o in range(octaves):
        nn = base * 2 ** o
        g = rng19.standard_normal((max(2, int(nn * H / W)) + 3, nn + 3))
        ys_ = np.linspace(1, g.shape[0] - 2, H)
        xs_ = np.linspace(1, g.shape[1] - 2, W)
        gy_, gx_ = np.meshgrid(ys_, xs_, indexing='ij')
        out += amp * map_coordinates(g, [gy_, gx_], order=1, mode='reflect')
        amp *= persistence
    return (out - out.mean()) / out.std()


def mix19(a, color, k):
    return a * (1 - k[..., None]) + np.array(color, float)[None, None, :] * k[..., None]


nmask = {nid: np.isin(labels26, range(ID_ORDER.index(nid) * 4, ID_ORDER.index(nid) * 4 + 4)).astype(float) for nid in ID_ORDER}
wmask = (labels26 >= 20).astype(float)
inland19 = 1 - np.exp(-distance_transform_edt(land19) / 60)
ridge19 = gaussian_filter(np.clip((1 - np.abs(fbm19(6, 5)) / 1.4 - .5) / .5, 0, 1) ** 1.7, 2.5)
hills19 = fbm19(6, 14) * .5 + .5
fine19 = fbm19(3, 120)
alt19 = np.where(land19, np.clip(inland19 * (.17 + .22 * hills19 + .45 * ridge19 * inland19) + fine19 * .015, 0, 1), 0)
SEA_EDGE19 = np.array([17, 68, 100], float)
SEA_MID19 = np.array([36, 104, 136], float)
fx19 = np.minimum(xx, W - 1 - xx) / (W / 2)
fy19 = np.minimum(yy, H - 1 - yy) / (H / 2)
mid19 = np.clip(np.minimum(fx19 * 2.2, fy19 * 2.2), 0, 1) ** 1.2
img19 = SEA_EDGE19[None, None, :] * (1 - mid19[..., None]) + SEA_MID19[None, None, :] * mid19[..., None]
img19 += fbm19(4, 4)[..., None] * 2.5
dsea = distance_transform_edt(~land19)
img19 = mix19(img19, (55, 140, 160), .55 * np.exp(-dsea / 26))
img19 = mix19(img19, (190, 220, 212), .45 * np.exp(-dsea / 4))
ramp19 = [(0.00, (205, 188, 136)), (0.04, (170, 168, 108)), (0.10, (122, 150, 76)), (0.26, (98, 136, 64)),
          (0.40, (116, 126, 74)), (0.52, (146, 130, 92)), (0.66, (128, 118, 106)), (0.80, (170, 168, 164)), (0.90, (232, 236, 238)), (1.00, (248, 250, 252))]
st19 = np.array([s for s, _ in ramp19])
co19 = np.array([c for _, c in ramp19], float)
t19 = np.clip(alt19 + fine19 * .02, 0, 1)
col19 = np.stack([np.interp(t19, st19, co19[:, k]) for k in range(3)], -1)
low19 = np.clip(1 - np.abs(alt19 - .25) * 3.0, 0, 1)
bl = {nid: gaussian_filter(m, 18) for nid, m in nmask.items()}
bw = gaussian_filter(wmask, 3)
moist19 = fbm19(5, 6)
patch19 = np.clip(fbm19(5, 30) * .5 + .5, 0, 1)
fo = bl['valmorne'] * low19
col19 = mix19(col19, (52, 98, 44), .7 * fo * np.clip(.55 + .6 * patch19, 0, 1))
col19 = mix19(col19, (36, 72, 34), .35 * fo * np.clip(fbm19(3, 90) + .3, 0, 1))
sn = bl['oroel']
col19 = mix19(col19, (226, 233, 238), .7 * sn)
col19 = mix19(col19, (170, 184, 198), .45 * sn * np.clip(ridge19 * 1.8 + patch19 * .4 - .2, 0, 1))
vo = bl['noireflamme']
col19 = mix19(col19, (118, 114, 110), .8 * vo * np.clip(.55 + patch19, 0, 1))
col19 = mix19(col19, (122, 76, 58), .25 * vo * np.clip(moist19, 0, 1))
pl19 = bl['aurel'] * low19
col19 = mix19(col19, (136, 164, 78), .55 * pl19)
col19 = mix19(col19, (196, 182, 108), .35 * pl19 * np.clip(patch19 - .3, 0, 1) * 1.6)
dr19 = bl['roc-epine']
col19 = mix19(col19, (204, 160, 96), .7 * dr19)
col19 = mix19(col19, (166, 112, 62), .35 * dr19 * np.clip(ridge19 * 1.6, 0, 1))
# Terres sauvages : landes sombres brun-gris, bois noirs et rocs (sans neige), plus sombres que tout le continent.
col19 = mix19(col19, (88, 74, 60), .9 * bw)
col19 = mix19(col19, (58, 52, 44), .45 * bw * np.clip(patch19 * 1.3 - .2, 0, 1))
col19 = mix19(col19, (112, 100, 86), .3 * bw * np.clip(ridge19 * 1.8, 0, 1))
col19 = mix19(col19, (70, 80, 58), .25 * bw * np.clip(-moist19, 0, 1))
col19 = mix19(col19, (242, 245, 248), .55 * np.clip((alt19 - .72) * 4, 0, 1) * (1 - bw))
rel19 = gaussian_filter(alt19, 1.6) * 300
gy19, gx19 = np.gradient(rel19)
col19 *= np.clip(1 + (-gx19 - gy19) * .22, .78, 1.18)[..., None]
col19 += rng19.normal(0, 2.5, col19.shape)
coastk = gaussian_filter(land19.astype(float), .8)
img19 = img19 * (1 - coastk[..., None]) + col19 * coastk[..., None]
base19 = Image.fromarray(np.clip(img19, 0, 255).astype(np.uint8)).convert('RGBA')
over19 = Image.new('RGBA', (W, H), (0, 0, 0, 0))
od19 = ImageDraw.Draw(over19)
for p in prov191:
    pts = [tuple(pt) for pt in p['polygon']] + [tuple(p['polygon'][0])]
    od19.line(pts, fill=(246, 242, 228, 120), width=2, joint='curve')
base19 = Image.alpha_composite(base19, over19)
# Frontière barbare bien visible : un trait sombre épais le long de la côte commune continent / bande sauvage.
front = (cv2.dilate(wild.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land_c)
fr = Image.fromarray((gaussian_filter(cv2.dilate(front.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(float), 1.2) * 255).astype(np.uint8))
dark = Image.new('RGBA', (W, H), (40, 26, 18, 0))
dark.putalpha(fr.point(lambda v: int(v * .85)))
base19 = Image.alpha_composite(base19, dark).convert('RGB')
arr19 = np.asarray(base19, float)
seapx = ~binary_closing(land19, iterations=1)
arr19[seapx] = img19[seapx]
fade19 = np.clip(np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy)) / 50, 0, 1)[..., None]
arr19 = SEA_EDGE19[None, None, :] * (1 - fade19) + arr19 * fade19
Image.fromarray(np.clip(arr19, 0, 255).astype(np.uint8)).save('assets/carte-arken-v191-sauvage.jpg', quality=84, optimize=True, progressive=True)
print('assets/carte-arken-v191-sauvage.jpg', W, 'x', H, '·', len(prov191), 'provinces', file=sys.stderr)
