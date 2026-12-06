# V18 — Deuxième carte : le super-continent (docs/V18-cahier-des-charges.md).
#
# Un continent terrestre unique, entouré de mer, partagé entre les 5 nations (joueur + 4 IA). AUCUN port, aucune route
# maritime, pas d'île mystérieuse : toute la guerre se fait par la terre.
#
# Équilibre par construction : le continent est découpé en 5 parts IDENTIQUES autour d'un massif central infranchissable
# (symétrie de rotation d'ordre 5 du graphe des frontières ET des repères des provinces, qui fixent les durées de marche).
# Chaque nation : 4 provinces
#   I = « intérieur » (au pied du massif, touche les intérieurs des 2 nations voisines),
#   L, R = flancs (chacun touche UN flanc de la nation voisine), C = capitale (sur la côte, entourée de ses 3 provinces).
# Seuls les tracés (côte, frontières sinueuses) varient d'une nation à l'autre, pour l'œil : ils ne changent aucune règle.
#
# Sorties (déterministes, graine fixe) :
#   assets/carte-arken-v18-continent.jpg      (1826 × 1900, même cadre que la carte des îles V17.12)
#   tools/carte/arken-v18-continent-carte.json
#   src/map/arken-v18-continent-data.js        (module généré, ne pas modifier à la main)
#   python3 tools/carte/continent-v18.py
import json
import math
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates

W, H = 1826, 1900
CX, CY = 913, 950
R = 700            # rayon moyen de la côte
R0 = 0.17 * R      # bord du massif central (infranchissable, décor)
R1 = 0.55 * R      # limite intérieur / provinces côtières
rng = np.random.default_rng(20261206)

# Ordre des nations autour du massif = ordre de la couronne des îles (V17.11) : mêmes voisines que sur la carte des îles.
NATIONS = [
    # id, angle du milieu de la part (degrés, y vers le bas), biome, noms : capitale C, flanc L, flanc R, intérieur I
    ('valmorne', -126, 'forest', ['Valmorne', 'Boisclair', 'Chênemont', 'Haute-Futaie']),
    ('oroel', -54, 'snow', ['Tréfond', 'Givrelande', 'Blanchecombe', 'Col-des-Loups']),
    ('noireflamme', 18, 'volcanic', ['Cendrelac', 'Brasière', 'Fumerolles', 'Basalte']),
    ('aurel', 90, 'plains', ['Clairazur', 'Blés-d’Or', 'Soleterre', 'Mirevent']),
    ('roc-epine', 162, 'dry', ['Faucongris', 'Dunesèche', 'Ocrepierre', 'Pierre-Haute']),
]
# Identifiants : c01…c20 (nouvelle carte, nouvelles provinces ; p01…p20 restent ceux de la carte des îles).
# Bloc de 4 par nation, dans l'ordre des nations de la carte des îles (valmorne, roc-epine, noireflamme, oroel, aurel),
# la capitale en premier.
ID_ORDER = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel']
NATION_META = {
    'valmorne': ('Royaume de Valmorne', 'Valmorne', '#65a85a', 'stag'),
    'roc-epine': ('Confédération de Roc-Épine', 'Roc-Épine', '#d99a2b', 'lion'),
    'noireflamme': ('Empire de Noireflamme', 'Noireflamme', '#c74737', 'serpent'),
    'oroel': ("Ligue d'Oroël", 'Oroël', '#5595d9', 'wolf'),
    'aurel': ('Alliance de Solmara', 'Solmara', '#2aa99b', 'sun'),
}
HALF, SPLIT = 36.0, 12.0   # demi-part (72° / 2) ; flancs / capitale séparés à ±12°


def periodic_noise(n_terms, lo, hi, amp_decay=1.0):
    ks = np.arange(lo, hi + 1)
    amps = rng.normal(0, 1, len(ks)) / ks ** amp_decay
    phases = rng.uniform(0, 2 * np.pi, len(ks))
    norm = np.sqrt((amps ** 2).sum() / 2)

    def f(theta):
        t = np.asarray(theta, float)
        return (amps[:, None] * np.sin(ks[:, None] * t[None, :] + phases[:, None])).sum(0) / norm
    return f


