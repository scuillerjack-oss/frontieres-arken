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

## Réalisé
(à remplir)
