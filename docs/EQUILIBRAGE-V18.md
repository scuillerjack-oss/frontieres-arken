# Équilibrage V18 — batteries de parties avec un joueur simulé (12/12/2026, jeu V18.4)

## Résumé (à lire en premier)
1. 4 400 parties complètes jouées (joueur simulé + 4 IA), 0 plantage, 0 partie bloquée.
2. Joueur passif : il perd toujours. Le Conquérant gagne 34 à 39 % (cible de Jack : 30-35 %) — **mais le Traître gagne autant (38 à 47 %)**.
3. En Normal, un joueur qui joue gagne 29 à 56 % selon son style : ni toujours gagnant, ni toujours perdant. **Bon.**
4. **Le Facile n'est pas plus facile à gagner** : îles 42 % (Normal 46 %). Il protège le joueur (presque jamais éliminé) mais ne l'aide pas à finir premier.
5. Difficile : nettement plus dur (îles 28 %, super-continent 15 %). Peut-être trop dur sur le super-continent.
6. **Stratégie trop sûre : Oroël « fonceur » sur le super-continent** : 80 % de victoires en Normal, 65 % en Difficile, 100 % en Facile (les autres nations : 10 à 35 %).
7. Super-continent : Oroël est la meilleure nation de départ (54 %), Noireflamme et Aurel les pires (26-27 %).
8. Le bonus de position du super-continent change peu de choses (écarts dans le bruit de mesure), sauf pour Oroël qu'il renforce encore.
9. Coalitions contre le joueur dominant : rares sur les îles (3 à 17 %), plus fréquentes sur le super-continent (11 à 46 %) ; elles éclatent seules par une guerre interne dans 20 à 80 % des cas.
10. 8 parties sur 10 (hors fonceur) se terminent au chrono des 20 ans : la conquête totale est presque introuvable (0 à 7 %).

**Verdict franc** : le Normal est sain. Trois vrais défauts : le Facile ne fait pas gagner plus, Oroël fonceur sur le super-continent est trop sûr, et le Traître gagne autant que le Conquérant. Les coalitions existent mais ne mordent vraiment que sur le super-continent.

