# V22 — La super-carte (docs/V22-super-carte-cahier-des-charges.md, décisions de Jack du 21/12/2026).
#
# Une 3e carte, à côté des îles et du super-continent (qui ne changent pas). Le continent d'Arken fait le tour de la
# MER INTÉRIEURE ; l'île mystérieuse des Gardiens est au centre ; entre les deux, une couronne de 10 îles : une île par nation
# (face à son port) et 5 îles barbares (face aux frontières, à égale distance de deux nations). Dehors, sur la côte du large,
# la ceinture barbare : 5 bandes longues et étroites, chacune à cheval sur une frontière (chaque nation touche 2 bandes).
# « Tout continent visible est exploitable » : aucune terre décorative (la bande du défilement est de l'océan seul).
#
# Équité (précision de Jack du 21/12, 22 h 01) : les 5 parts sont la MÊME construction tournée d'un cinquième de tour —
# mêmes graines de provinces, même île (forme identique tournée), même place des îles barbares et des bandes. Seuls les
# tracés de côte et de frontière ont du bruit (pour l'œil). Voisinages, ports, routes : identiques par nation (vérifié ici).
#
# Identifiants (jamais en collision avec p01…p21, c01…c20, b01…b12) :
#   s01…s35 : 7 provinces par nation, dans l'ordre valmorne, roc-epine, noireflamme, oroel, aurel — capitale en premier,
#             puis le port, les 4 autres provinces du continent et l'île de la nation en dernier ;
#   s36…s38 : l'île mystérieuse (3 provinces des Gardiens) ; s39…s43 : les bandes barbares ; s44…s48 : les îles barbares.
#
# Sorties (déterministes) :
#   assets/carte-arken-v22-supercarte.jpg   (rendu à 1,5 × le cadre 1826 × 1900 : net quand la carte est agrandie)
#   assets/supercarte-ocean.jpg              (bande du défilement : océan seul)
#   tools/carte/arken-v22-supercarte-carte.json, src/map/arken-v22-supercarte-data.js (généré : ne pas modifier à la main)
#   python3 tools/carte/supercarte-v22.py      (~1 min)   ·   --controle : image de contrôle tools/carte/controle-v22.png
import json
import math
import sys
import numpy as np
import cv2
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates, label, binary_fill_holes

W, H = 1826, 1900
CX, CY = 913, 950
RS = 1.1                    # résolution du rendu de l'image / repère de la carte (V22.0.1 : 1,1 → 2008 px de large ; V22.0 : 1,5)
rng = np.random.default_rng(20261221)

NATION_META = {
    'valmorne': ('Royaume de Valmorne', 'Valmorne', '#65a85a', 'stag', 'forest',
                 ['Valmorne', 'Sylvebourg', 'Boisclair', 'Chênemont', 'Haute-Futaie', 'Verte-Lisière', 'Île des Cerfs']),
    'roc-epine': ('Confédération de Roc-Épine', 'Roc-Épine', '#d99a2b', 'lion', 'dry',
                  ['Faucongris', 'Port-Ocre', 'Dunesèche', 'Ocrepierre', 'Pierre-Haute', 'Sablerouge', 'Île du Lion']),
    'noireflamme': ('Empire de Noireflamme', 'Noireflamme', '#c74737', 'serpent', 'volcanic',
                    ['Cendrelac', 'Port-Braise', 'Brasière', 'Fumerolles', 'Basalte', 'Soufrière', 'Île des Cendres']),
    'oroel': ("Ligue d'Oroël", 'Oroël', '#5595d9', 'wolf', 'snow',
              ['Tréfond', 'Port-Givre', 'Givrelande', 'Blanchecombe', 'Col-des-Loups', 'Frimas', 'Île des Loups']),
    'aurel': ('Alliance de Solmara', 'Solmara', '#2aa99b', 'sun', 'plains',
              ['Clairazur', 'Port-Soleil', 'Blés-d’Or', 'Soleterre', 'Mirevent', 'Doréval', 'Île du Soleil']),
}
ID_ORDER = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel']
# Place sur la couronne (sens des aiguilles d'une montre depuis le nord ; mêmes voisines que la couronne des îles :
# Valmorne–Oroël–Noireflamme–Solmara–Roc-Épine).
RING = ['oroel', 'noireflamme', 'aurel', 'roc-epine', 'valmorne']
THETA0 = -90.0
ANG = {nid: THETA0 + 72 * RING.index(nid) for nid in RING}
WILD_META = {'id': 'barbares', 'name': 'Terres sauvages', 'people': 'les Barbares', 'color': '#6b5643', 'crest': 'axe'}
GUARD_META = {'id': 'gardiens', 'name': 'Île mystérieuse', 'people': 'les Gardiens de l’île', 'color': '#8f7cc8', 'crest': 'eye'}
BAND_NAMES = ['Hurlevent', 'Crocsauvage', 'Haute-Lande', 'Ronceloup', 'Brumefange']   # dans l'ordre de RING (frontière n / n+1)
ISLE_NAMES = ['Île des Corbeaux', 'Île Sanglante', 'Île aux Crânes', 'Île des Loups-Gris', 'Île Brûlée']
GUARD_NAMES = {'a': 'Phare des Brumes', 'b': 'Grève-aux-Runes', 'c': 'Sanctuaire'}