coast_n = periodic_noise(0, 2, 14, 1.2)
coast_n2 = periodic_noise(0, 15, 40, 1.3)
ring_n = periodic_noise(0, 5, 18, 1.1)
massif_n = periodic_noise(0, 3, 9, 1.0)


def coast_r(theta):
    t = np.asarray(theta, float)
    return R * (1 + 0.085 * coast_n(t) + 0.02 * coast_n2(t))


def ring_r(theta):
    return R1 * (1 + 0.06 * ring_n(np.asarray(theta, float)))


def massif_r(theta):
    return R0 * (1 + 0.10 * massif_n(np.asarray(theta, float)))


def xy(r, theta):
    return CX + r * np.cos(theta), CY + r * np.sin(theta)


def radial_edge(alpha_deg, r_from_fn, r_to_fn, steps=26, amp=0.028, seed=0):
    """Arête « radiale » à l'angle alpha, de r_from à r_to ; ondulation en angle, nulle aux deux bouts. Points (x, y)."""
    a = math.radians(alpha_deg)
    ra, rb = float(r_from_fn(np.array([a]))[0]), float(r_to_fn(np.array([a]))[0])
    t = np.linspace(0, 1, steps)
    local = np.random.default_rng(seed)
    wav = sum(local.normal(0, 1) * np.sin(np.pi * k * t + local.uniform(0, 6.28)) / k for k in range(2, 7))
    wav = wav * np.sin(np.pi * t) / 1.2
    theta = a + amp * wav
    r = ra + (rb - ra) * t
    return list(zip(*xy(r, theta)))


def arc(fn, a_deg, b_deg, steps):
    th = np.radians(np.linspace(a_deg, b_deg, steps))
    return list(zip(*xy(fn(th), th)))


provinces = []
by_nation = {}
for k, (nid, phi, biome, names) in enumerate(NATIONS):
    A, B, C, D = phi - HALF, phi - SPLIT, phi + SPLIT, phi + HALF
    seed_A = (k * 97 + 11)            # frontière avec la nation précédente (partagée : même graine de part et d'autre)
    seed_D = (((k + 1) % 5) * 97 + 11)
    # Arêtes radiales : à A et D (frontières entre nations), de massif → anneau → côte ; à B et C (internes), anneau → côte.
    def rad(alpha, lo_fn, hi_fn, seed):
        return radial_edge(alpha, lo_fn, hi_fn, seed=seed)
    A_in = rad(A, massif_r, ring_r, seed_A)
    A_out = rad(A, ring_r, coast_r, seed_A + 1)
    D_in = rad(D, massif_r, ring_r, seed_D)
    D_out = rad(D, ring_r, coast_r, seed_D + 1)
    B_out = rad(B, ring_r, coast_r, k * 97 + 50)
    C_out = rad(C, ring_r, coast_r, k * 97 + 60)
    ring_AB, ring_BC, ring_CD = arc(ring_r, A, B, 30), arc(ring_r, B, C, 30), arc(ring_r, C, D, 30)
    coast_AB, coast_BC, coast_CD = arc(coast_r, A, B, 60), arc(coast_r, B, C, 60), arc(coast_r, C, D, 60)
    massif_AD = arc(massif_r, A, D, 50)
    rev = lambda pts: list(reversed(pts))
    inner = massif_AD + D_in[1:] + rev(ring_AB + ring_BC[1:] + ring_CD[1:])[1:] + rev(A_in)[1:-1]
    left = ring_AB + B_out[1:] + rev(coast_AB)[1:] + rev(A_out)[1:-1]
    cap = ring_BC + C_out[1:] + rev(coast_BC)[1:] + rev(B_out)[1:-1]
    right = ring_CD + D_out[1:] + rev(coast_CD)[1:] + rev(C_out)[1:-1]
    # Repères (villes) : positions NOMINALES, identiques à une rotation près pour chaque nation (durées de marche égales).
    def anchor(r, ang):
        x, y = xy(r, math.radians(ang))
        return [int(round(float(x))), int(round(float(y)))]
    centers = {'C': anchor(0.79 * R, phi), 'L': anchor(0.77 * R, phi - 24), 'R': anchor(0.77 * R, phi + 24), 'I': anchor(0.37 * R, phi)}
    by_nation[nid] = {'k': k, 'biome': biome, 'names': names, 'polys': {'C': cap, 'L': left, 'R': right, 'I': inner}, 'centers': centers}

