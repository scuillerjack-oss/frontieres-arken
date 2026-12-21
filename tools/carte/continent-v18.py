# V18 — Deuxième carte : le super-continent (docs/V18-cahier-des-charges.md).
# V18.1 — Nouvelle forme (docs/V18.1-cahier-des-charges.md, demande de Jack du 09/12/2026) : « ça ressemble à une pizza ».
#
# Le continent n'est plus un disque découpé en 5 parts : c'est la FUSION des deux grands continents décoratifs « Terres
# inconnues » (tools/carte/continents-decor.py, relu jusqu'à son masque des terres : mêmes formes au pixel près), rapprochés
# jusqu'à se souder puis mis à l'échelle du cadre de la carte. Plus de massif central (les Monts du Cœur sont retirés).
# AUCUN port, aucune route maritime, pas d'île mystérieuse : toute la guerre se fait par la terre.
#
# Découpage : 5 territoires d'aires proches, puis 4 provinces par territoire, par « régions de Voronoï géodésiques » (distance
# mesurée en restant à terre, avec un bruit qui rend les frontières sinueuses ; poids réglés pour égaliser les aires). Chaque
# territoire et chaque province sont d'un seul tenant. Les voisinages viennent de la géographie : une nation peut avoir 1, 2 ou
# 3 voisines. L'équilibre n'est plus « par construction » : il est MESURÉ (batterie) et compensé par un bonus de position
# (RULES.mapPositionBonus). Capitale = la province à l'abri des frontières étrangères (sinon la moins exposée), puis la moins côtière.
#
# Sorties (déterministes, graines fixes) :
#   assets/carte-arken-v18-continent.jpg      (1826 × 1900, même cadre que la carte des îles V17.12)
#   tools/carte/arken-v18-continent-carte.json
#   src/map/arken-v18-continent-data.js        (module généré, ne pas modifier à la main)
#   python3 tools/carte/continent-v18.py      (~1 min)
#   python3 tools/carte/continent-v18.py --v19  (V19 : carte des Terres sauvages, tools/carte/sauvages-v19.py)
#   python3 tools/carte/continent-v18.py --v191 (V19.1 : l'anneau des Terres sauvages, tools/carte/sauvages-v191.py)
import json
import math
import sys
import numpy as np
import cv2
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates, label, binary_fill_holes, binary_closing, zoom
from scipy.signal import fftconvolve
from skimage.graph import MCP_Geometric

W, H = 1826, 1900
MARGIN_X, MARGIN_TOP, MARGIN_BOTTOM = 70, 120, 120   # mer autour (barres d'interface en haut et en bas)
rng = np.random.default_rng(20261209)

NATION_META = {
    'valmorne': ('Royaume de Valmorne', 'Valmorne', '#65a85a', 'stag', 'forest', ['Valmorne', 'Boisclair', 'Chênemont', 'Haute-Futaie']),
    'roc-epine': ('Confédération de Roc-Épine', 'Roc-Épine', '#d99a2b', 'lion', 'dry', ['Faucongris', 'Dunesèche', 'Ocrepierre', 'Pierre-Haute']),
    'noireflamme': ('Empire de Noireflamme', 'Noireflamme', '#c74737', 'serpent', 'volcanic', ['Cendrelac', 'Brasière', 'Fumerolles', 'Basalte']),
    'oroel': ("Ligue d'Oroël", 'Oroël', '#5595d9', 'wolf', 'snow', ['Tréfond', 'Givrelande', 'Blanchecombe', 'Col-des-Loups']),
    'aurel': ('Alliance de Solmara', 'Solmara', '#2aa99b', 'sun', 'plains', ['Clairazur', 'Blés-d’Or', 'Soleterre', 'Mirevent']),
}
# Identifiants c01…c20 : bloc de 4 par nation dans cet ordre (inchangé depuis la V18.0), capitale en premier.
ID_ORDER = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel']
# Bande décorative propre à cette carte (tools/carte/continents-decor.py --variante=continent) et ses étiquettes.
DECOR = {'href': 'assets/continents-decor-continent.jpg', 'labels': [[.20, .47], [.56, .56], [.82, .40]]}