## Comment c'est mesuré
- Outil : `tools/v18/equilibrage.mjs` (vrai moteur, aucun réglage changé). Résultats bruts : `tools/v18/resultats-equilibrage-v18.json` et `tools/v18/resultats-equilibrage-v18-sans-bonus.json`.
- 2 cartes × 3 niveaux × 5 profils. **200 parties par case en Normal, 100 en Facile et Difficile** (au lieu de 200 : 2 cœurs, ~1 h 15 de calcul). Les 5 nations de départ à tour de rôle (40 ou 20 parties chacune).
- Profils de joueur simulé (il ne triche pas, mêmes ordres qu'un humain, décide tous les 3 à 5 jours) :
  - **passif** : ne fait rien ;
  - **bâtisseur** : construit et s'allie, puis attaque dès qu'il pèse 1,2 fois la plus forte IA (comme ta partie de ce matin) ;
  - **fonceur** : aucun bâtiment, tout en infanterie, attaque tout de suite (et s'allie) ;
  - **diplomate** : défensif, s'allie, ne frappe que les agresseurs ;
  - **opportuniste** : se défend, mais attaque dès que deux autres nations sont en guerre entre elles.
- « Gagne » = victoire totale, victoire en alliance, ou premier au chrono des 20 ans.
- Marge d'erreur : ±7 points sur 200 parties, ±10 sur 100, ±15 sur une nation seule (40 parties).
- Limite honnête : le joueur simulé joue « comme une IA Normale ». Un humain qui finit ses guerres (comme toi ce matin) gagne plus souvent et plus tôt.

## Victoires du joueur (%)

| Profil | Îles F | Îles N | Îles D | Continent F | Continent N | Continent D |
|---|---|---|---|---|---|---|
| passif | 0 | 0 | 0 | 0 | 0 | 0 |
| bâtisseur | 48 | 41 | 27 | 46 | 48 | 19 |
| fonceur | 29 | 45 | 35 | 62 | 29 | 14 |
| diplomate | 47 | 42 | 26 | 39 | 34 | 12 |
| opportuniste | 43 | 56 | 26 | 52 | 35 | 14 |
| **moyenne (hors passif)** | **42** | **46** | **28** | **50** | **36** | **15** |

Éliminé (%) : passif 74 à 93 ; bâtisseur 1-5 en Facile, 11-21 en Normal, 18-34 en Difficile ; fonceur 31 à 73 (tout ou rien).

## Durée
- Passif : éliminé en 5 ans (médiane), 8-9 ans en Facile.
- Bâtisseur, diplomate, opportuniste : la partie va au chrono (20 ans) ; le joueur domine vers 8-9 ans.
- Fonceur : fin en 5 à 9 ans ; ses victoires (en alliance surtout) en 8 à 11 ans en Normal, **2,9 ans en Facile sur le super-continent**.

## Qui gagne quand le joueur ne fait rien (Normal)

| Caractère | Îles | Continent |
|---|---|---|
| Conquérant | 39 % | 34 % |
| Traître | 38 % | 47 % |
| Bâtisseur | 12 % | 11 % |
| Héros | 11 % | 9 % |

Quand le joueur actif perd, c'est surtout le Traître ou le Conquérant contre le fonceur, le Héros ou le Bâtisseur contre les joueurs patients.

## Nation de départ (Normal, 4 profils actifs, 160 parties par nation)

| Nation | Îles | Continent |
|---|---|---|
| Valmorne | 44 % | 33 % |
| Roc-Épine | 50 % | 42 % |
| Noireflamme | 49 % | 27 % |
| Oroël | 36 % | **54 %** |
| Aurel | 50 % | 26 % |

Îles : Oroël un peu faible, le reste équilibré. Continent : gros écart (Oroël 2 fois plus que Noireflamme ou Aurel). Avec le fonceur : Oroël 80 %, Valmorne, Noireflamme et Aurel 10 %.

## Bonus de position du super-continent (mêmes parties, bonus retiré en mémoire, 100 parties)

| Profil | avec bonus | sans bonus |
|---|---|---|
| bâtisseur | 49 % | 44 % |
| fonceur | 30 % | 25 % |
| opportuniste | 37 % | 46 % |
| passif : Conquérant gagnant | 34 % | 45 % |

Effet faible et dans le bruit, sauf Oroël joueur (fonceur 75 % avec, 60 % sans). Aurel (le plus gros bonus, +10 % de recrutement) n'en profite pas visiblement : le recrutement en plus ne compense pas sa place.

## Coalitions contre le joueur dominant (Normal)

| | Îles bât. | Îles opport. | Cont. bât. | Cont. opport. | Cont. fonceur |
|---|---|---|---|---|---|
| Le joueur domine | 50 % | 68 % | 61 % | 54 % | 40 % |
| Coalition contre lui ensuite | 3 % | 17 % | 12 % | 37 % | 13 % |
| Elle éclate seule (guerre interne) | 33 % | 44 % | 20 % | 53 % | 80 % |
| Repoussé après avoir dominé | 2 % | 7 % | 14 % | 26 % | 48 % |
| Gagne quand il a dominé | 81 % | 81 % | 77 % | 65 % | 70 % |

(« Domine » = 40 % des provinces ou 1,5 fois la force de la plus forte IA. « Coalition » = au moins 2 IA alliées entre elles en guerre contre le joueur.)
Ta partie de ce matin (dominer → coalition → repoussé → elle se déchire → victoire) arrive surtout sur le super-continent ; sur les îles, une fois dominant, le joueur gagne 8 fois sur 10 presque sans résistance.

## Parties bloquées
Aucune : 0 erreur sur 4 400 parties. Mais 75 à 90 % des parties des joueurs patients finissent au chrono : la fin de partie manque de coup final.

## Propositions de réglages (rien n'a été changé — à toi de décider)
1. **Rendre le Facile vraiment plus facile à gagner** (priorité 1). Aujourd'hui il évite seulement de perdre. Proposition : or des IA **−15 %** en Facile (l'inverse du +15 % du Difficile ; nouveau réglage à créer si `aiGoldPct` n'accepte pas le négatif). Cible : 55-60 % de victoires en Facile. Normal et Difficile inchangés.
2. **Oroël sur le super-continent** : retirer son bonus de position (recrutement **+8 % → 0**). Attendu : Oroël fonceur ~60 %, Oroël en moyenne ~45 %. Touche tous les niveaux sur cette carte.
3. **Noireflamme et Aurel sur le super-continent** : remplacer le bonus de recrutement par de l'or — Aurel recrutement +10 % → **or +5 %**, Noireflamme **or +5 %** (aucun bonus aujourd'hui). Cible : les 5 nations entre 35 et 45 % en Normal.
4. **Traître un peu moins gagnant face au joueur passif** : aide piégée moins massive, `plantShare` **0,40 → 0,30**. Cible : Traître ~30 %, Conquérant 30-35 %. Touche tous les niveaux (c'est le caractère de l'IA).
5. **Coalitions sur les îles** (moins urgent) : former la coalition un peu plus tôt contre le joueur dominant, `coalition.formProvinces` **7 → 6** sur la carte des îles seulement. Cible : 15-25 % de coalitions quand le joueur domine (3 à 17 % aujourd'hui).

Chaque réglage retenu se revérifie avec `node tools/v18/equilibrage.mjs --plan=v18` (vider d’abord le dossier temporaire `arken-equilibrage` : l’outil reprend les morceaux déjà calculés).
