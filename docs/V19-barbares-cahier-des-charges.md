# V19 — Les barbares du super-continent

Demande de Jack (12/12/2026, 23 h) : « il manque quelque chose » au super-continent. Parmi ses idées (6e nation,
territoire barbare), Claude a recommandé les barbares ; Jack a validé et laisse Claude fixer les chiffres.
Constat du même soir : Jack gagne en Normal très vite (conquête totale en 4 ans de jeu, 15 min réelles) ; les barbares
doivent **rallonger un peu les parties sans frustrer**.

Base : V18.5 (nourriture : 1 ration/6 or, province 22 vivres/j, ferme +12/niveau, grenier 60 j).
Branche `v19-barbares`. **Carte du super-continent uniquement** : la carte des îles et le tutoriel ne changent pas.

## 1. La terre sauvage
- Une grande terre collée au super-continent, **12 provinces** (`b01` … `b12`, nouveaux identifiants ; `c01` … `c20`
  inchangés), soit un peu plus de la moitié du continent en surface. Nom : **« Terres sauvages »**, peuple : **les Barbares**.
- Placement : la terre longe le continent de façon à toucher **au moins 4 des 5 nations** ; aucune nation à plus de
  2 provinces de la frontière barbare. Si une nation est plus exposée ou plus éloignée, on compense avec le bonus de
  position existant (`RULES.mapPositionBonus`), réglé par la batterie.
- Généré par `tools/carte/continent-v18.py` (nouvelle image, même cadre 1826 × 1900, carte lisible au téléphone) ;
  couleur sombre brun-gris, emblème propre, frontières bien visibles.
- Les Barbares ne sont **pas une nation** : pas de diplomatie, pas d'alliance, pas de classement, pas de capitale à prendre.
  La victoire reste « tenir les 5 capitales » ; les Terres sauvages ne sont pas obligatoires.

## 2. Garnisons
> Chiffres de départ du cahier ; **valeurs finales (400 / 800) : voir « Réalisé » → « Règles »** plus bas (mise à jour V19.0.1).
- Chaque province barbare démarre avec **600 troupes** (fantassins et cavaliers), sauf **3 places fortes** à **1 200**.
  Repère : une nation démarre avec de quoi tenir, pas de quoi prendre une province barbare seule dans les 2 premières années.
- Elles **grossissent de 10 % par an** (plafond : ×2 la valeur de départ). Une province reprise par les Barbares repart à la moitié.
- Pas de forteresse à bombarder, pas de vision : les garnisons sont connues (« environ 600 ») sans ballon.
- Difficulté : garnisons ×0,7 en Facile, ×1 en Normal, ×1,2 en Difficile.
- **Aucun verrou arbitraire** : on peut attaquer quand on veut ; seule la force décide. Deux nations peuvent attaquer
  ensemble (point de rassemblement ⚑ et Grouper existants).

## 3. Récompense : des terres très fertiles
- Une province barbare conquise produit **3× la nourriture** d'une province normale (66 vivres/jour au lieu de 22) et
  accepte des fermes comme les autres. Or : moitié d'une province normale (terres sauvages, peu de commerce).
- C'est le trésor de cette carte, comme la super banque de l'île mystérieuse sur les îles : nourrir une grande armée.

## 4. Les invasions barbares
> Chiffres de départ du cahier ; **valeurs finales (cible ≥ 1,35 × la 2e, horde 40 % — Facile 25, Difficile 50) :
> voir « Réalisé » → « Règles »** plus bas (mise à jour V19.0.1).
- **Première invasion pas avant la 3e année**, puis une tous les **2 à 3 ans** (tirage dans la graine de la partie).
- Cible : **uniquement la nation la plus puissante** au classement (joueur compris), **et seulement si elle domine** :
  score ≥ 1,25 × celui de la deuxième. Si personne ne domine, l'invasion est reportée d'un an.
- Taille : **50 % de l'armée de la cible** (Facile 35 %, Difficile 60 %), minimum 400 troupes.
- Préavis : **30 jours avant**, notification « 🪓 Les Barbares se rassemblent contre … » (visible par tous) et entrée au Journal.
  Pour le joueur ciblé : pause automatique courte avec le message, comme « troupes détectées ».
- L'invasion part de la province barbare la plus proche (ou, si la cible n'a plus de frontière avec les Barbares, entre par
  la province frontalière de la cible la plus exposée) et attaque la province la plus proche, puis la suivante, jusqu'à
  être battue ou à **1 an** de campagne ; ensuite les survivants rentrent. Une province prise par une invasion devient barbare.
