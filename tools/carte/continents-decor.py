# V17.13 — Continents décoratifs (retour de bêta de Jack du 30/11/2026) :
# « Quand on dézoome complètement, sur le côté droit et le côté gauche il y a du vide et c'est pas joli : fabriquer des
#   continents qui pour l'instant ne sont pas accessibles, juste pour rendre ça plus esthétique. Un jour, une mise à jour
#   les rendra accessibles. »
#
# Génère assets/continents-decor.jpg : la bande d'océan qui sépare deux répétitions du monde (WRAP_OCEAN = 2,25 largeurs de
# carte, src/presentation/map-am3-view.js), avec deux grands continents dans la brume. Image à 60 % de la résolution de la
# carte (affichée à l'échelle de la carte par le SVG) ; bords fondus vers le bleu des bords de la carte (#114464).
# Déterministe (graine fixe) : relancer le script redonne exactement la même image.
#   python3 tools/carte/continents-decor.py
#
# V18.1 : le super-continent est fait des deux grands continents de cette image, fusionnés (tools/carte/continent-v18.py
# relit ce script jusqu'au masque des terres). Pour ne pas voir deux fois la même forme, la carte du super-continent a sa
# propre bande décorative, d'autres formes avec le même rendu :
#   python3 tools/carte/continents-decor.py --variante=continent   → assets/continents-decor-continent.jpg
# Sans option, l'image de la carte des îles est inchangée (même graine, même code : octets identiques).
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates

MAP_W, MAP_H, OCEAN = 1826, 1900, 2.25
SCALE = 0.6
W, H = round(MAP_W * OCEAN * SCALE), round(MAP_H * SCALE)
VARIANT = 'continent' if '--variante=continent' in sys.argv else None
rng = np.random.default_rng(20261209 if VARIANT else 20261130)
SEA_EDGE = np.array([17, 68, 100], float)
SEA_MID = np.array([28, 92, 126], float)


def fbm(octaves=7, base=6, persistence=.55):
    """Bruit fractal d'écart type 1 ; `base` = nombre de cellules sur la largeur à la 1re octave."""
    out = np.zeros((H, W))
    amp = 1.0
    for o in range(octaves):
        n = base * 2 ** o
        g = rng.standard_normal((max(2, int(n * H / W)) + 3, n + 3))
        ys = np.linspace(1, g.shape[0] - 2, H)
        xs = np.linspace(1, g.shape[1] - 2, W)
        yy, xx = np.meshgrid(ys, xs, indexing='ij')
        out += amp * map_coordinates(g, [yy, xx], order=3, mode='reflect')
        amp *= persistence
    return (out - out.mean()) / out.std()


def mix(a, color, k):
    return a * (1 - k[..., None]) + np.array(color, float)[None, None, :] * k[..., None]


yy, xx = np.mgrid[0:H, 0:W].astype(float)
# Domaine déformé : contours de côte irréguliers (deux échelles).
X = xx + fbm(5, 4) * 55 + fbm(4, 16) * 14
Y = yy + fbm(5, 4) * 55 + fbm(4, 16) * 14


def blob(cx, cy, rx, ry, angle=0.0):
    c, s = np.cos(angle), np.sin(angle)
    dx, dy = (X - cx * W), (Y - cy * H)
    u, v = (dx * c + dy * s) / (rx * W), (-dx * s + dy * c) / (ry * H)
    return 1 - np.sqrt(u * u + v * v)


# Deux continents (un grand à gauche de la bande, un plus allongé à droite) et quelques îles. Marges d'océan sur les bords
# (jamais collés aux îles des nations), plus de place en haut et en bas pour les barres d'interface.
if VARIANT:
    # V18.1 (carte du super-continent) : trois terres plus petites que le continent jouable, autrement disposées, et des îlots.
    shape = np.maximum.reduce([blob(.20, .36, .09, .20, .7), blob(.27, .60, .06, .12, -.4), blob(.14, .74, .04, .08, .3),
                               blob(.55, .62, .08, .21, -.9), blob(.62, .40, .05, .10, .4),
                               blob(.83, .34, .07, .17, .2), blob(.80, .66, .05, .09, -.6),
                               blob(.42, .20, .02, .04), blob(.40, .84, .025, .05), blob(.93, .82, .016, .035), blob(.07, .16, .018, .035),
                               blob(.70, .86, .012, .03)])