# Géométrie (unités du cadre)
R_IN, R_OUT = 445, 712       # côte de la mer intérieure, côte du large
R_ISLE, ISLE_R = 300, 66     # couronne des îles : rayon, taille d'une île
R_MYST = 150                 # île mystérieuse
BAND_T, BAND_HALF = 50, 19   # épaisseur d'une bande barbare, demi-ouverture (degrés) autour de la frontière

yy, xx = np.mgrid[0:H, 0:W].astype(float)
dx, dy = xx - CX, yy - CY
rr = np.hypot(dx, dy)
th = np.degrees(np.arctan2(dy, dx))


def fbm2(shape, octaves, base, seed, persistence=.55):
    r = np.random.default_rng(seed)
    out = np.zeros(shape)
    amp = 1.0
    for o in range(octaves):
        nn = base * 2 ** o
        g = r.standard_normal((max(2, int(nn * shape[0] / shape[1])) + 3, nn + 3))
        ys = np.linspace(1, g.shape[0] - 2, shape[0])
        xs = np.linspace(1, g.shape[1] - 2, shape[1])
        a, b = np.meshgrid(ys, xs, indexing='ij')
        out += amp * map_coordinates(g, [a, b], order=1, mode='reflect')
        amp *= persistence
    return (out - out.mean()) / out.std()


def periodic(theta_deg, seed, harmonics=(2, 3, 4, 6, 9, 13), amp=1.0):
    """Bruit périodique de l'angle (côtes) ; les harmoniques ne sont pas multiples de 5 : aucune symétrie visible."""
    r = np.random.default_rng(seed)
    t = np.radians(theta_deg)
    out = np.zeros_like(t)
    for k in harmonics:
        out += r.normal() / k ** .9 * np.cos(k * t + r.uniform(0, 2 * np.pi))
    return amp * out


def wrap_deg(a):
    return (a + 180) % 360 - 180


# --- 1. Terres : l'anneau du continent, les îles ------------------------------------------------------------------------
warp = fbm2((H, W), 4, 3, 7, .5) * 28
r_out = R_OUT * (1 + .075 * periodic(th, 11)) + warp
r_in = R_IN * (1 + .10 * periodic(th, 12)) + warp * .8
main = (rr < r_out) & (rr > r_in)
main = gaussian_filter(main.astype(float), 2) > .5
lab, _ = label(main)
main = lab == np.argmax(np.bincount(lab.ravel())[1:]) + 1

# Une même île tournée pour chaque nation ; une même île barbare tournée pour chaque frontière (équité).
def island_shape(seed, radius, amp=.16):
    S = 2 * radius + 40
    ly, lx = np.mgrid[0:S, 0:S].astype(float) - S / 2
    a = np.degrees(np.arctan2(ly, lx))
    rad = radius * (1 + amp * periodic(a, seed, (2, 3, 5, 7)))
    m = np.hypot(lx, ly) < rad
    return gaussian_filter(m.astype(float), 1.5) > .5


def stamp(shape_mask, cx, cy, rot_deg):
    S = shape_mask.shape[0]
    M = cv2.getRotationMatrix2D((S / 2, S / 2), -rot_deg, 1.0)
    rot = cv2.warpAffine(shape_mask.astype(np.uint8), M, (S, S), flags=cv2.INTER_NEAREST).astype(bool)
    out = np.zeros((H, W), bool)
    x0, y0 = int(round(cx - S / 2)), int(round(cy - S / 2))
    out[y0:y0 + S, x0:x0 + S] = rot
    return out


polar = lambda r, a: (CX + r * math.cos(math.radians(a)), CY + r * math.sin(math.radians(a)))
NAT_ISLE = island_shape(31, ISLE_R)
BAR_ISLE = island_shape(32, ISLE_R * .97)
isles = {}
for nid in RING:
    x, y = polar(R_ISLE, ANG[nid])
    isles[nid] = stamp(NAT_ISLE, x, y, ANG[nid])