- Toutes les nations restent libres d'aider la cible ou d'en profiter : c'est le moment des alliances de circonstance.

## 5. Les IA
- Elles attaquent les Barbares seulement avec une armée ≥ **1,5 × la garnison**, sans guerre dangereuse en cours.
- Bâtisseur : les terres fertiles l'intéressent en priorité. Conquérant : préfère les nations, mais ne refuse pas une
  province barbare facile. Héros : aide volontiers une nation visée par une invasion. Traître : en profite.
- Une IA visée par une invasion se défend (rapatrie des troupes) comme pour une attaque de nation.

## 6. Interface
- Aide « ? » : nouvelle fiche « Les Barbares ». Bulle contextuelle (2 premières parties) la 1re fois qu'on touche une
  province barbare et au 1er préavis d'invasion.
- Fiche d'une province barbare : garnison, « Terres fertiles : 66 vivres/jour », bouton Attaquer / Grouper.
- Les messages restent au format V18.4 (petite notification à droite, détail au Journal).

## 7. Sauvegardes
- Une partie super-continent commencée avant la V19 continue **sans** Barbares (marqueur de version de carte) ; seules les
  nouvelles parties les ont. Clé de sauvegarde et identifiants existants inchangés.

## 8. Objectifs mesurés (batterie : joueur simulé + 4 IA, super-continent, 3 difficultés)
- Taux de victoire du joueur par profil : pas plus de ±10 points d'écart avec la V18.5 (le jeu ne doit pas devenir dur).
- Profil « bâtisseur puis offensif » / « opportuniste » en Normal : victoire plus tardive en moyenne (+20 à 40 % de durée).
- Invasions : touchent bien la nation dominante dans ≥ 90 % des cas ; la cible perd en moyenne 1 à 3 provinces, rarement plus de 4.
- Les IA ne se suicident pas sur les garnisons (moins de 5 % des attaques barbares perdues à plat).
- Au moins une province barbare prise dans ≥ 50 % des parties qui durent plus de 6 ans.
- Aucune partie bloquée.
Si un objectif n'est pas atteint, l'équipe ajuste les chiffres ci-dessus et note les valeurs finales dans « Réalisé ».

## 9. Contrôles avant fusion
`npm test` vert (tests : garnisons, croissance, fertilité, cible d'invasion, préavis, report, sauvegardes anciennes),
parcours Chrome mobile 915 × 412 (nouvelle partie super-continent, carte lisible, fiche barbare, invasion forcée par un
réglage de test), relecture indépendante, version 19.0.0.

## Réalisé (13/12/2026)

### La carte (`tools/carte/continent-v18.py --v19` → `tools/carte/sauvages-v19.py`)
- Le super-continent de la V18.1 est gardé **au pixel près** (mêmes formes, mêmes provinces c01…c20, **mêmes voisinages**
  entre elles), réduit à l'échelle 0,84 et calé au nord-ouest du même cadre 1826 × 1900. Une terre sauvage le longe à
  **l'est et au sud** (bande d'épaisseur variable, collée aux côtes) : **12 provinces b01…b12**, aire = **0,55 × le continent**.
- Au contact des Barbares : **Oroël, Noireflamme, Roc-Épine, Valmorne** (4 nations) ; Solmara, au nord, est à 2 provinces de la
  frontière (passe par une voisine). Places fortes : **b03 Roc-Tonnerre, b05 Tertre-Noir, b08 Haute-Lande** (les plus éloignées du
  continent, non voisines entre elles). Marche moyenne entre voisines : **20 jours** (référence 264).
- Image `assets/carte-arken-v19-sauvage.jpg` : landes sombres brun-gris (bois noirs, rocs, sans neige), trait sombre épais le
  long de la frontière barbare. Données : `src/map/arken-v19-continent-data.js` (généré), module `src/map/arken-v19-continent.js`.
  Les fichiers de la V18.1 (image, données) ne sont **pas** réécrits (vérifié par md5).
- Sur la carte : provinces barbares brunes, pastille « ≈400 » (effectif arrondi, toujours connu), bannière 🪓 sur les places
  fortes, grand nom **« TERRES SAUVAGES »** répété sur 3 tronçons de la bande (sinon il tombait au milieu du continent).
  Lisible au téléphone en paysage 915 × 412 (captures ci-dessous).