# --- 1. Les deux grands continents décoratifs, au pixel près ----------------------------------------------------------
src = open('tools/carte/continents-decor.py', encoding='utf-8').read()
ns = {'__name__': 'decor'}
saved_argv, sys.argv = sys.argv, ['continents-decor.py']
exec(compile(src[:src.index('# Altitude')], 'continents-decor.py', 'exec'), ns)
sys.argv = saved_argv
decor_land, DSCALE = ns['land'], ns['SCALE']
lab, n = label(decor_land)
sizes = np.bincount(lab.ravel())[1:]
big = np.argsort(sizes)[::-1][:2] + 1
parts = []
for k in sorted(big, key=lambda k: np.nonzero(lab == k)[1].mean()):   # gauche puis droite
    m = binary_fill_holes(lab == k)
    ys, xs = np.nonzero(m)
    parts.append(m[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
A, B = parts

# --- 2. Fusion : B glissé contre A (recouvrement de 1 à 2 % : deux lobes reconnaissables reliés par un large isthme), à la
#     position qui donne le plus grand continent dans le cadre --------------------------------------------------------------
corr = np.rint(fftconvolve(A.astype(float), B[::-1, ::-1].astype(float), mode='full'))
# corr[i, j] = recouvrement quand B est posé avec son coin haut-gauche en (i - hB + 1, j - wB + 1) dans le repère de A.
hA, wA = A.shape
hB, wB = B.shape
small = min(A.sum(), B.sum())
best = None
for i in range(0, corr.shape[0], 3):
    for j in range(0, corr.shape[1], 3):
        f = corr[i, j] / small
        if not (.01 <= f <= .02):
            continue
        oy, ox = i - hB + 1, j - wB + 1
        y0, y1 = min(0, oy), max(hA, oy + hB)
        x0, x1 = min(0, ox), max(wA, ox + wB)
        bw, bh = (x1 - x0) / DSCALE, (y1 - y0) / DSCALE
        scale = min((W - 2 * MARGIN_X) / bw, (H - MARGIN_TOP - MARGIN_BOTTOM) / bh)
        if best is None or scale > best[0] + 1e-9:
            best = (scale, oy, ox, y0, y1, x0, x1)
scale, oy, ox, y0, y1, x0, x1 = best
fused = np.zeros((y1 - y0, x1 - x0), bool)
fused[-y0:-y0 + hA, -x0:-x0 + wA] |= A
fused[oy - y0:oy - y0 + hB, ox - x0:ox - x0 + wB] |= B
# Soudure : l'isthme est épaissi (fermeture), sans toucher au reste des côtes.
yy0, xx0 = np.mgrid[0:fused.shape[0], 0:fused.shape[1]]
closed = binary_fill_holes(binary_closing(np.pad(fused, 30), iterations=22))[30:-30, 30:-30]
fused = binary_fill_holes(fused | closed)
k = scale / DSCALE   # pixels du masque décoratif → pixels de la carte
print(f'fusion : décalage ({ox}, {oy}), échelle {scale:.3f} (continent jouable / continents décoratifs)', file=sys.stderr)

# Mise à l'échelle lissée, centrée dans le cadre (marges de mer).
smooth = zoom(gaussian_filter(fused.astype(float), 1.0), k, order=1)
fh, fw = smooth.shape
land = np.zeros((H, W), bool)
oy_c = MARGIN_TOP + ((H - MARGIN_TOP - MARGIN_BOTTOM) - fh) // 2
ox_c = (W - fw) // 2
land[oy_c:oy_c + fh, ox_c:ox_c + fw] = smooth > .5
lab, n = label(land)
land = binary_fill_holes(lab == (np.argmax(np.bincount(lab.ravel())[1:]) + 1))

# --- 3. Découpage : Voronoï géodésique pondéré (grille ½) ------------------------------------------------------------
G = 2
gl = land[::G, ::G]
gh, gw = gl.shape


def gfbm(shape, octaves, base, seed):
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
        amp *= .55
    return (out - out.mean()) / out.std()


def geo_partition(mask, k, seed, iters=14, targets=None, noise_amp=1.6, fixed=None):
    """Découpe `mask` (grille ½) en k régions d'un seul tenant, d'aires ≈ targets (parts). Renvoie (étiquettes, graines)."""
    noise = gfbm(mask.shape, 5, 8, seed)
    cost = np.where(mask, 1 + noise_amp * (np.clip(noise, -1.5, 1.5) + 1.5) / 3, np.inf)
    ys, xs = np.nonzero(mask)
    r = np.random.default_rng(seed)
    # k-moyennes sur les coordonnées pour le départ
    c = np.stack([ys, xs], 1).astype(float)
    cent = c[r.choice(len(c), k, replace=False)]
    for _ in range(25):
        d = ((c[:, None, :] - cent[None]) ** 2).sum(-1)
        a = d.argmin(1)
        cent = np.stack([c[a == i].mean(0) if (a == i).any() else cent[i] for i in range(k)])
    if fixed is not None:   # graine 0 imposée (capitale au cœur du territoire), les autres se répartissent autour
        cent[0] = fixed
    targets = np.ones(k) / k if targets is None else np.asarray(targets, float) / np.sum(targets)
    w = np.zeros(k)
    total = mask.sum()
    for it in range(iters):
        seeds = []
        for i in range(k):   # graine = point à terre le plus proche du centre
            j = ((c - cent[i]) ** 2).sum(1).argmin()
            seeds.append((int(c[j, 0]), int(c[j, 1])))
        dist = np.stack([MCP_Geometric(cost).find_costs([s])[0] for s in seeds])
        dl = dist[:, ys, xs]   # distances, sur les seuls points à terre
        for _ in range(60):   # poids additifs : aires égales
            area = np.bincount((dl - w[:, None]).argmin(0), minlength=k) / total
            w += 40 * (targets - area) / targets
        labels = np.full(mask.shape, -1)
        labels[ys, xs] = (dl - w[:, None]).argmin(0)
        if it < iters - 1:   # Lloyd : graine au centre de sa région
            cent = np.stack([c[labels[ys, xs] == i].mean(0) for i in range(k)])
            if fixed is not None:
                cent[0] = fixed
    return labels, seeds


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
                vals = vals[vals != i]
                if len(vals):
                    labels[piece] = np.bincount(vals).argmax()
    return labels


def nation_graph(lb):
    c = set()
    for a, b in ((lb[:, :-1], lb[:, 1:]), (lb[:-1, :], lb[1:, :])):
        mm = (a >= 0) & (b >= 0) & (a != b)
        pairs, counts = np.unique(np.stack([a[mm], b[mm]], 1), axis=0, return_counts=True)
        c |= {(int(x), int(y)) for (x, y), k in zip(pairs, counts) if k >= 15}
    return [len({y for x, y in c if x == i} | {x for x, y in c if y == i}) for i in range(5)]


def build_provinces(nat_labels):
    """Nations placées, puis 4 provinces chacune ; None si une nation ne peut pas avoir sa capitale au cœur."""
    # Qui est où : Oroël (neiges) au nord, Roc-Épine (ocres) au sud, Valmorne (forêts) à l'ouest, Noireflamme à l'est.
    cy = [np.nonzero(nat_labels == i)[0].mean() for i in range(5)]
    cx = [np.nonzero(nat_labels == i)[1].mean() for i in range(5)]
    left = list(range(5))
    who = {}
    who['oroel'] = min(left, key=lambda i: cy[i]); left.remove(who['oroel'])
    who['roc-epine'] = max(left, key=lambda i: cy[i]); left.remove(who['roc-epine'])
    who['valmorne'] = min(left, key=lambda i: cx[i]); left.remove(who['valmorne'])
    who['noireflamme'] = max(left, key=lambda i: cx[i]); left.remove(who['noireflamme'])
    who['aurel'] = left[0]

    # Provinces : 4 par nation ; la capitale est la province la moins côtière.
    sea_g = ~gl
    coast_g = cv2.dilate(sea_g.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & gl
    prov = np.full(gl.shape, -1)
    caps = {}
    order = {}
    for nid in ID_ORDER:
        m_all = nat_labels == who[nid]
        ys_, xs_ = np.nonzero(m_all)
        box = (slice(ys_.min(), ys_.max() + 1), slice(xs_.min(), xs_.max() + 1))   # calcul sur le seul rectangle de la nation
        m = m_all[box]
        # Capitale voulue au cœur du territoire, entourée des 3 autres provinces (ni côte ni frontière étrangère) : graine
        # imposée au point le plus éloigné des bords du territoire, part plus petite. Si ce n'est pas possible, découpage libre.
        dt_n = distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1]
        core = np.unravel_index(np.argmax(dt_n), dt_n.shape)
        best_pl = None
        for share in (.5, .4, .3, .22):
            trial, _ = geo_partition(m, 4, 100 + ID_ORDER.index(nid), iters=10, targets=[share, 1, 1, 1], fixed=np.array(core, float))
            trial = connected_fix(trial, m, 4)
            ring0 = cv2.dilate((trial == 0).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~(trial == 0)
            if not (ring0 & ~m).any():   # la province 0 ne touche que des provinces de sa nation
                best_pl = trial
                print(f'{nid} : capitale au cœur (part {share})', file=sys.stderr)
                break
        if best_pl is None:
            print(f'{nid} : pas de capitale au cœur possible', file=sys.stderr)
            return None
        pl_box = best_pl
        pl = np.full(gl.shape, -1)
        pl[box] = pl_box
        pl[~m_all] = -1
        coast_len = [int((coast_g & (pl == i)).sum()) for i in range(4)]
        # Contact avec une autre nation (pixels de la grille ½ au bord d'un territoire étranger).
        k3 = np.ones((3, 3), np.uint8)
        front = [int((cv2.dilate((pl == i).astype(np.uint8), k3).astype(bool) & gl & ~m_all).sum()) for i in range(4)]
        # Sur ce continent le danger vient de la terre : la capitale est d'abord à l'abri des frontières (aucune frontière
        # étrangère si possible, sinon la plus courte), puis la moins côtière (« hors côte de préférence », comme sur les îles).
        cap = min(range(4), key=lambda i: (front[i] > 0, front[i], coast_len[i]))
        # ordre : capitale, puis les autres de la plus proche à la plus lointaine (centres)
        cyx = [np.argwhere(pl == i).mean(0) for i in range(4)]
        rest = sorted([i for i in range(4) if i != cap], key=lambda i: np.hypot(*(cyx[i] - cyx[cap])))
        base = ID_ORDER.index(nid) * 4
        for rank, i in enumerate([cap] + rest):
            prov[pl == i] = base + rank
        caps[nid] = coast_len[cap]
    return prov, who


# Graine du découpage en nations : la première qui donne à chaque nation 1 à 3 voisines (règle de Jack du 09/12/2026) ET une
# capitale au cœur de chaque territoire, entourée de ses 3 autres provinces (un territoire en longue bande ne le permet pas :
# mesuré, une capitale au bout d'une bande, loin du front, fait éliminer sa nation une partie sur deux).
NAT_SEED_FROM = 110   # recherche faite une fois (graines 77 à 109 refusées) : on repart de la bonne pour aller vite
for nat_seed in range(NAT_SEED_FROM, 400):
    nat_labels, _ = geo_partition(gl, 5, nat_seed, iters=10)
    nat_labels = connected_fix(nat_labels, gl, 5)
    deg = nation_graph(nat_labels)
    print(f'découpage en nations, graine {nat_seed} : voisines {deg}', file=sys.stderr)
    if not (max(deg) <= 3 and min(deg) >= 1):
        continue
    built = build_provinces(nat_labels)
    if built:
        prov, who = built
        break

# Pleine résolution : chaque pixel de terre prend l'étiquette du point de grille le plus proche.
full = np.repeat(np.repeat(prov, G, 0), G, 1)[:H, :W]
holes = land & (full < 0)
if holes.any():
    _, (iy, ix) = distance_transform_edt(full < 0, return_indices=True)
    full[holes] = full[iy[holes], ix[holes]]
full[~land] = -1
# Lissage des frontières (vote majoritaire), qui garde la côte.
for _ in range(2):
    votes = np.stack([cv2.blur((full == i).astype(np.float32), (7, 7)) for i in range(20)])
    full = np.where(land, votes.argmax(0), -1)
# Un seul tenant (encore une fois, après lissage).
full_fixed = connected_fix(np.where(land, full, -1).copy(), land, 20)
full = np.where(land, full_fixed, -1)


# --- 3 bis. V19.4 (bêta de Jack du 15/12/2026 : « la capitale de Valmorne est très petite : cliquer dessus pour construire ou
#     recruter, c'est petit et chiant ») : les plus petites provinces sont agrandies au détriment de leurs voisines de la MÊME
#     nation. Rien d'autre ne change : côte, frontières entre nations, voisinages (aucun pixel pris à moins de GROW_BUFFER pixels de
#     la mer ou d'une autre nation ; voisinages vérifiés), chaque province d'un seul tenant. Les repères (centres) sont figés plus bas : mêmes durées
#     de marche, mêmes positions des armées en route dans les sauvegardes. docs/V19.4-cahier-des-charges.md.
GROW_TARGET = .72    # aire visée : 72 % de l'aire médiane des 20 provinces
DONOR_FLOOR = .78    # une voisine ne descend jamais sous 78 % de l'aire médiane
GROW_BUFFER = 30     # pixels gardés intacts près de la mer et des autres nations
GROW_REPORT = []


def grow_small(lab):
    lab = lab.copy()
    areas = np.bincount(lab[lab >= 0], minlength=20).astype(int)
    med = float(np.median(areas))
    target, floor = GROW_TARGET * med, DONOR_FLOOR * med
    k3 = np.ones((3, 3), np.uint8)
    kx = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], np.uint8)
    for i in [int(x) for x in np.argsort(areas)]:
        if areas[i] >= target:
            continue
        before = int(areas[i])
        nat = i // 4
        ys, xs = np.nonzero(np.isin(lab, range(nat * 4, nat * 4 + 4)))
        y0, y1, x0, x1 = max(0, ys.min() - 20), ys.max() + 21, max(0, xs.min() - 20), xs.max() + 21
        sub = lab[y0:y1, x0:x1]   # vue : les changements vont directement dans `lab`
        donors = [j for j in range(nat * 4, nat * 4 + 4) if j != i]
        group = [nat * 4 + q for q in range(4)]
        # Zone permise : loin (GROW_BUFFER) de la mer et de tout ce qui n'est pas de la nation (frontières, côte et donc bandes
        # sauvages inchangées) ; entre provinces de la même nation, pas de marge (sinon des « langues » restent dans la capitale).
        allowed = distance_transform_edt(np.isin(sub, group)) > GROW_BUFFER
        own0 = sub == i
        alive = set(donors)
        it = 0
        while alive and areas[i] < target and it < 600:
            it += 1
            mi = (sub == i).astype(np.uint8)
            ring = cv2.dilate(mi, k3 if it % 2 else kx).astype(bool) & ~mi.astype(bool) & allowed
            moved = False
            for j in sorted(alive):
                take = ring & (sub == j)
                n = int(take.sum())
                if not n or areas[j] - n < floor:
                    alive.discard(j)
                    continue
                trial = np.where(take, i, sub)
                if label(trial == j)[1] != 1:   # la voisine resterait-elle d'un seul tenant ?
                    alive.discard(j)
                    continue
                sub[take] = i
                areas[i] += n
                areas[j] -= n
                moved = True
            if not moved:
                break
        # Lissage du bord (fermeture puis ouverture, disque de rayon 9) dans la zone permise ; la province garde ses pixels d'origine.
        disk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))
        mi = (sub == i).astype(np.uint8)
        sm = cv2.morphologyEx(cv2.morphologyEx(mi, cv2.MORPH_CLOSE, disk), cv2.MORPH_OPEN, disk).astype(bool)
        sm = (sm & allowed & np.isin(sub, group)) | own0
        trial = np.where(sm, i, np.where(sub == i, -2, sub))
        if (trial == -2).any():   # pixels rendus par l'ouverture : à la voisine de la nation la plus proche
            _, (iy, ix) = distance_transform_edt(~np.isin(trial, donors), return_indices=True)
            back = trial == -2
            trial[back] = trial[iy[back], ix[back]]
        if all(label(trial == j)[1] == 1 for j in donors) and label(trial == i)[1] == 1:
            sub[:] = trial
            areas = np.bincount(lab[lab >= 0], minlength=20).astype(int)
        GROW_REPORT.append((i, before, int(areas[i]), med))
    return lab