for k, nid in enumerate(RING):
    x, y = polar(R_ISLE, ANG[nid] + 36)
    isles[f'bar{k}'] = stamp(BAR_ISLE, x, y, ANG[nid] + 36)
myst = (rr < R_MYST * (1 + .07 * periodic(th, 41, (2, 3, 5))) + fbm2((H, W), 3, 9, 42) * 6)
myst = gaussian_filter(myst.astype(float), 2) > .5

# --- 2. Le continent : 6 provinces par nation (Voronoï bruité autour de graines tournées) ---------------------------------
# Disposition d'une part (angle relatif à la nation, rayon) : capitale au milieu côté large, le port au milieu côté mer
# intérieure, deux colonnes de deux provinces de chaque côté (côté mer / côté large). Rangs : 0 capitale, 1 port,
# 2 mer-gauche, 3 large-gauche, 4 mer-droite, 5 large-droite (gauche = sens inverse des aiguilles d'une montre).
SEEDS = [(0, 625), (0, 505), (-25, 520), (-24, 648), (25, 520), (24, 648)]
seed_xy = [(nid, polar(r, ANG[nid] + a)) for nid in RING for a, r in SEEDS]
# Bruit des frontières : un champ par rang, TOURNÉ avec la nation (même tracé relatif pour les 5 parts).
noises = [fbm2((H, W), 4, 4, 51 + r).astype(np.float32) * 42 for r in range(6)]
mys, mxs = np.nonzero(main)
nz = np.zeros((30, len(mys)), np.float32)
for j, (nid, _) in enumerate(seed_xy):
    rot = ANG[nid] - ANG[RING[0]]
    M = cv2.getRotationMatrix2D((CX, CY), -rot, 1.0)
    # champ vu depuis la part de la nation : on tourne le champ de la 1re part vers elle
    nz[j] = cv2.warpAffine(noises[j % 6], M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)[mys, mxs]
dm = np.stack([np.hypot(mxs - x, mys - y) for _, (x, y) in seed_xy]).astype(np.float32) + nz
wrank = np.zeros(6, np.float32)
for it in range(60):
    lab_m = np.argmin(dm - np.tile(wrank, 5)[:, None], axis=0)
    areas = np.bincount(lab_m, minlength=30).reshape(5, 6).mean(0)
    wrank += 25 * (areas.mean() - areas) / areas.mean()