### Sauvegardes et cartes
- Même identifiant de carte `arken-v18-continent` ; marqueur **`state.mapVersion = 19`** dans les nouvelles parties.
  `mapOfState` : avec le marqueur → carte des Terres sauvages ; sans (partie commencée avant la V19) → carte de la V18.1,
  **sans Barbares** (vérifié : sauvegarde V18.0 reprise, 20 provinces, ancienne image, 800 jours joués sans aucun Barbare).
  `newGameMap` : carte des nouvelles parties. Clé de sauvegarde et identifiants inchangés ; îles et tutoriel inchangés.

### Règles (`RULES.realtime.barbarians`, `src/domain/barbarians.js`, `src/domain/realtime/invasions.js`)
| Réglage | Cahier | **Final** | Pourquoi |
|---|---|---|---|
| Garnison | 600 | **400** (360 fantassins, 40 cavaliers) | à 600, aucune IA n'atteignait 1,5 × la garnison (0 prise sur 6 parties d'essai) |
| Places fortes | 1 200 | **800** | même proportion (× 2) |
| Croissance | +10 %/an, plafond × 2 | **idem** (tous les 365 jours) | |
| Province reprise par une invasion | moitié | **idem** (200) | |
| Difficulté des garnisons | × 0,7 / 1 / 1,2 | **idem** | |
| Fertilité | 3 × vivres, ½ or | **idem** : 66 vivres / jour, +2 or / tour (au lieu de 4), fermes comme ailleurs | |
| 1re invasion | pas avant la 3e année | **idem** (jour 731 à 1 095, tiré à la graine) ; puis tous les 2 à 3 ans | |
| Cible | 1re si ≥ 1,25 × la 2e | **≥ 1,35 × la 2e** | à 1,25, le profil « bâtisseur » perdait 12 à 17 points de victoires |
| Taille | 50 % (Facile 35, Difficile 60), min. 400 | **40 % (Facile 25, Difficile 50)**, min. 400 | idem |
| Préavis / campagne | 30 jours / 1 an | **idem** | |

- La horde n'est pas une nation : elle n'est dans aucune guerre, aucun traité, aucun classement ; ses assauts réutilisent le
  combat d'une bataille (3 assauts tous les 3 jours, forteresse, alliés stationnés qui défendent, famine du défenseur).
  Entrée : la frontière barbare la plus courte ; sans frontière commune, par la province de la cible la plus exposée.
  Province prise → barbare (moitié de la garnison, prise sur la horde), chantiers remboursés, pas de pillage ; puis la province
  voisine la plus proche ; repoussée, anéantie ou au bout d'un an : les survivants rentrent à la province barbare la plus proche.
- Une armée qui marchait vers une province devenue barbare pendant le trajet (renfort, aide ou attaque contre une nation) fait
  demi-tour au lieu de se jeter sur la garnison.
- Tout le hasard passe par la graine (`chance`, sans consommer `randomCounter`) : mêmes invasions pour une même graine (test).

### IA (`src/domain/engine/ai-barbarians.js`)
- Attaque une province barbare voisine seulement si la simulation du combat la prend contre 1,5 × la garnison **et** si l'armée
  envoyée vaut au moins 1,5 × la garnison ; jamais affamée ; jamais pendant une guerre dangereuse (voisin en guerre qui pèse
  ≥ 0,7 × sa force). Bâtisseur : avant ses autres attaques, et il rassemble son armée face aux Barbares quand il n'a pas
  d'ennemi. Conquérant : seulement une province « facile » (2 × la garnison) et s'il n'a rien lancé d'autre. Héros allié de la
  nation envahie : envoie 30 % de ses troupes voisines défendre la province visée. Traître voisin (non allié) : déclare la guerre
  à la nation envahie pendant la campagne. La cible se défend comme contre une armée (la horde compte comme menace dès le préavis).
- Mesure qui a imposé ces garde-fous : 13,8 % d'attaques barbares perdues (armées affamées, ou envoyées sous 1,5 × la garnison
  par la seule simulation) et des nations éliminées après avoir vidé leur intérieur vers la frontière barbare (Noireflamme
  joueur bâtisseur : 8 éliminations sur 8) → rassemblement réservé au Bâtisseur.

### Interface
- Menu : « …et les Terres sauvages des Barbares à l'est et au sud. » Introduction : une phrase sur les Terres sauvages.
- Fiche d'une province barbare : garnison « environ 400 guerriers », croissance, terres fertiles (66 vivres/jour, ½ or),
  « ⚔ Attaquer » (depuis votre province voisine la mieux fournie, choix des troupes habituel) et « ＋ Grouper ».
  Province sauvage conquise : puce « Terres fertiles » et revenu affiché à moitié.
