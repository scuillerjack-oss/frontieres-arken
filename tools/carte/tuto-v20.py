# V20 — Mini-carte du tutoriel (docs/V20-tutoriel-carte-cahier-des-charges.md, demande de Jack du 15/12/2026 :
# « une mini-carte qui réunit les deux cartes »).
#
# Une carte DÉDIÉE (`arken-tuto`), même cadre que les vraies cartes (1826 × 1900) et même rendu (relief, teintes des biomes,
# landes sombres des Terres sauvages, frontières claires) que tools/carte/continent-v18.py et sauvages-v191.py :
#   - un continent à l'ouest : Valmorne (joueur, forêts, 4 provinces t01…t04, port à l'est : t03), Oroël au sud (neiges,
#     2 provinces t05, t06) et une bande sauvage longue et étroite le long de la côte ouest (2 provinces barbares t10, t11) ;
#   - un bras de mer, puis une île à l'est : Roc-Épine (terres ocres, 3 provinces t07…t09, port à l'ouest : t07).
# Identifiants t01…t11 : jamais mélangés aux sauvegardes réelles (p01…p21, c01…c20, b01…b06).
#
# Sorties (déterministes, graines fixes) :
#   assets/carte-arken-tuto.jpg          (1826 × 1900)
#   tools/carte/arken-tuto-carte.json
#   src/map/arken-tuto-data.js           (module généré, ne pas modifier à la main)
#   python3 tools/carte/tuto-v20.py      (~20 s)
import json
import math
import sys
import numpy as np
import cv2
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates, label, binary_fill_holes, binary_closing
from skimage.graph import MCP_Geometric

W, H = 1826, 1900
rng = np.random.default_rng(20261215)
yy, xx = np.mgrid[0:H, 0:W].astype(float)


def fbm(octaves=7, base=6, persistence=.55, seed=None):
    r = rng if seed is None else np.random.default_rng(seed)
    out = np.zeros((H, W))
    amp = 1.0
    for o in range(octaves):
        nn = base * 2 ** o
        g = r.standard_normal((max(2, int(nn * H / W)) + 3, nn + 3))
        ys = np.linspace(1, g.shape[0] - 2, H)
        xs = np.linspace(1, g.shape[1] - 2, W)
        gy, gx = np.meshgrid(ys, xs, indexing='ij')
        out += amp * map_coordinates(g, [gy, gx], order=1, mode='reflect')
        amp *= persistence
    return (out - out.mean()) / out.std()


def mix(a, color, k):
    return a * (1 - k[..., None]) + np.array(color, float)[None, None, :] * k[..., None]


# --- 1. Terres : un continent (ouest) et une île (est), côtes découpées au bruit --------------------------------------
def blob(cx, cy, rx, ry, seed, rough=.16):
    n = fbm(5, 4, seed=seed)
    d = np.hypot((xx - cx) / rx, (yy - cy) / ry)
    return d < 1 + rough * n


continent = blob(680, 960, 500, 740, 11)
island = blob(1500, 900, 250, 420, 12, .14)
land = continent | island
lab, n = label(land)
keep = [k for k in range(1, n + 1) if (lab == k).sum() > 40000]
land = binary_fill_holes(np.isin(lab, keep))
continent = land & (xx < 1180)
island = land & (xx >= 1180)
assert not (cv2.dilate(continent.astype(np.uint8), np.ones((61, 61), np.uint8)).astype(bool) & island).any(), 'le bras de mer doit rester large'

# --- 2. Provinces ------------------------------------------------------------------------------------------------------
# Bande sauvage : la frange ouest du continent, longue et étroite (≈ 150 px), frontière sinueuse avec Valmorne.
west = np.full(H, W, float)
for y in range(H):
    xs_ = np.nonzero(continent[y])[0]
    if len(xs_):
        west[y] = xs_.min()
edge = gaussian_filter(np.where(west < W, west, np.nan_to_num(west, nan=W)), 8)
wiggle = fbm(4, 6, seed=21) * 22
band = continent & (xx < edge[:, None] + 165 + wiggle) & (yy < 1480)
rest = continent & ~band

# Graines (centre voulu de chaque province) ; découpage par distance « à terre » avec un bruit : frontières sinueuses.
SEEDS = {
    't01': (640, 760), 't02': (420, 560), 't03': (930, 760), 't04': (650, 1130),
    't05': (500, 1450), 't06': (840, 1460),
    't07': (1400, 800), 't08': (1600, 640), 't09': (1540, 1080),
}
noise = fbm(5, 8, seed=31)
cost = 1 + 1.4 * (np.clip(noise, -1.5, 1.5) + 1.5) / 3