lab30 = np.full((H, W), -1)
lab30[mys, mxs] = lab_m
def connected_fix(labels, mask, k):
    """Chaque région d'un seul tenant : un morceau détaché rejoint la région voisine la plus présente autour de lui."""
    for _ in range(3):
        for i in range(k):
            lab_i, n_i = label(labels == i)
            if n_i <= 1:
                continue
            keep = np.argmax(np.bincount(lab_i.ravel())[1:]) + 1
            for p in range(1, n_i + 1):
                if p == keep:
                    continue
                piece = lab_i == p
                ring = cv2.dilate(piece.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~piece & mask
                vals = labels[ring]
                vals = vals[(vals != i) & (vals >= 0)]
                if len(vals):
                    labels[piece] = np.bincount(vals).argmax()
    return labels


for _ in range(2):   # lissage des frontières (vote), la côte reste
    votes = np.stack([cv2.blur((lab30 == i).astype(np.float32), (9, 9)) for i in range(30)])
    lab30 = np.where(main, votes.argmax(0), -1)
lab30 = connected_fix(lab30, main, 30)

# --- 3. Bandes barbares : sur la côte du large, à cheval sur chaque frontière --------------------------------------------
sea_out = ~main & (rr > R_OUT * .8)
dist_main = distance_transform_edt(~main)
wob = fbm2((H, W), 4, 6, 61) * .16
bands = []
for k, nid in enumerate(RING):
    a0 = ANG[nid] + 36   # frontière entre RING[k] et RING[k+1]
    off = np.abs(wrap_deg(th - a0))
    taper = np.sqrt(np.clip((BAND_HALF - off) / 6, 0, 1))
    reach = BAND_T * taper * (1 + wob)
    m = sea_out & (dist_main < reach) & (off < BAND_HALF)
    m = gaussian_filter(m.astype(float), 2.2) > .5
    m &= ~main
    lab_b, n_b = label(m)
    touch = cv2.dilate(main.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    keep = max((q for q in range(1, n_b + 1) if (touch & (lab_b == q)).any()), key=lambda q: (lab_b == q).sum())
    m = binary_fill_holes(lab_b == keep) & ~main & (rr > R_OUT * .8)
    bands.append(m)

# --- 4. Étiquettes complètes (48 provinces) -----------------------------------------------------------------------------
ids = [f's{i:02d}' for i in range(1, 49)]
labels = np.full((H, W), -1)
# continent : RING-ordre/rang → identifiant s(7·ID_ORDER + rang)
for j, (nid, _) in enumerate(seed_xy):
    rank = j % 6
    labels[lab30 == j] = ID_ORDER.index(nid) * 7 + rank
for nid in RING:
    labels[isles[nid]] = ID_ORDER.index(nid) * 7 + 6
# île mystérieuse : a (sert Oroël et Noireflamme), b (Solmara et Roc-Épine), c (Valmorne, seule) — voir le cahier.
GA = {'a': ANG['oroel'] + 36, 'b': ANG['aurel'] + 36, 'c': ANG['valmorne']}
cut = {'a': (GA['c'] + 360 + GA['a']) / 2 % 360 - 360, }
def g_of(theta):
    # trois tiers égaux (120°) : a de −102° à 18°, b de 18° à 138°, c de 138° à 258° (bissectrices entre les îles servies)
    t = (theta + 102) % 360
    return np.where(t < 120, 0, np.where(t < 240, 1, 2))


gn = fbm2((H, W), 3, 7, 71) * 9
g_lab = g_of(th + gn)
for gi in range(3):
    labels[myst & (g_lab == gi)] = 35 + gi
for k in range(5):
    labels[bands[k]] = 38 + k
    labels[isles[f'bar{k}']] = 43 + k
land = labels >= 0
for i in range(48):
    lab_i, n_i = label(labels == i)
    assert n_i >= 1, ids[i]
labels = connected_fix(labels, land, 48)

# --- 5. Voisinages, polygones, repères, ports ---------------------------------------------------------------------------
N = 48
contact = np.zeros((N, N), int)
for a, b in ((labels[:, :-1], labels[:, 1:]), (labels[:-1, :], labels[1:, :])):
    mm = (a >= 0) & (b >= 0) & (a != b)
    np.add.at(contact, (a[mm], b[mm]), 1)
contact = contact + contact.T
MIN_CONTACT = 26
nb = {ids[i]: sorted(ids[j] for j in range(N) if contact[i, j] >= MIN_CONTACT) for i in range(N)}
owner_of = {}
for i in range(N):
    owner_of[ids[i]] = ID_ORDER[i // 7] if i < 35 else None
sea = ~land
coast = cv2.dilate(sea.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land


def landmass(i):
    if i < 35 and i % 7 == 6:
        return f'ile-{ID_ORDER[i // 7]}'
    if 35 <= i < 38:
        return 'ile-mysterieuse'
    if i >= 43:
        return f'ile-barbare-{i - 42}'
    return 'continent-arken'


def anchor_towards(m, target, gap=16):
    """Ancre de port : dans la mer, juste au large de la côte de la province, du côté de `target`."""
    pts = np.argwhere(m & coast)
    d = np.hypot(pts[:, 1] - target[0], pts[:, 0] - target[1])
    py, px = pts[np.argmin(d)]
    v = np.array([target[0] - px, target[1] - py], float)
    v /= np.linalg.norm(v) or 1
    for g in range(gap, gap + 40):
        x, y = int(round(px + v[0] * g)), int(round(py + v[1] * g))
        if sea[y, x] and distance_transform_edt is not None:
            return [x, y]
    return [int(px), int(py)]


provinces = []
for i in range(N):
    m = labels == i
    cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    poly = cv2.approxPolyDP(c, 1.4, True)[:, 0, :].tolist()
    dt = distance_transform_edt(m)
    if 38 <= i < 43:   # bande : point le plus large près du milieu
        pts = np.argwhere(m)
        mid = pts[np.argmin(((pts - pts.mean(0)) ** 2).sum(1))]
        score = np.where(m, dt - .02 * np.hypot(yy - mid[0], xx - mid[1]), -1e9)
        cyx = np.unravel_index(np.argmax(score), dt.shape)
    else:
        cyx = np.unravel_index(np.argmax(dt), dt.shape)
    if i < 35:
        nid = ID_ORDER[i // 7]
        meta = {'name': NATION_META[nid][5][i % 7], 'nation': nid, 'biome': NATION_META[nid][4]}
        if i % 7 == 6:
            meta['isle'] = True
    elif i < 38:
        key = 'abc'[i - 35]
        meta = {'name': GUARD_NAMES[key], 'nation': None, 'biome': 'mystery', 'guardian': True}
        if key == 'c':
            meta['sanctuary'] = True
    elif i < 43:
        meta = {'name': BAND_NAMES[i - 38], 'nation': None, 'biome': 'wild', 'wild': True}
    else:
        meta = {'name': ISLE_NAMES[i - 43], 'nation': None, 'biome': 'wild', 'wild': True, 'isle': True}
    provinces.append({'id': ids[i], **meta, 'landmass': landmass(i), 'center': [int(cyx[1]), int(cyx[0])],
                      'landNeighbors': nb[ids[i]], 'polygon': poly, 'coastPixels': int((coast & m).sum()), 'area': int(m.sum()),
                      'inscribed': float(2 * dt.max())})
P = {p['id']: p for p in provinces}
sid = lambda nid, rank: ids[ID_ORDER.index(nid) * 7 + rank]

# Routes maritimes (toutes de 2 étapes = 40 jours : longueurs 100 à 260, sous 2 × 150) :
#  port de la nation ↔ son île ; son île ↔ les 2 îles barbares voisines ; son île ↔ sa province de l'île mystérieuse.
G_OF = {'oroel': 'a', 'noireflamme': 'a', 'aurel': 'b', 'roc-epine': 'b', 'valmorne': 'c'}
gid = {'a': 's36', 'b': 's37', 'c': 's38'}
routes = []
for k, nid in enumerate(RING):
    port, isle = sid(nid, 1), sid(nid, 6)
    routes.append((port, isle))
    routes.append((isle, ids[43 + k]))                     # île barbare à sa droite (frontière k / k+1)
    routes.append((isle, ids[43 + (k - 1) % 5]))           # île barbare à sa gauche
    routes.append((isle, gid[G_OF[nid]]))
centroid = lambda pid: np.argwhere(labels == ids.index(pid)).mean(0)[::-1]
anchors = {}
# Ancre unique par province portuaire : port du continent → vers son île ; île de nation → vers le centre (elle sert ses 4
# routes) ; île barbare → vers le centre ; île mystérieuse → vers le milieu des îles qu'elle sert.
for nid in RING:
    anchors[sid(nid, 1)] = anchor_towards(labels == ids.index(sid(nid, 1)), centroid(sid(nid, 6)))
    anchors[sid(nid, 6)] = anchor_towards(labels == ids.index(sid(nid, 6)), (CX, CY), 10)
for k in range(5):
    anchors[ids[43 + k]] = anchor_towards(labels == 43 + k, (CX, CY), 10)
for key, pid in gid.items():
    served = [sid(n, 6) for n in RING if G_OF[n] == key]
    tgt = np.mean([centroid(s) for s in served], 0)
    anchors[pid] = anchor_towards(labels == ids.index(pid), tgt, 12)
for pid, a in anchors.items():
    P[pid]['port'] = {'anchor': a}
lanes = []
for a, b in routes:
    L = math.dist(anchors[a], anchors[b])
    lanes.append({'from': a, 'to': b, 'length': round(L)})
    assert L < 300, (a, b, L)

# Repères : point le plus « au cœur » (déjà) ; durées de marche : moyenne de 20 jours entre voisines (même règle que partout).
pairs = [(P[a]['center'], P[b]['center']) for a in P for b in P[a]['landNeighbors'] if a < b]
dists = np.array([math.dist(a, b) for a, b in pairs])
ref = min(range(100, 400), key=lambda r: abs(np.clip(20 * dists / r, 15, 30).mean() - 20))

# --- 6. Contrôles d'équité et de validité ---------------------------------------------------------------------------------
def report(*a):
    print(*a, file=sys.stderr)


for p in provinces:
    for q in p['landNeighbors']:
        assert p['id'] in P[q]['landNeighbors']
nat_nb = {nid: sorted({owner_of[q] for r in range(7) for q in P[sid(nid, r)]['landNeighbors'] if owner_of[q] and owner_of[q] != nid}) for nid in ID_ORDER}
sig = {}
for nid in RING:
    k = RING.index(nid)
    rel = {sid(nid, r): f'r{r}' for r in range(7)}
    left, right = RING[(k - 1) % 5], RING[(k + 1) % 5]
    for r in range(7):
        rel[sid(left, r)] = f'L{r}'
        rel[sid(right, r)] = f'R{r}'
    rel[ids[38 + k]] = 'bandR'; rel[ids[38 + (k - 1) % 5]] = 'bandL'
    shape = []
    for r in range(7):
        shape.append((r, tuple(sorted(rel.get(q, '?' + q) for q in P[sid(nid, r)]['landNeighbors']))))
    sig[nid] = shape
    cap = P[sid(nid, 0)]
    report(f"{nid:12s} voisines {nat_nb[nid]} · aires {[P[sid(nid, r)]['area'] for r in range(7)]} · capitale côte {cap['coastPixels']} "
           f"· capitale voisines {cap['landNeighbors']}")
ref_sig = sig[RING[0]]
for nid in RING:
    if sig[nid] != ref_sig:
        report('ÉQUITÉ : voisinages différents pour', nid, sig[nid], 'au lieu de', ref_sig)
for nid in RING:   # la capitale ne touche que sa nation
    assert all(owner_of[q] == nid for q in P[sid(nid, 0)]['landNeighbors']), nid
for k in range(5):
    band = P[ids[38 + k]]
    report(f"bande {band['id']} {band['name']:12s} voisines {band['landNeighbors']} largeur {band['inscribed']:.0f} aire {band['area']}")
for p in provinces:
    if p['id'] in anchors:
        pass
lens = {}
for l in lanes:
    lens.setdefault(l['from'], []).append((l['to'], l['length']))
for nid in RING:
    report(f"{nid:12s} port→île {[x for x in lens[sid(nid, 1)]]} · île→ {lens[sid(nid, 6)]}")
areas = [p['area'] for p in provinces]
report(f"aires : nations médiane {np.median(areas[:35]):.0f} min {min(areas[:35])} · îles des nations {areas[6]} · "
       f"mystérieuse {areas[35:38]} · bandes {areas[38:43]} · îles barbares {areas[43:48]}")
report(f'référence des marches {ref} · moyenne {np.clip(20 * dists / ref, 15, 30).mean():.1f} j · {len(pairs)} frontières · {len(lanes)} routes')

# --- 7. Données ---------------------------------------------------------------------------------------------------------
capitals = {nid: sid(nid, 0) for nid in ID_ORDER}
ports = {nid: sid(nid, 1) for nid in ID_ORDER}
data = {
    'source': 'assets/carte-arken-v22-supercarte.jpg', 'imageSize': [W, H], 'imagePixels': [int(W * RS), int(H * RS)],
    'landDistanceReference': ref,
    'decor': {'href': 'assets/supercarte-ocean.jpg', 'labels': []},
    'nations': [{'id': nid, 'name': NATION_META[nid][0], 'short': NATION_META[nid][1], 'color': NATION_META[nid][2], 'crest': NATION_META[nid][3]} for nid in ID_ORDER],
    'wild': WILD_META, 'guardians': GUARD_META,
    'capitals': capitals, 'ports': ports, 'ring': RING,
    'seaName': 'Mer intérieure',
    'regions': [{'id': f'terres-{nid}', 'nation': nid, 'provinces': [sid(nid, r) for r in range(7)]} for nid in ID_ORDER]
               + [{'id': 'ile-mysterieuse', 'nation': None, 'provinces': ids[35:38]},
                  {'id': 'terres-sauvages', 'nation': None, 'provinces': ids[38:48]}],
    'provinces': [{k: v for k, v in p.items() if k not in ('area', 'inscribed')} for p in provinces],
    'seaLanes': lanes,
}
with open('tools/carte/arken-v22-supercarte-carte.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
with open('src/map/arken-v22-supercarte-data.js', 'w', encoding='utf-8') as f:
    f.write('// FICHIER GÉNÉRÉ par tools/carte/supercarte-v22.py (V22 : la super-carte, la Mer intérieure).\n')
    f.write('// Ne pas modifier à la main : modifier le script puis le relancer (python3 tools/carte/supercarte-v22.py).\n')
    f.write('// Coordonnées dans le repère 1826 × 1900 (même cadre que les autres cartes) ; image rendue à 1,5 ×.\n')
    f.write('export const ARKEN_V22_SUPERCARTE_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')

if '--controle' in sys.argv:
    pal = np.random.default_rng(3).integers(60, 230, (N, 3))
    img = np.full((H, W, 3), (30, 70, 110), np.uint8)
    img[land] = pal[labels[land]]
    im = Image.fromarray(img)
    dr = ImageDraw.Draw(im)
    for l in lanes:
        dr.line([tuple(anchors[l['from']]), tuple(anchors[l['to']])], fill=(255, 255, 255), width=2)
    for p in provinces:
        x, y = p['center']
        dr.text((x - 12, y - 6), p['id'], fill=(0, 0, 0))
    im.save('tools/carte/controle-v22.png')
    report('tools/carte/controle-v22.png')
    if '--sans-image' in sys.argv:
        sys.exit(0)

# --- 8. Image (rendu à RS × le cadre) : même famille que les autres cartes ------------------------------------------------
HR, WR = int(H * RS), int(W * RS)
labr = cv2.resize((labels + 1).astype(np.uint16), (WR, HR), interpolation=cv2.INTER_NEAREST).astype(int) - 1
landr = labr >= 0
yr, xr = np.mgrid[0:HR, 0:WR].astype(float)


def fbm(octaves=7, base=6, persistence=.55):
    out = np.zeros((HR, WR))
    amp = 1.0
    for o in range(octaves):
        nn = base * 2 ** o
        g = rng.standard_normal((max(2, int(nn * HR / WR)) + 3, nn + 3))
        ys = np.linspace(1, g.shape[0] - 2, HR)
        xs = np.linspace(1, g.shape[1] - 2, WR)
        gy, gx = np.meshgrid(ys, xs, indexing='ij')
        out += amp * map_coordinates(g, [gy, gx], order=1, mode='reflect')
        amp *= persistence
    return (out - out.mean()) / out.std()


def mix(a, color, k):
    return a * (1 - k[..., None]) + np.array(color, float)[None, None, :] * k[..., None]


nmask = {nid: np.isin(labr, range(ID_ORDER.index(nid) * 7, ID_ORDER.index(nid) * 7 + 7)).astype(float) for nid in ID_ORDER}
wmask = ((labr >= 38) & (labr < 48)).astype(float)
gmask = ((labr >= 35) & (labr < 38)).astype(float)
inland = 1 - np.exp(-distance_transform_edt(landr) / (60 * RS))
ridge = gaussian_filter(np.clip((1 - np.abs(fbm(6, 5)) / 1.4 - .5) / .5, 0, 1) ** 1.7, 2.5 * RS)
hills = fbm(6, 14) * .5 + .5
fine = fbm(3, 120)
alt = np.where(landr, np.clip(inland * (.17 + .22 * hills + .45 * ridge * inland) + fine * .015, 0, 1), 0)
SEA_EDGE = np.array([17, 68, 100], float)
SEA_MID = np.array([36, 104, 136], float)
fx = np.minimum(xr, WR - 1 - xr) / (WR / 2)
fy = np.minimum(yr, HR - 1 - yr) / (HR / 2)
midk = np.clip(np.minimum(fx * 2.2, fy * 2.2), 0, 1) ** 1.2
img = SEA_EDGE[None, None, :] * (1 - midk[..., None]) + SEA_MID[None, None, :] * midk[..., None]
img += fbm(4, 4)[..., None] * 2.5
# Mer intérieure : eaux plus claires et turquoise (une mer calme, praticable), l'océan du large reste sombre.
rrr = np.hypot(xr - CX * RS, yr - CY * RS) / RS
inner_sea = gaussian_filter(((rrr < R_IN * .98) & ~landr).astype(float), 18 * RS)
img = mix(img, (44, 128, 150), .55 * inner_sea)
dsea = distance_transform_edt(~landr) / RS
img = mix(img, (55, 140, 160), .55 * np.exp(-dsea / 26))
img = mix(img, (190, 220, 212), .45 * np.exp(-dsea / 4))
ramp = [(0.00, (205, 188, 136)), (0.04, (170, 168, 108)), (0.10, (122, 150, 76)), (0.26, (98, 136, 64)),
        (0.40, (116, 126, 74)), (0.52, (146, 130, 92)), (0.66, (128, 118, 106)), (0.80, (170, 168, 164)), (0.90, (232, 236, 238)), (1.00, (248, 250, 252))]
stops = np.array([s for s, _ in ramp])
cols = np.array([c for _, c in ramp], float)
t = np.clip(alt + fine * .02, 0, 1)
col = np.stack([np.interp(t, stops, cols[:, k]) for k in range(3)], -1)
low = np.clip(1 - np.abs(alt - .25) * 3.0, 0, 1)
bl = {nid: gaussian_filter(m, 18 * RS) for nid, m in nmask.items()}
bw = gaussian_filter(wmask, 3 * RS)
bg = gaussian_filter(gmask, 3 * RS)
moist = fbm(5, 6)
patch = np.clip(fbm(5, 30) * .5 + .5, 0, 1)
fo = bl['valmorne'] * low
col = mix(col, (52, 98, 44), .7 * fo * np.clip(.55 + .6 * patch, 0, 1))
col = mix(col, (36, 72, 34), .35 * fo * np.clip(fbm(3, 90) + .3, 0, 1))
sn = bl['oroel']
col = mix(col, (226, 233, 238), .7 * sn)
col = mix(col, (170, 184, 198), .45 * sn * np.clip(ridge * 1.8 + patch * .4 - .2, 0, 1))
vo = bl['noireflamme']
col = mix(col, (118, 114, 110), .8 * vo * np.clip(.55 + patch, 0, 1))
col = mix(col, (122, 76, 58), .25 * vo * np.clip(moist, 0, 1))
plm = bl['aurel'] * low
col = mix(col, (136, 164, 78), .55 * plm)
col = mix(col, (196, 182, 108), .35 * plm * np.clip(patch - .3, 0, 1) * 1.6)
dr_ = bl['roc-epine']
col = mix(col, (204, 160, 96), .7 * dr_)
col = mix(col, (166, 112, 62), .35 * dr_ * np.clip(ridge * 1.6, 0, 1))
# Terres sauvages : landes sombres brun-gris (comme la V19.1).
col = mix(col, (88, 74, 60), .9 * bw)
col = mix(col, (58, 52, 44), .45 * bw * np.clip(patch * 1.3 - .2, 0, 1))
col = mix(col, (112, 100, 86), .3 * bw * np.clip(ridge * 1.8, 0, 1))
# Île mystérieuse : pierre pâle et mousses violacées, brume (les Gardiens).
col = mix(col, (150, 140, 170), .8 * bg)
col = mix(col, (112, 96, 150), .4 * bg * np.clip(patch * 1.4 - .3, 0, 1))
col = mix(col, (214, 208, 228), .35 * bg * np.clip(ridge * 2, 0, 1))
col = mix(col, (242, 245, 248), .55 * np.clip((alt - .72) * 4, 0, 1) * (1 - bw) * (1 - bg))
relief = gaussian_filter(alt, 1.6 * RS) * 300 / RS
gy, gx = np.gradient(relief)
col *= np.clip(1 + (-gx - gy) * .22, .78, 1.18)[..., None]
col += rng.normal(0, 2.5, col.shape)
coastk = gaussian_filter(landr.astype(float), .8 * RS)
img = img * (1 - coastk[..., None]) + col * coastk[..., None]
base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
over = Image.new('RGBA', (WR, HR), (0, 0, 0, 0))
od = ImageDraw.Draw(over)
for p in provinces:
    pts = [(x * RS, y * RS) for x, y in p['polygon']] + [(p['polygon'][0][0] * RS, p['polygon'][0][1] * RS)]
    od.line(pts, fill=(246, 242, 228, 120), width=3, joint='curve')
base = Image.alpha_composite(base, over)
# Frontières barbares bien visibles (trait sombre le long de la côte commune), comme la V19.1.
wild_r = (labr >= 38) & (labr < 43)
front = cv2.dilate(wild_r.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & (labr >= 0) & (labr < 35)
fr = Image.fromarray((gaussian_filter(cv2.dilate(front.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(float), 1.5) * 255).astype(np.uint8))
dark = Image.new('RGBA', (WR, HR), (40, 26, 18, 0))
dark.putalpha(fr.point(lambda v: int(v * .85)))
base = Image.alpha_composite(base, dark).convert('RGB')
arr = np.asarray(base, float)
fade = np.clip(np.minimum(np.minimum(xr, WR - 1 - xr), np.minimum(yr, HR - 1 - yr)) / (50 * RS), 0, 1)[..., None]
arr = SEA_EDGE[None, None, :] * (1 - fade) + arr * fade
Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save('assets/carte-arken-v22-supercarte.jpg', quality=82, optimize=True, progressive=True)
# Bande du défilement : océan seul (aucune terre décorative : « tout continent visible est exploitable »).
OW, OH = 300, 950
oy, ox = np.mgrid[0:OH, 0:OW].astype(float)
ocean = np.zeros((OH, OW, 3)) + SEA_EDGE[None, None, :]
r2 = np.random.default_rng(5)
g = r2.standard_normal((12, 6))
nz = map_coordinates(g, [np.linspace(1, 10, OH)[:, None].repeat(OW, 1), np.linspace(1, 4, OW)[None, :].repeat(OH, 0)], order=1)
ocean += nz[..., None] * 2.5
Image.fromarray(np.clip(ocean, 0, 255).astype(np.uint8)).save('assets/supercarte-ocean.jpg', quality=80, optimize=True)
report('assets/carte-arken-v22-supercarte.jpg', WR, 'x', HR, '·', N, 'provinces')