- Horde 🪓 sur la carte (effectif, en marche ou au siège ; touchée : où elle va), 🪓 sur la province annoncée au préavis.
- Notifications au format V18.4 (une ligne, message entier au Journal) : préavis et invasion pour tous ; siège, assauts, prises
  et fin de campagne pour la nation visée ; tout est au Journal (public). Préavis contre le joueur : **pause automatique** avec le
  message et « Voir la province ».
- Aide « ? » : fiche « Les Barbares » ; bulles (2 premières parties) « Les Barbares » (1re province barbare touchée) et
  « Invasion barbare » (1er préavis).

### Batteries (`tools/v19/barbares.mjs`, joueur simulé + 4 IA ; référence « avant » = carte de la V18.1 sans Barbares, mêmes graines)
Résultats bruts : `tools/v19/resultats-*.json`. Bruit : ± 15 points à 40 parties, ± 17 à 30.

| Case | Victoires joueur avant → après | Éliminé avant → après | Invasions / partie | Cible = 1re | Provinces perdues (moy.) / > 4 | IA : attaques barbares perdues | ≥ 1 prise (parties > 6 ans) |
|---|---|---|---|---|---|---|---|
| Normal batisseur | 45 → **40** % (30 p.) | 25 → 20 % | 2.13 | 100 % | 1.75 / 3.1 % | 6.7 % (15) | 48.1 % (27 p.) |
| Normal opportuniste | 42.5 → **27.5** % (40 p.) | 35 → 42.5 % | 1.85 | 98.6 % | 1.73 / 1.4 % | 0 % (25) | 67.7 % (31 p.) |
| Normal fonceur | 25 → **20** % (40 p.) | 57.5 → 67.5 % | 1.02 | 100 % | 2.1 / 0 % | 0 % (13) | 38.9 % (18 p.) |
| Normal passif | 0 → **0** % (40 p.) | 95 → 82.5 % | 0.68 | 100 % | 1.7 / 0 % | 0 % (18) | 38.5 % (13 p.) |
| Facile batisseur | 30 → **23.3** % (30 p.) | 3.3 → 0 % | 1.57 | 100 % | 1.15 / 0 % | 0 % (32) | 63.3 % (30 p.) |
| Facile opportuniste ¹ | 30 → **36.7** % (30 p.) | 6.7 → 3.3 % | 2.47 | 100 % | 1.54 / 0 % | 0 % (39) | 63.3 % (30 p.) |
| Facile fonceur ¹ | 60 → **50** % (30 p.) | 40 → 46.7 % | 0.73 | 95.5 % | 2.5 / 4.5 % | 0 % (17) | 54.5 % (11 p.) |
| Difficile batisseur | 26.7 → **16.7** % (30 p.) | 56.7 → 63.3 % | 1.53 | 100 % | 1.93 / 0 % | 0 % (14) | 44.8 % (29 p.) |
| Difficile opportuniste ¹ | 10 → **13.3** % (30 p.) | 70 → 56.7 % | 1.77 | 100 % | 1.96 / 3.8 % | 0 % (24) | 50 % (22 p.) |
| Difficile fonceur ¹ | 26.7 → **16.7** % (30 p.) | 70 → 70 % | 1.13 | 91.2 % | 2.12 / 3 % | 0 % (17) | 63.6 % (11 p.) |

¹ mesuré avec les premiers réglages (cible ≥ 1,25 × la 2e, horde 35 / 50 / 60 %) ; les autres cases avec les réglages finaux.
Avant le réglage final, « bâtisseur » perdait 15 à 17 points en Facile et en Difficile (13,3 et 10 % au lieu de 30 et 26,7) et
12,5 en Normal : c'est ce qui a fait monter le seuil de domination à 1,35 et baisser la horde.