def geo_split(mask, ids, weights=None):
    out = np.full((H, W), -1)
    c = np.where(mask, cost, np.inf)
    dist = np.stack([MCP_Geometric(c).find_costs([(SEEDS[i][1], SEEDS[i][0])])[0] for i in ids])
    if weights:
        dist = dist - np.array([weights.get(i, 0) for i in ids])[:, None, None]
    out[mask] = dist[:, mask].argmin(0)
    return out


ID = ['t01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10', 't11']
full = np.full((H, W), -1)
r = geo_split(rest, ['t01', 't02', 't03', 't04', 't05', 't06'], {'t01': 40, 't05': -20, 't06': -20})
for k, i in enumerate(['t01', 't02', 't03', 't04', 't05', 't06']):
    full[r == k] = ID.index(i)
r = geo_split(island, ['t07', 't08', 't09'])
for k, i in enumerate(['t07', 't08', 't09']):
    full[r == k] = ID.index(i)
split_y = 900 + fbm(3, 5, seed=41) * 25
full[band & (yy < split_y)] = ID.index('t10')
full[band & (yy >= split_y)] = ID.index('t11')


def connected_fix(labels, mask, k):
    for _ in range(3):
        for i in range(k):
            lab_i, n_i = label(labels == i)
            if n_i <= 1:
                continue
            big = np.argmax(np.bincount(lab_i.ravel())[1:]) + 1
            for p in range(1, n_i + 1):
                if p == big:
                    continue
                piece = lab_i == p
                ring = cv2.dilate(piece.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~piece & mask
                vals = labels[ring]
                vals = vals[(vals != i) & (vals >= 0)]
                if len(vals):
                    labels[piece] = np.bincount(vals).argmax()
    return labels


for _ in range(2):
    votes = np.stack([cv2.blur((full == i).astype(np.float32), (7, 7)) for i in range(len(ID))])
    full = np.where(land, votes.argmax(0), -1)
full = np.where(land, connected_fix(full.copy(), land, len(ID)), -1)

META = {
    't01': ('Valmorne', 'valmorne', 'forest'), 't02': ('Boisclair', 'valmorne', 'forest'),
    't03': ('Port-Clair', 'valmorne', 'forest'), 't04': ('Marche-Sud', 'valmorne', 'forest'),
    't05': ('Gué-du-Loup', 'oroel', 'snow'), 't06': ('Tréfond', 'oroel', 'snow'),
    't07': ('Port-Ocre', 'roc-epine', 'dry'), 't08': ('Roc-Épine', 'roc-epine', 'dry'), 't09': ('Dunesèche', 'roc-epine', 'dry'),
    't10': ('Crocsauvage', None, 'wild'), 't11': ('Ronceloup', None, 'wild'),
}
PORTS = {'t03': 'est', 't07': 'ouest'}
contact = np.zeros((len(ID), len(ID)), int)
for a, b in ((full[:, :-1], full[:, 1:]), (full[:-1, :], full[1:, :])):
    mm = (a >= 0) & (b >= 0) & (a != b)
    np.add.at(contact, (a[mm], b[mm]), 1)
contact = contact + contact.T
neighbors = {ID[i]: sorted(ID[j] for j in range(len(ID)) if contact[i, j] >= 30) for i in range(len(ID))}
sea = ~land
coast = cv2.dilate(sea.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land
provinces = []
for i, pid in enumerate(ID):
    m = (full == i).astype(np.uint8)
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    poly = cv2.approxPolyDP(c, 1.6, True)[:, 0, :].tolist()
    dt = distance_transform_edt(m)
    cy, cx = np.unravel_index(np.argmax(dt), dt.shape)
    name, nation, biome = META[pid]
    p = {'id': pid, 'name': name, 'nation': nation, 'biome': biome, 'center': [int(cx), int(cy)], 'landNeighbors': neighbors[pid],
         'coastal': bool((coast & (full == i)).any()), 'polygon': poly, 'area': int(m.sum())}
    if biome == 'wild':
        p['wild'] = True
    if pid in PORTS:
        # Ancre du port : point de côte de la province le plus proche de l'autre rive (vers l'île, ou vers le continent).
        ys_, xs_ = np.nonzero(coast & (full == i))
        k = np.argmax(xs_) if PORTS[pid] == 'est' else np.argmin(xs_)
        inward = -1 if PORTS[pid] == 'est' else 1
        p['port'] = {'anchor': [int(xs_[k]) + inward * 40, int(ys_[k])]}
    provinces.append(p)

want = {'t01': {'t02', 't03', 't04'}, 't04': {'t05'}, 't02': {'t10'}}
for a, bs in want.items():
    assert bs <= set(neighbors[a]), (a, neighbors[a])
for p in provinces:
    print(f"{p['id']} {p['name']:12s} aire {p['area']:7d} voisins {p['landNeighbors']}", file=sys.stderr)

pairs = [(a['center'], b['center']) for a in provinces for b in provinces if b['id'] in a['landNeighbors'] and a['id'] < b['id']]
dists = np.array([math.dist(a, b) for a, b in pairs])
# Marches du tutoriel : courtes (≈ 15 jours, le plancher des vraies cartes) — la distance de référence est large.
ref = int(round(dists.max() / .75))
lane_len = int(math.dist(provinces[ID.index('t03')]['port']['anchor'], provinces[ID.index('t07')]['port']['anchor']))
NATIONS = [
    {'id': 'valmorne', 'name': 'Royaume de Valmorne', 'short': 'Valmorne', 'color': '#65a85a', 'crest': 'stag'},
    {'id': 'oroel', 'name': "Ligue d'Oroël", 'short': 'Oroël', 'color': '#5595d9', 'crest': 'wolf'},
    {'id': 'roc-epine', 'name': 'Confédération de Roc-Épine', 'short': 'Roc-Épine', 'color': '#d99a2b', 'crest': 'lion'},
]
data = {
    'source': 'assets/carte-arken-tuto.jpg', 'imageSize': [W, H], 'landDistanceReference': ref,
    'nations': NATIONS,
    'wild': {'id': 'barbares', 'name': 'Terres sauvages', 'people': 'les Barbares', 'color': '#6b5643', 'crest': 'axe'},
    'capitals': {'valmorne': 't01', 'oroel': 't06', 'roc-epine': 't08'},
    'regions': [{'id': 'terres-valmorne', 'nation': 'valmorne', 'provinces': ['t01', 't02', 't03', 't04']},
                {'id': 'terres-oroel', 'nation': 'oroel', 'provinces': ['t05', 't06']},
                {'id': 'ile-roc-epine', 'nation': 'roc-epine', 'provinces': ['t07', 't08', 't09']},
                {'id': 'terres-sauvages', 'nation': None, 'provinces': ['t10', 't11']}],
    'provinces': [{k: v for k, v in p.items() if k != 'area'} for p in provinces],
    'seaRoutes': [{'from': 't03', 'to': 't07', 'waypoints': [], 'length': lane_len}],
}
with open('tools/carte/arken-tuto-carte.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
with open('src/map/arken-tuto-data.js', 'w', encoding='utf-8') as f:
    f.write('// FICHIER GÉNÉRÉ par tools/carte/tuto-v20.py (V20 : mini-carte du tutoriel).\n')
    f.write('// Ne pas modifier à la main : modifier le script puis le relancer (python3 tools/carte/tuto-v20.py).\n')
    f.write('// Coordonnées dans le repère de assets/carte-arken-tuto.jpg (1826 × 1900, même cadre que les vraies cartes).\n')
    f.write('export const ARKEN_TUTO_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')

# --- 3. Image : même rendu que les vraies cartes ------------------------------------------------------------------------
nmask = {nid: np.isin(full, [ID.index(p) for p, (_, n_, _) in META.items() if n_ == nid]).astype(float) for nid in ('valmorne', 'oroel', 'roc-epine')}
wild = np.isin(full, [ID.index('t10'), ID.index('t11')])
wmask = wild.astype(float)
inland = 1 - np.exp(-distance_transform_edt(land) / 60)
ridge = gaussian_filter(np.clip((1 - np.abs(fbm(6, 5)) / 1.4 - .5) / .5, 0, 1) ** 1.7, 2.5)
hills = fbm(6, 14) * .5 + .5
fine = fbm(3, 120)
alt = np.where(land, np.clip(inland * (.17 + .22 * hills + .45 * ridge * inland) + fine * .015, 0, 1), 0)
SEA_EDGE = np.array([17, 68, 100], float)
SEA_MID = np.array([36, 104, 136], float)
fx = np.minimum(xx, W - 1 - xx) / (W / 2)
fy = np.minimum(yy, H - 1 - yy) / (H / 2)
mid = np.clip(np.minimum(fx * 2.2, fy * 2.2), 0, 1) ** 1.2
img = SEA_EDGE[None, None, :] * (1 - mid[..., None]) + SEA_MID[None, None, :] * mid[..., None]
img += fbm(4, 4)[..., None] * 2.5
dsea = distance_transform_edt(~land)
img = mix(img, (55, 140, 160), .55 * np.exp(-dsea / 26))
img = mix(img, (190, 220, 212), .45 * np.exp(-dsea / 4))
ramp = [(0.00, (205, 188, 136)), (0.04, (170, 168, 108)), (0.10, (122, 150, 76)), (0.26, (98, 136, 64)),
        (0.40, (116, 126, 74)), (0.52, (146, 130, 92)), (0.66, (128, 118, 106)), (0.80, (170, 168, 164)), (0.90, (232, 236, 238)), (1.00, (248, 250, 252))]
stops = np.array([s for s, _ in ramp])
cols = np.array([c for _, c in ramp], float)
t = np.clip(alt + fine * .02, 0, 1)
col = np.stack([np.interp(t, stops, cols[:, k]) for k in range(3)], -1)
low = np.clip(1 - np.abs(alt - .25) * 3.0, 0, 1)
bl = {nid: gaussian_filter(m, 18) for nid, m in nmask.items()}
bw = gaussian_filter(wmask, 3)
moist = fbm(5, 6)
patch = np.clip(fbm(5, 30) * .5 + .5, 0, 1)
fo = bl['valmorne'] * low
col = mix(col, (52, 98, 44), .7 * fo * np.clip(.55 + .6 * patch, 0, 1))
col = mix(col, (36, 72, 34), .35 * fo * np.clip(fbm(3, 90) + .3, 0, 1))
sn = bl['oroel']
col = mix(col, (226, 233, 238), .7 * sn)
col = mix(col, (170, 184, 198), .45 * sn * np.clip(ridge * 1.8 + patch * .4 - .2, 0, 1))
dr = bl['roc-epine']
col = mix(col, (204, 160, 96), .7 * dr)
col = mix(col, (166, 112, 62), .35 * dr * np.clip(ridge * 1.6, 0, 1))
col = mix(col, (88, 74, 60), .9 * bw)
col = mix(col, (58, 52, 44), .45 * bw * np.clip(patch * 1.3 - .2, 0, 1))
col = mix(col, (112, 100, 86), .3 * bw * np.clip(ridge * 1.8, 0, 1))
col = mix(col, (70, 80, 58), .25 * bw * np.clip(-moist, 0, 1))
col = mix(col, (242, 245, 248), .55 * np.clip((alt - .72) * 4, 0, 1) * (1 - bw))
rel = gaussian_filter(alt, 1.6) * 300
gy, gx = np.gradient(rel)
col *= np.clip(1 + (-gx - gy) * .22, .78, 1.18)[..., None]
col += rng.normal(0, 2.5, col.shape)
coastk = gaussian_filter(land.astype(float), .8)
img = img * (1 - coastk[..., None]) + col * coastk[..., None]
base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
over = Image.new('RGBA', (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(over)
for p in provinces:
    pts = [tuple(pt) for pt in p['polygon']] + [tuple(p['polygon'][0])]
    od.line(pts, fill=(246, 242, 228, 120), width=2, joint='curve')
base = Image.alpha_composite(base, over)
front = (cv2.dilate(wild.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land & ~wild)
fr = Image.fromarray((gaussian_filter(cv2.dilate(front.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(float), 1.2) * 255).astype(np.uint8))
dark = Image.new('RGBA', (W, H), (40, 26, 18, 0))
dark.putalpha(fr.point(lambda v: int(v * .85)))
base = Image.alpha_composite(base, dark).convert('RGB')
arr = np.asarray(base, float)
seapx = ~binary_closing(land, iterations=1)
arr[seapx] = img[seapx]
fade = np.clip(np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy)) / 50, 0, 1)[..., None]
arr = SEA_EDGE[None, None, :] * (1 - fade) + arr * fade
Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save('assets/carte-arken-tuto.jpg', quality=84, optimize=True, progressive=True)
print('assets/carte-arken-tuto.jpg', W, 'x', H, '·', len(provinces), 'provinces · référence', ref, '· route', lane_len, file=sys.stderr)