def contacts(lab, k=20, min_contact=30):
    c = np.zeros((k, k), int)
    for a, b in ((lab[:, :-1], lab[:, 1:]), (lab[:-1, :], lab[1:, :])):
        mm = (a >= 0) & (b >= 0) & (a != b)
        np.add.at(c, (a[mm], b[mm]), 1)
    return (c + c.T) >= min_contact


full_before_growth = full.copy()
full = grow_small(full)
assert (contacts(full) == contacts(full_before_growth)).all(), 'V19.4 : un voisinage a changé'
assert ((full >= 0) == (full_before_growth >= 0)).all()
for i, a0, a1, med in GROW_REPORT:
    print(f'V19.4 : c{i + 1:02d} agrandie {a0} → {a1} px ({a0 / med:.2f} → {a1 / med:.2f} × médiane)', file=sys.stderr)
# Repères figés (V19.4) : le centre d'une province reste celui d'avant l'agrandissement (relu dans le JSON déjà publié de la
# carte, s'il existe et tombe dans la province) — durées de marche et sauvegardes inchangées.
def frozen_centers(path):
    try:
        with open(path, encoding='utf-8') as f:
            return {p['id']: p['center'] for p in json.load(f)['provinces']}
    except (OSError, ValueError, KeyError):
        return {}