# Identifiants et voisinages
ids = {}
n = 1
for nid in ID_ORDER:
    for part in ['C', 'L', 'R', 'I']:
        ids[(nid, part)] = f'c{n:02d}'
        n += 1
ring_ids = [x[0] for x in NATIONS]
neighbors = {v: set() for v in ids.values()}


def link(a, b):
    neighbors[a].add(b)
    neighbors[b].add(a)


for k, nid in enumerate(ring_ids):
    nxt = ring_ids[(k + 1) % 5]
    I, L, Cc, Rr = (ids[(nid, p)] for p in 'ILCR')
    for x in (L, Cc, Rr):
        link(I, x)
    link(L, Cc)
    link(Cc, Rr)
    link(I, ids[(nxt, 'I')])        # intérieurs voisins (au pied du massif)
    link(Rr, ids[(nxt, 'L')])       # flancs voisins

BIOME_BY_PART = {'I': None}
out_provinces = []
for nid in ID_ORDER:
    d = by_nation[nid]
    for part, name in zip(['C', 'L', 'R', 'I'], [d['names'][0], d['names'][1], d['names'][2], d['names'][3]]):
        pid = ids[(nid, part)]
        poly = [[int(round(x)), int(round(y))] for x, y in d['polys'][part]]
        # dédoublonnage des points consécutifs identiques après arrondi
        clean = [poly[0]]
        for p in poly[1:]:
            if p != clean[-1]:
                clean.append(p)
        if clean[0] == clean[-1]:
            clean.pop()
        out_provinces.append({'id': pid, 'name': name, 'nation': nid, 'biome': d['biome'] if part != 'I' else ('mountain' if nid in ('oroel', 'noireflamme', 'roc-epine') else d['biome']),
                              'part': part, 'center': d['centers'][part], 'landNeighbors': sorted(neighbors[pid]), 'polygon': clean})


def inside(pt, poly):
    x, y = pt
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            c = not c
        j = i
    return c


for p in out_provinces:
    assert inside(p['center'], p['polygon']), p['id']