Lecture, objectif par objectif :
- **Taux de victoire (± 10 points)** : tenu pour bâtisseur (− 5 / − 7 / − 10), fonceur (− 5 / − 10 / − 10) et passif ;
  **opportuniste en Normal : − 15 points** (27,5 % contre 42,5 %), même chiffre avant et après l'adoucissement des invasions :
  ce ne sont pas les invasions (le joueur visé gagne plus souvent que le joueur jamais visé : c'est la nation qui domine), mais
  la **fin des victoires par conquête totale** (4 sur 40 avant, 0 après : une capitale tombée aux Barbares ou des garnisons
  barbares sur la route allongent la conquête) ; les parties vont au chrono, où il finit 2e. C'est la limite principale :
  à juger par Jack en bêta.
- **Parties plus longues (+ 20 à 40 %)** : non mesurable directement avec ces profils simulés (bâtisseur et opportuniste gagnent
  presque toujours au chrono, à 20 ans, avant comme après). Signe mesuré : les victoires par conquête totale disparaissent presque
  (Normal, tous profils : victoire « 5 capitales » 12 fois sur 160 avant, 1 fois sur 150 après, plus 3 victoires « dernière nation en vie ») ; le fonceur (le plus proche de la partie de Jack) gagne par conquête
  totale 1 fois sur 40 au lieu de 7.
- **Invasions** : la cible est la 1re au classement dans 91 à 100 % des cas (la nation peut perdre la tête pendant le préavis) ;
  elle perd **1,2 à 2,5 provinces** en moyenne, plus de 4 dans 0 à 4,5 % des invasions. ✔
- **IA sur les garnisons** : 0 à 6,7 % d'attaques barbares perdues (1 attaque perdue sur 15 dans la seule case au-dessus de 5 %),
  0 % ailleurs ; avant les garde-fous : 13,8 %. ✔ (presque partout)
- **≥ 1 province barbare prise dans ≥ 50 % des parties de plus de 6 ans** : 45 à 68 % pour les profils qui jouent longtemps ;
  39 % pour fonceur et passif en Normal (peu de parties > 6 ans : 13 à 18). Proche de l'objectif.
- **Aucune partie bloquée** : 0 erreur sur ~900 parties. ✔

### Tests (`tests/v19-barbares.test.js`, 18 tests)
Carte (valide, c01…c20 et voisinages inchangés, 12 provinces sauvages, 3 places fortes, placement, surface, durées) ; registre
des cartes et marqueur de version ; garnisons et niveaux ; îles sans Barbares ; croissance et plafond ; fertilité et or ; vision
et pastilles ; cible et report ; préavis public et menace pour l'IA ; prise, poursuite, retour ; invasion repoussée ;
déterminisme et sauvegarde relue en pleine invasion ; ancienne sauvegarde sans Barbares ; IA (1,5 ×, guerre dangereuse,
Conquérant) ; demi-tour d'une armée ; textes, aide, bulles, fiche, horde ; modules purs et en cache hors ligne. Version 19.0.0.
`npm test` : 1 182 tests, 0 échec.

### Vérifié dans Chrome mobile simulé (Playwright, paysage 915 × 412, tactile, échelle 2, `dist/` sous `/frontieres-arken/`)
Menu (texte des Terres sauvages) ; nouvelle partie Roc-Épine sur le super-continent : nouvelle image, 32 provinces, 12 barbares,
« TERRES SAUVAGES » ×3, pastilles « ≈400 / ≈800 », bannières 🪓 ; dézoom complet lisible ; fiche barbare (garnison, fertilité,
« ⚔ Attaquer » → fenêtre de choix des troupes, « ＋ Grouper ») ; invasion forcée (Roc-Épine rendue dominante, préavis réglé à
1 jour) : pause automatique et message, « Voir la province », horde 🪓 en marche puis au siège de Faucongris après la prise de
Pierre-Haute ; sauvegarde V18.0 reprise sur l'ancienne carte, sans Barbares. Aucune erreur de script (seulement
`/favicon.ico` absent du serveur local). Captures : `docs/assets/v19-menu-915x412.jpg`, `v19-depart-915x412.jpg`,
`v19-dezoom-915x412.jpg`, `v19-fiche-barbare-915x412.jpg`, `v19-attaque-915x412.jpg`, `v19-preavis-915x412.jpg`,
`v19-horde-915x412.jpg`, `v19-ancienne-sauvegarde-915x412.jpg`.

### À faire tester par Jack
- Une partie complète en Normal sur le super-continent : les Barbares rallongent-ils la partie sans frustrer ? Combien de
  provinces la 1re invasion vous prend-elle (visée : 1 à 3) ? Le préavis de 30 jours suffit-il pour renforcer ?
- Prendre une terre sauvage (≈400 guerriers au départ) : à quel moment devient-ce possible, et les 66 vivres / jour se sentent-ils ?
- Lisibilité au téléphone : provinces brunes, « TERRES SAUVAGES », pastilles « ≈400 », horde 🪓.