# --- 4. Voisinages, polygones, repères --------------------------------------------------------------------------------
ids = [f'c{i + 1:02d}' for i in range(20)]
contact = np.zeros((20, 20), int)
for a, b in ((full[:, :-1], full[:, 1:]), (full[:-1, :], full[1:, :])):
    mm = (a >= 0) & (b >= 0) & (a != b)
    np.add.at(contact, (a[mm], b[mm]), 1)
contact = contact + contact.T
MIN_CONTACT = 30   # pixels de frontière commune (un simple coin ne fait pas un passage)
neighbors = {ids[i]: sorted(ids[j] for j in range(20) if contact[i, j] >= MIN_CONTACT) for i in range(20)}
dist_in = {}
out_provinces = []
FROZEN18 = frozen_centers('tools/carte/arken-v18-continent-carte.json')
sea_full = ~land
coast_full = cv2.dilate(sea_full.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land
for i in range(20):
    nid = ID_ORDER[i // 4]
    m = (full == i).astype(np.uint8)
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    poly = cv2.approxPolyDP(c, 1.6, True)[:, 0, :].tolist()
    dt = distance_transform_edt(m)
    cyx = np.unravel_index(np.argmax(dt), dt.shape)
    out_provinces.append({'id': ids[i], 'name': NATION_META[nid][5][i % 4], 'nation': nid, 'biome': NATION_META[nid][4],
                          'center': [int(cyx[1]), int(cyx[0])], 'landNeighbors': neighbors[ids[i]], 'polygon': poly,
                          'coastPixels': int((coast_full & (full == i)).sum()), 'area': int(m.sum())})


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


for p in out_provinces:   # V19.4 : repères figés
    old = FROZEN18.get(p['id'])
    if old and inside(old, p['polygon']):
        p['center'] = list(old)
for p in out_provinces:
    assert inside(p['center'], p['polygon']), p['id']
    for q in p['landNeighbors']:
        assert p['id'] in neighbors[q]

# Durées de marche : 20 jours × distance ÷ référence, bornées à 15-30 ; référence choisie pour une moyenne de 20 jours.
pairs = [(a['center'], b['center']) for a in out_provinces for b in out_provinces if b['id'] in a['landNeighbors'] and a['id'] < b['id']]
dists = np.array([math.dist(a, b) for a, b in pairs])
ref = min(range(150, 400), key=lambda r: abs(np.clip(20 * dists / r, 15, 30).mean() - 20))
nation_of = {p['id']: p['nation'] for p in out_provinces}
nat_nb = {nid: sorted({nation_of[q] for p in out_provinces if p['nation'] == nid for q in p['landNeighbors'] if nation_of[q] != nid}) for nid in ID_ORDER}
for nid in ID_ORDER:
    own = [p for p in out_provinces if p['nation'] == nid]
    print(f"{nid:12s} voisines {nat_nb[nid]} · aire {sum(p['area'] for p in own)} · côte de la capitale {own[0]['coastPixels']} · "
          f"frontières {sum(1 for p in own for q in p['landNeighbors'] if nation_of[q] != nid)}", file=sys.stderr)
print(f'référence des marches {ref} · moyenne {np.clip(20 * dists / ref, 15, 30).mean():.1f} j · {len(pairs)} frontières', file=sys.stderr)

capitals = {nid: ids[ID_ORDER.index(nid) * 4] for nid in ID_ORDER}
data = {
    'source': 'assets/carte-arken-v18-continent.jpg', 'imageSize': [W, H],
    'landDistanceReference': ref,
    'decor': DECOR,
    'nations': [{'id': nid, 'name': NATION_META[nid][0], 'short': NATION_META[nid][1], 'color': NATION_META[nid][2], 'crest': NATION_META[nid][3]} for nid in ID_ORDER],
    'capitals': capitals,
    'regions': [{'id': f'terres-{nid}', 'nation': nid, 'provinces': ids[ID_ORDER.index(nid) * 4:ID_ORDER.index(nid) * 4 + 4]} for nid in ID_ORDER],
    'provinces': [{k: v for k, v in p.items() if k not in ('area',)} for p in out_provinces],
}
with open('tools/carte/arken-v18-continent-carte.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
with open('src/map/arken-v18-continent-data.js', 'w', encoding='utf-8') as f:
    f.write('// FICHIER GÉNÉRÉ par tools/carte/continent-v18.py (V18.1 : le super-continent, fusion des « Terres inconnues »).\n')
    f.write('// Ne pas modifier à la main : modifier le script puis le relancer (python3 tools/carte/continent-v18.py).\n')
    f.write('// Coordonnées dans le repère de assets/carte-arken-v18-continent.jpg (1826 × 1900, même cadre que la carte des îles).\n')
    f.write('export const ARKEN_V18_CONTINENT_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')

# V19 (docs/V19-barbares-cahier-des-charges.md) : `--v19` produit la carte des Terres sauvages (tools/carte/sauvages-v19.py)
# à partir du découpage ci-dessus, sans toucher à l'image ni aux données de la V18.1 (parties commencées avant la V19).
if '--v19' in sys.argv:
    exec(compile(open('tools/carte/sauvages-v19.py', encoding='utf-8').read(), 'sauvages-v19.py', 'exec'))
    sys.exit(0)
# V19.1 (docs/V19.1-cahier-des-charges.md) : `--v191` produit l'anneau des Terres sauvages (tools/carte/sauvages-v191.py),
# sans toucher aux sorties de la V18.1 ni de la V19.
if '--v191' in sys.argv:
    exec(compile(open('tools/carte/sauvages-v191.py', encoding='utf-8').read(), 'sauvages-v191.py', 'exec'))
    sys.exit(0)

# --- 5. Image : même famille de rendu que les continents décoratifs (V17.13), teintes des biomes des îles ---------------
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


nation_masks = {nid: np.isin(full, range(ID_ORDER.index(nid) * 4, ID_ORDER.index(nid) * 4 + 4)).astype(float) for nid in ID_ORDER}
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
dist = distance_transform_edt(~land)
img = mix(img, (55, 140, 160), .55 * np.exp(-dist / 26))
img = mix(img, (190, 220, 212), .45 * np.exp(-dist / 4))

ramp = [(0.00, (205, 188, 136)), (0.04, (170, 168, 108)), (0.10, (122, 150, 76)), (0.26, (98, 136, 64)),
        (0.40, (116, 126, 74)), (0.52, (146, 130, 92)), (0.66, (128, 118, 106)), (0.80, (170, 168, 164)), (0.90, (232, 236, 238)), (1.00, (248, 250, 252))]
stops = np.array([s for s, _ in ramp])
cols = np.array([c for _, c in ramp], float)
t = np.clip(alt + fine * .02, 0, 1)
col = np.stack([np.interp(t, stops, cols[:, k]) for k in range(3)], -1)
lowland = np.clip(1 - np.abs(alt - .25) * 3.0, 0, 1)
blend = {nid: gaussian_filter(m, 18) for nid, m in nation_masks.items()}
moist = fbm(5, 6)
patch = np.clip(fbm(5, 30) * .5 + .5, 0, 1)
fo = blend['valmorne'] * lowland
col = mix(col, (52, 98, 44), .7 * fo * np.clip(.55 + .6 * patch, 0, 1))
col = mix(col, (36, 72, 34), .35 * fo * np.clip(fbm(3, 90) + .3, 0, 1))
sn = blend['oroel']
col = mix(col, (226, 233, 238), .7 * sn)
col = mix(col, (170, 184, 198), .45 * sn * np.clip(ridge * 1.8 + patch * .4 - .2, 0, 1))
col = mix(col, (96, 122, 104), .18 * sn * np.clip(-moist, 0, 1))
vo = blend['noireflamme']
col = mix(col, (118, 114, 110), .8 * vo * np.clip(.55 + patch, 0, 1))
col = mix(col, (122, 76, 58), .25 * vo * np.clip(moist, 0, 1))
col = mix(col, (86, 128, 62), .35 * vo * np.clip(-moist - .2, 0, 1))
pl = blend['aurel'] * lowland
col = mix(col, (136, 164, 78), .55 * pl)
col = mix(col, (196, 182, 108), .35 * pl * np.clip(patch - .3, 0, 1) * 1.6)
dr_ = blend['roc-epine']
col = mix(col, (204, 160, 96), .7 * dr_)
col = mix(col, (166, 112, 62), .35 * dr_ * np.clip(ridge * 1.6, 0, 1))
# Sommets enneigés (chaînes de montagnes du relief, décor ; aucune n'est infranchissable).
col = mix(col, (242, 245, 248), .55 * np.clip((alt - .72) * 4, 0, 1))
relief = gaussian_filter(alt, 1.6) * 300
gy, gx = np.gradient(relief)
col *= np.clip(1 + (-gx - gy) * .22, .78, 1.18)[..., None]
col += rng.normal(0, 2.5, col.shape)
coast = gaussian_filter(land.astype(float), .8)
img = img * (1 - coast[..., None]) + col * coast[..., None]

base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
over = Image.new('RGBA', (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(over)
for p in out_provinces:
    pts = [tuple(pt) for pt in p['polygon']] + [tuple(p['polygon'][0])]
    od.line(pts, fill=(246, 242, 228, 120), width=2, joint='curve')
base = Image.alpha_composite(base, over).convert('RGB')
arr = np.asarray(base, float)
sea_px = ~binary_closing(land, iterations=1)
arr[sea_px] = img[sea_px]
fade = np.clip(np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy)) / 50, 0, 1)[..., None]
arr = SEA_EDGE[None, None, :] * (1 - fade) + arr * fade
Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save('assets/carte-arken-v18-continent.jpg', quality=84, optimize=True, progressive=True)
print('assets/carte-arken-v18-continent.jpg', W, 'x', H, '·', len(out_provinces), 'provinces')