capitals = {nid: ids[(nid, 'C')] for nid in ID_ORDER}
data = {
    'source': 'assets/carte-arken-v18-continent.jpg', 'imageSize': [W, H],
    'center': [CX, CY], 'massif': {'name': 'Monts du Cœur', 'radius': round(R0)},
    'nations': [{'id': nid, 'name': NATION_META[nid][0], 'short': NATION_META[nid][1], 'color': NATION_META[nid][2], 'crest': NATION_META[nid][3]} for nid in ID_ORDER],
    'capitals': capitals,
    'regions': [{'id': f'terres-{nid}', 'nation': nid, 'provinces': [ids[(nid, p)] for p in 'CLRI']} for nid in ID_ORDER],
    'ring': ring_ids,
    'provinces': [{k: v for k, v in p.items() if k != 'part'} for p in out_provinces],
}
with open('tools/carte/arken-v18-continent-carte.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
with open('src/map/arken-v18-continent-data.js', 'w', encoding='utf-8') as f:
    f.write('// FICHIER GÉNÉRÉ par tools/carte/continent-v18.py (V18 : le super-continent). Ne pas modifier à la main :\n')
    f.write('// modifier le script puis le relancer (python3 tools/carte/continent-v18.py).\n')
    f.write('// Coordonnées dans le repère de assets/carte-arken-v18-continent.jpg (1826 × 1900, même cadre que la carte des îles).\n')
    f.write('export const ARKEN_V18_CONTINENT_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')

# ---------------------------------------------------------------------------------------------------------------------
# Image : même famille de rendu que les continents décoratifs (V17.13), teintes des biomes des îles.
yy, xx = np.mgrid[0:H, 0:W].astype(float)


def fbm(octaves=7, base=6, persistence=.55):
    out = np.zeros((H, W))
    amp = 1.0
    for o in range(octaves):
        nn = base * 2 ** o
        g = rng.standard_normal((max(2, int(nn * H / W)) + 3, nn + 3))
        ys = np.linspace(1, g.shape[0] - 2, H)
        xs = np.linspace(1, g.shape[1] - 2, W)
        gy, gx = np.meshgrid(ys, xs, indexing='ij')
        out += amp * map_coordinates(g, [gy, gx], order=1, mode='reflect')
        amp *= persistence
    return (out - out.mean()) / out.std()


def mix(a, color, k):
    return a * (1 - k[..., None]) + np.array(color, float)[None, None, :] * k[..., None]


# Masques : provinces (par nation) et massif.
nation_masks = {}
for nid in ID_ORDER:
    im = Image.new('L', (W, H), 0)
    dr = ImageDraw.Draw(im)
    for p in out_provinces:
        if p['nation'] == nid:
            dr.polygon([tuple(pt) for pt in p['polygon']], fill=255)
    nation_masks[nid] = np.asarray(im, float) / 255
mim = Image.new('L', (W, H), 0)
ImageDraw.Draw(mim).polygon([tuple(map(float, pt)) for pt in arc(massif_r, 0, 360, 240)], fill=255)
massif = np.asarray(mim, float) / 255
land = (sum(nation_masks.values()) + massif) > 0.5
# Les polygones laissent parfois un pixel entre deux provinces : on bouche.
from scipy.ndimage import binary_closing
land = binary_closing(land, iterations=2)

# Altitude
inland = 1 - np.exp(-distance_transform_edt(land) / 60)
rr = np.hypot(xx - CX, yy - CY)
peak = np.clip(1 - rr / (R0 * 1.9), 0, 1) ** 1.2
ridge = gaussian_filter(np.clip((1 - np.abs(fbm(6, 5)) / 1.4 - .5) / .5, 0, 1) ** 1.7, 2.5)
hills = fbm(6, 14) * .5 + .5
fine = fbm(3, 120)
alt = np.where(land, np.clip(inland * (.16 + .2 * hills + .3 * ridge * inland) + fine * .015 + peak * (.55 + .45 * ridge), 0, 1), 0)

# Mer : bleu des bords, plus clair au milieu, haut-fond clair le long des côtes (comme la carte des îles).
SEA_EDGE = np.array([17, 68, 100], float)
SEA_MID = np.array([36, 104, 136], float)
fx = np.minimum(xx, W - 1 - xx) / (W / 2)
fy = np.minimum(yy, H - 1 - yy) / (H / 2)
mid = np.clip(np.minimum(fx * 2.2, fy * 2.2), 0, 1) ** 1.2
img = SEA_EDGE[None, None, :] * (1 - mid[..., None]) + SEA_MID[None, None, :] * mid[..., None]
img += fbm(4, 4)[..., None] * 2.5
dist = distance_transform_edt(~land)
img = mix(img, (55, 140, 160), .55 * np.exp(-dist / 26))
img = mix(img, (190, 220, 212), .45 * np.exp(-dist / 4))

# Terre : rampe d'altitude, puis teinte du biome de chaque nation (fondue d'une nation à l'autre).
ramp = [(0.00, (205, 188, 136)), (0.04, (170, 168, 108)), (0.10, (122, 150, 76)), (0.26, (98, 136, 64)),
        (0.40, (116, 126, 74)), (0.52, (146, 130, 92)), (0.66, (128, 118, 106)), (0.80, (170, 168, 164)), (0.90, (232, 236, 238)), (1.00, (248, 250, 252))]
stops = np.array([s for s, _ in ramp])
cols = np.array([c for _, c in ramp], float)
t = np.clip(alt + fine * .02, 0, 1)
col = np.stack([np.interp(t, stops, cols[:, k]) for k in range(3)], -1)
lowland = np.clip(1 - np.abs(alt - .25) * 3.0, 0, 1) * (1 - peak)
blend = {nid: gaussian_filter(m, 18) for nid, m in nation_masks.items()}
moist = fbm(5, 6)
patch = np.clip(fbm(5, 30) * .5 + .5, 0, 1)
# forêt (Valmorne) : vert profond, bosquets
fo = blend['valmorne'] * lowland
col = mix(col, (52, 98, 44), .7 * fo * np.clip(.55 + .6 * patch, 0, 1))
col = mix(col, (36, 72, 34), .35 * fo * np.clip(fbm(3, 90) + .3, 0, 1))
# neige (Oroël) : plaines blanches, rochers bleutés
sn = blend['oroel'] * (1 - peak * .3)
col = mix(col, (226, 233, 238), .7 * sn)
col = mix(col, (170, 184, 198), .45 * sn * np.clip(ridge * 1.8 + patch * .4 - .2, 0, 1))
col = mix(col, (96, 122, 104), .18 * sn * np.clip(-moist, 0, 1))
# volcanique (Noireflamme) : gris sombre et rouille, quelques vallées vertes
vo = blend['noireflamme'] * (1 - peak * .4)
col = mix(col, (118, 114, 110), .8 * vo * np.clip(.55 + patch, 0, 1))
col = mix(col, (122, 76, 58), .25 * vo * np.clip(moist, 0, 1))
col = mix(col, (86, 128, 62), .35 * vo * np.clip(-moist - .2, 0, 1))
# plaines (Solmara) : vert clair et blé
pl = blend['aurel'] * lowland
col = mix(col, (136, 164, 78), .55 * pl)
col = mix(col, (196, 182, 108), .35 * pl * np.clip(patch - .3, 0, 1) * 1.6)
# désert (Roc-Épine) : ocre et sable
dr_ = blend['roc-epine'] * (1 - peak * .5)
col = mix(col, (204, 160, 96), .7 * dr_)
col = mix(col, (166, 112, 62), .35 * dr_ * np.clip(ridge * 1.6, 0, 1))
# massif central : roche et neige
col = mix(col, (138, 128, 118), .6 * np.clip(peak * 1.8, 0, 1))
col = mix(col, (242, 245, 248), .85 * np.clip((peak * (.6 + .6 * ridge) - .35) * 2.5, 0, 1))
relief = gaussian_filter(alt, 1.6) * 300
gy, gx = np.gradient(relief)
col *= np.clip(1 + (-gx - gy) * .22, .78, 1.18)[..., None]
col += rng.normal(0, 2.5, col.shape)
coast = gaussian_filter(land.astype(float), .8)
img = img * (1 - coast[..., None]) + col * coast[..., None]

# Frontières des provinces : traits clairs fins (comme la carte des îles), un peu plus marqués entre nations.
base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
over = Image.new('RGBA', (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(over)
for p in out_provinces:
    pts = [tuple(pt) for pt in p['polygon']] + [tuple(p['polygon'][0])]
    od.line(pts, fill=(246, 242, 228, 120), width=2, joint='curve')
base = Image.alpha_composite(base, over).convert('RGB')
arr = np.asarray(base, float)
# On efface les traits en mer (côtes : le liseré clair suffit)
sea_px = ~binary_closing(land, iterations=1)
arr[sea_px] = img[sea_px]
# Bords : fondu exact vers le bleu des bords.
fade = np.clip(np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy)) / 50, 0, 1)[..., None]
arr = SEA_EDGE[None, None, :] * (1 - fade) + arr * fade
Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save('assets/carte-arken-v18-continent.jpg', quality=84, optimize=True, progressive=True)
print('assets/carte-arken-v18-continent.jpg', W, 'x', H, '·', len(out_provinces), 'provinces')
