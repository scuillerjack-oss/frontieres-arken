# V19 — Les Terres sauvages des Barbares (docs/V19-barbares-cahier-des-charges.md, demande de Jack du 12/12/2026).
#
# Ce fichier est exécuté par `python3 tools/carte/continent-v18.py --v19`, juste après le découpage du super-continent de la
# V18.1 (variables `full` et `land`, fonctions geo_partition, connected_fix, gfbm…) : le super-continent garde EXACTEMENT ses
# formes et ses 20 provinces (c01…c20, mêmes voisinages), réduit à l'échelle SCALE et calé au nord-ouest, l'ensemble centré dans le même cadre
# (1826 × 1900). Une grande terre sauvage le longe à l'est et au sud : 12 provinces b01…b12 (3 places fortes), un peu plus
# de la moitié du continent en surface, collée aux côtes d'Oroël, de Noireflamme, de Roc-Épine et de Valmorne.
#
# Sorties (déterministes) :
#   assets/carte-arken-v19-sauvage.jpg          (1826 × 1900)
#   tools/carte/arken-v19-continent-carte.json
#   src/map/arken-v19-continent-data.js          (module généré, ne pas modifier à la main)
# Les sorties de la V18.1 (carte des parties commencées avant la V19) ne sont PAS réécrites.

WILD_SHARE = .55                 # aire visée de la terre sauvage / aire du continent
SECTOR = (-58., 152.)            # angles (degrés, 0 = est, 90 = sud) des côtes longées par la terre sauvage
WILD_NAMES = ['Hurlevent', 'Crocsauvage', 'Haute-Lande', 'Combe-aux-Ours', 'Tertre-Noir', 'Ronceloup', 'Brumefange',
              'Pierre-Levée', 'Marais-Gris', 'Friche-Rouge', 'Val-des-Haches', 'Roc-Tonnerre']
WILD_META = {'id': 'barbares', 'name': 'Terres sauvages', 'people': 'les Barbares', 'color': '#6b5643', 'crest': 'axe'}
NB = 12

# --- 1. et 2. Le continent réduit et la terre sauvage qui le longe à l'est et au sud ------------------------------------
# Construits sur une grande toile, puis l'ensemble est centré dans le cadre : la plus grande échelle du continent qui tient
# dans le cadre (marges de mer de la V18.1) est retenue.
ys0, xs0 = np.nonzero(land)
crop = full[ys0.min():ys0.max() + 1, xs0.min():xs0.max() + 1]
PAD = 700
CH, CW = H + 2 * PAD, W + 2 * PAD