else:
    shape = np.maximum.reduce([blob(.26, .52, .15, .33, .25), blob(.18, .30, .08, .15, -.5), blob(.33, .72, .08, .14, .7),
                               blob(.36, .36, .06, .12, .2),
                               blob(.71, .44, .13, .30, -.35), blob(.79, .67, .07, .14, .3), blob(.63, .26, .06, .12, .9),
                               blob(.50, .16, .02, .045), blob(.46, .85, .025, .05), blob(.91, .24, .016, .035), blob(.09, .80, .018, .035),
                               blob(.55, .70, .012, .03)])
height0 = shape + fbm(7, 5) * .17 + fbm(4, 40) * .025
edge = np.minimum(np.minimum(xx, W - 1 - xx) / (W * .07), np.minimum(yy, H - 1 - yy) / (H * .07))
height0 -= np.clip(1 - edge, 0, 1) * 1.5   # pas de terre près des bords de la bande
land = height0 > 0
# Altitude : monte doucement vers l'intérieur ; chaînes de montagnes étroites (bruit « en crêtes ») ; détail fin.
inland = 1 - np.exp(-distance_transform_edt(land) / 55)
ridge = gaussian_filter(np.clip((1 - np.abs(fbm(6, 5)) / 1.4 - .5) / .5, 0, 1) ** 1.7, 2.5)
hills = fbm(6, 14) * .5 + .5
fine = fbm(3, 120)
alt = np.where(land, np.clip(inland * (.18 + .22 * hills + .9 * ridge * inland) + fine * .015, 0, 1), 0)

# --- Océan : bleu des bords, un peu plus clair au milieu, haut-fond clair le long des côtes. --------------------------
fx = np.minimum(xx, W - 1 - xx) / (W / 2)
fy = np.minimum(yy, H - 1 - yy) / (H / 2)
mid = np.clip(np.minimum(fx * 2.2, fy * 1.6), 0, 1) ** 1.3
img = SEA_EDGE[None, None, :] * (1 - mid[..., None]) + SEA_MID[None, None, :] * mid[..., None]
img += fbm(4, 4)[..., None] * 2.5
dist = distance_transform_edt(~land) / SCALE
img = mix(img, (55, 140, 160), .6 * np.exp(-dist / 30))
img = mix(img, (190, 220, 212), .4 * np.exp(-dist / 4))

# --- Terre : sable, plaines, forêts, collines, montagnes, neige ; relief ombré ; brume légère. ------------------------
moist = fbm(5, 6)
ramp = [(0.00, (205, 188, 136)), (0.04, (170, 168, 108)), (0.10, (122, 150, 76)), (0.26, (92, 132, 62)),
        (0.40, (112, 124, 72)), (0.52, (146, 130, 92)), (0.66, (128, 118, 106)), (0.80, (170, 168, 164)), (0.90, (232, 236, 238)), (1.00, (248, 250, 252))]
stops = np.array([s for s, _ in ramp])
cols = np.array([c for _, c in ramp], float)
t = np.clip(alt + fine * .02, 0, 1)
col = np.stack([np.interp(t, stops, cols[:, k]) for k in range(3)], -1)
lowland = np.clip(1 - np.abs(alt - .25) * 3.5, 0, 1)
forest = np.clip(moist * 1.0 + fbm(5, 30) * .35 - .15, 0, 1) * lowland
col = mix(col, (52, 92, 46), .65 * forest)
col = mix(col, (40, 74, 38), .35 * forest * np.clip(fbm(3, 90) + .3, 0, 1))  # bosquets
dry = np.clip(-moist * 1.2 - .4, 0, 1) * lowland
col = mix(col, (190, 160, 100), .55 * dry)
relief = gaussian_filter(alt, 1.6) * 300
gy, gx = np.gradient(relief)
col *= np.clip(1 + (-gx - gy) * .4, .65, 1.3)[..., None]
col += rng.normal(0, 3.5, col.shape)
col = mix(col, (150, 178, 192), .2 + .14 * np.clip(fbm(4, 3) * .5 + .5, 0, 1))  # terres lointaines, dans la brume
coast = gaussian_filter(land.astype(float), .8)
img = img * (1 - coast[..., None]) + col * coast[..., None]

# --- Bords : fondu exact vers le bleu des bords de la carte. ------------------------------------------------------------
fade = np.clip(np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy)) / 40, 0, 1)[..., None]
img = SEA_EDGE[None, None, :] * (1 - fade) + img * fade
OUT = 'assets/continents-decor-continent.jpg' if VARIANT else 'assets/continents-decor.jpg'
Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(OUT, quality=82, optimize=True, progressive=True)
print(OUT, W, 'x', H)