def build(scale_):
    small = cv2.resize((crop + 1).astype(np.uint8), None, fx=scale_, fy=scale_, interpolation=cv2.INTER_NEAREST).astype(int) - 1
    sh, sw = small.shape
    lab_ = np.full((CH, CW), -1)
    lab_[PAD:PAD + sh, PAD:PAD + sw] = small
    lc = lab_ >= 0
    l_, _ = label(lc)
    lc = binary_fill_holes(l_ == (np.argmax(np.bincount(l_.ravel())[1:]) + 1))
    lab_[~lc] = -1
    area = int(lc.sum())
    yy_, xx_ = np.mgrid[0:CH, 0:CW].astype(float)
    cyc, cxc = np.nonzero(lc)[0].mean(), np.nonzero(lc)[1].mean()
    ang_ = np.degrees(np.arctan2(yy_ - cyc, xx_ - cxc))
    lo, hi = SECTOR
    taper_ = np.sqrt(np.clip(np.minimum(ang_ - lo, hi - ang_) / 18., 0, 1))
    dist_ = distance_transform_edt(~lc)
    wob = cv2.resize(gfbm((CH // 4, CW // 4), 4, 3, 1912), (CW, CH), interpolation=cv2.INTER_LINEAR)
    fin = cv2.resize(gfbm((CH // 2, CW // 2), 3, 14, 1913), (CW, CH), interpolation=cv2.INTER_LINEAR)
    touch = cv2.dilate(lc.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)

    def wild_mask(D0):
        reach = D0 * taper_ * (1 + .22 * wob) + 14 * fin
        m = (~lc) & (dist_ < reach)
        m = gaussian_filter(m.astype(float), 3) > .5
        m &= ~lc
        lab_w, n_w = label(m)
        sizes = np.bincount(lab_w.ravel())
        best = max((k for k in range(1, n_w + 1) if (touch & (lab_w == k)).any()), key=lambda k: sizes[k])
        return binary_fill_holes((lab_w == best) | lc) & ~lc

    lo_d, hi_d = 50., 900.
    for _ in range(20):   # épaisseur réglée pour l'aire visée
        mid = (lo_d + hi_d) / 2
        if wild_mask(mid).sum() < WILD_SHARE * area:
            lo_d = mid
        else:
            hi_d = mid
    wl = wild_mask((lo_d + hi_d) / 2)
    return lab_, lc, wl, area, lo_d


for SCALE in np.arange(.86, .60, -.02):
    lab_big, lc_big, wild_big, area_c, thick = build(SCALE)
    yb, xb = np.nonzero(lc_big | wild_big)
    bw_, bh_ = xb.max() - xb.min() + 1, yb.max() - yb.min() + 1
    if bw_ <= W - 2 * MARGIN_X and bh_ <= H - MARGIN_TOP - MARGIN_BOTTOM:
        break
OX = (W - bw_) // 2 - xb.min()
OY = MARGIN_TOP + ((H - MARGIN_TOP - MARGIN_BOTTOM) - bh_) // 2 - yb.min()


def place(a, fill):
    out = np.full((H, W), fill, dtype=a.dtype)
    ys_, xs_ = np.nonzero(a != fill) if a.dtype != bool else np.nonzero(a)
    out[ys_ + OY, xs_ + OX] = a[ys_, xs_]
    return out


full19 = place(lab_big, -1)
land_c = full19 >= 0
wild = place(wild_big, False)
land19 = land_c | wild
yy, xx = np.mgrid[0:H, 0:W].astype(float)
cy_c, cx_c = np.nonzero(land_c)[0].mean(), np.nonzero(land_c)[1].mean()
print(f'V19 : échelle {SCALE:.2f}, continent {area_c} px, terre sauvage {int(wild.sum())} px ({wild.sum() / area_c:.2f}), épaisseur {thick:.0f}', file=sys.stderr)

# --- 3. Douze provinces sauvages -----------------------------------------------------------------------------------------
G = 2
gw_mask = wild[::G, ::G]
best_lab = None
for wseed in range(500, 560):
    lw, _ = geo_partition(gw_mask, NB, wseed, iters=10, noise_amp=1.2)
    lw = connected_fix(lw, gw_mask, NB)
    areas = np.bincount(lw[lw >= 0], minlength=NB)
    if areas.min() < .6 * areas.mean():
        continue
    best_lab = lw
    print(f'V19 : découpage sauvage, graine {wseed}, aires {areas.min()}–{areas.max()}', file=sys.stderr)
    break
lw_full = np.repeat(np.repeat(best_lab, G, 0), G, 1)[:H, :W]
holes = wild & (lw_full < 0)
if holes.any():
    _, (iy, ix) = distance_transform_edt(lw_full < 0, return_indices=True)
    lw_full[holes] = lw_full[iy[holes], ix[holes]]
lw_full[~wild] = -1
for _ in range(2):
    votes = np.stack([cv2.blur((lw_full == i).astype(np.float32), (7, 7)) for i in range(NB)])
    lw_full = np.where(wild, votes.argmax(0), -1)
lw_full = np.where(wild, connected_fix(np.where(wild, lw_full, -1).copy(), wild, NB), -1)
# Ordre b01…b12 : le long de la bande, du nord-est (Oroël) vers le sud-ouest (Valmorne).
cen = [np.argwhere(lw_full == i).mean(0) for i in range(NB)]
order = sorted(range(NB), key=lambda i: np.degrees(np.arctan2(cen[i][0] - cy_c, cen[i][1] - cx_c)))
labels32 = np.where(full19 >= 0, full19, -1)
for rank, i in enumerate(order):
    labels32[lw_full == i] = 20 + rank
labels32[~land19] = -1

# --- 4. Voisinages, polygones, repères -----------------------------------------------------------------------------------
N = 32
ids19 = [f'c{i + 1:02d}' for i in range(20)] + [f'b{i + 1:02d}' for i in range(NB)]
contact = np.zeros((N, N), int)
for a, b in ((labels32[:, :-1], labels32[:, 1:]), (labels32[:-1, :], labels32[1:, :])):
    mm = (a >= 0) & (b >= 0) & (a != b)
    np.add.at(contact, (a[mm], b[mm]), 1)
contact = contact + contact.T
MIN19 = 22   # pixels de frontière commune (30 à l'échelle 1 de la V18.1)
v18nb = {p['id']: list(p['landNeighbors']) for p in out_provinces}
# Entre provinces du continent : exactement les voisinages de la V18.1 (la réduction peut créer ou effacer un coin commun).
nb19 = {ids19[i]: sorted(set(ids19[j] for j in range(N) if contact[i, j] >= MIN19 and (i >= 20 or j >= 20))
                         | set(v18nb[ids19[i]] if i < 20 else [])) for i in range(N)}
sea19 = ~land19
coast19 = cv2.dilate(sea19.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & land19
dist_c = distance_transform_edt(~land_c)
prov19 = []
for i in range(N):
    m = (labels32 == i).astype(np.uint8)
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    poly = cv2.approxPolyDP(c, 1.6, True)[:, 0, :].tolist()
    dt = distance_transform_edt(m)
    cyx = np.unravel_index(np.argmax(dt), dt.shape)
    if i < 20:
        nid = ID_ORDER[i // 4]
        meta = {'name': NATION_META[nid][5][i % 4], 'nation': nid, 'biome': NATION_META[nid][4]}
    else:
        meta = {'name': WILD_NAMES[i - 20], 'nation': None, 'biome': 'wild', 'wild': True}
    prov19.append({'id': ids19[i], **meta, 'center': [int(cyx[1]), int(cyx[0])], 'landNeighbors': nb19[ids19[i]], 'polygon': poly,
                   'coastPixels': int((coast19 & (labels32 == i)).sum()), 'area': int(m.sum()),
                   'inland': float(dist_c[labels32 == i].mean()) if i >= 20 else 0.})
FROZEN_C = frozen_centers('tools/carte/arken-v19-continent-carte.json')   # V19.4 : repères figés (durées de marche inchangées)
for p in prov19:
    old = FROZEN_C.get(p['id'])
    if old and inside(old, p['polygon']):
        p['center'] = list(old)
for p in prov19:
    assert inside(p['center'], p['polygon']), p['id']
    for q in p['landNeighbors']:
        assert p['id'] in nb19[q]
# Les voisinages du continent sont ceux de la V18.1.
v18 = {p['id']: [q for q in p['landNeighbors']] for p in out_provinces}
for p in prov19[:20]:
    mine = [q for q in p['landNeighbors'] if q.startswith('c')]
    if mine != v18[p['id']]:
        print(f"V19 : ATTENTION voisinage changé {p['id']} : {v18[p['id']]} → {mine}", file=sys.stderr)
# Places fortes : les 3 provinces sauvages les plus éloignées du continent, pas voisines entre elles.
strong = []
for p in sorted(prov19[20:], key=lambda p: -p['inland']):
    if len(strong) < 3 and not any(q in p['landNeighbors'] for q in strong):
        strong.append(p['id'])
for p in prov19[20:]:
    p['stronghold'] = p['id'] in strong
    if p['stronghold']:
        p['name'] = {0: 'Hurlevent', 1: 'Tertre-Noir', 2: 'Roc-Tonnerre'}[strong.index(p['id'])]
names_used = [p['name'] for p in prov19[20:]]
spare = [n for n in WILD_NAMES if n not in names_used]
seen_n = set()
for p in prov19[20:]:
    if p['name'] in seen_n:
        p['name'] = spare.pop(0)
    seen_n.add(p['name'])

# Contrôles du cahier : au moins 4 nations touchent les Barbares ; aucune à plus de 2 provinces de la frontière.
nation19 = {p['id']: p['nation'] for p in prov19}
touching = sorted({nation19[q] for p in prov19[20:] for q in p['landNeighbors'] if nation19[q]})
hops = {}
for nid in ID_ORDER:
    start = [p['id'] for p in prov19 if p['nation'] == nid]
    frontier, seen_h, d = list(start), set(start), 0
    while frontier and not any(nation19[x] is None for x in frontier):
        nxt = [q for x in frontier for q in nb19[x] if q not in seen_h]
        seen_h |= set(nxt); frontier = nxt; d += 1
    hops[nid] = d
print(f'V19 : nations au contact des Barbares {touching} · distance (provinces) {hops} · places fortes {strong}', file=sys.stderr)
assert len(touching) >= 4 and max(hops.values()) <= 2

pairs19 = [(a['center'], b['center']) for a in prov19 for b in prov19 if b['id'] in a['landNeighbors'] and a['id'] < b['id']]
d19 = np.array([math.dist(a, b) for a, b in pairs19])
ref19 = min(range(100, 400), key=lambda r: abs(np.clip(20 * d19 / r, 15, 30).mean() - 20))
print(f'V19 : référence des marches {ref19} · moyenne {np.clip(20 * d19 / ref19, 15, 30).mean():.1f} j · {len(pairs19)} frontières', file=sys.stderr)

caps19 = {nid: ids19[ID_ORDER.index(nid) * 4] for nid in ID_ORDER}
data19 = {
    'source': 'assets/carte-arken-v19-sauvage.jpg', 'imageSize': [W, H], 'mapVersion': 19,
    'landDistanceReference': ref19, 'decor': DECOR,
    'nations': [{'id': nid, 'name': NATION_META[nid][0], 'short': NATION_META[nid][1], 'color': NATION_META[nid][2], 'crest': NATION_META[nid][3]} for nid in ID_ORDER],
    'wild': WILD_META,
    'capitals': caps19,
    'regions': [{'id': f'terres-{nid}', 'nation': nid, 'provinces': ids19[ID_ORDER.index(nid) * 4:ID_ORDER.index(nid) * 4 + 4]} for nid in ID_ORDER]
               + [{'id': 'terres-sauvages', 'nation': None, 'provinces': ids19[20:]}],
    'provinces': [{k: v for k, v in p.items() if k not in ('area', 'inland')} for p in prov19],
}
with open('tools/carte/arken-v19-continent-carte.json', 'w', encoding='utf-8') as f:
    json.dump(data19, f, ensure_ascii=False, separators=(',', ':'))
with open('src/map/arken-v19-continent-data.js', 'w', encoding='utf-8') as f:
    f.write('// FICHIER GÉNÉRÉ par tools/carte/continent-v18.py --v19 (tools/carte/sauvages-v19.py : V19, les Terres sauvages des Barbares).\n')
    f.write('// Ne pas modifier à la main : modifier le script puis le relancer (python3 tools/carte/continent-v18.py --v19).\n')
    f.write('// Coordonnées dans le repère de assets/carte-arken-v19-sauvage.jpg (1826 × 1900, même cadre que la carte des îles).\n')
    f.write('export const ARKEN_V19_CONTINENT_DATA = ' + json.dumps(data19, ensure_ascii=False, separators=(',', ':')) + ';\n')

# --- 5. Image : rendu de la V18.1 pour le continent, landes sombres brun-gris pour la terre sauvage ----------------------
rng19 = np.random.default_rng(20261213)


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


nmask = {nid: np.isin(labels32, range(ID_ORDER.index(nid) * 4, ID_ORDER.index(nid) * 4 + 4)).astype(float) for nid in ID_ORDER}
wmask = (labels32 >= 20).astype(float)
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
bw = gaussian_filter(wmask, 8)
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
col19 = mix19(col19, (88, 74, 60), .82 * bw)
col19 = mix19(col19, (58, 52, 44), .45 * bw * np.clip(patch19 * 1.3 - .2, 0, 1))
col19 = mix19(col19, (112, 100, 86), .35 * bw * np.clip(ridge19 * 1.8, 0, 1))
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
for p in prov19:
    pts = [tuple(pt) for pt in p['polygon']] + [tuple(p['polygon'][0])]
    od19.line(pts, fill=(246, 242, 228, 120), width=2, joint='curve')
base19 = Image.alpha_composite(base19, over19)
# Frontière barbare bien visible : un trait sombre épais, liseré clair, le long de la côte commune continent / terre sauvage.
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
Image.fromarray(np.clip(arr19, 0, 255).astype(np.uint8)).save('assets/carte-arken-v19-sauvage.jpg', quality=84, optimize=True, progressive=True)
print('assets/carte-arken-v19-sauvage.jpg', W, 'x', H, '·', len(prov19), 'provinces', file=sys.stderr)
