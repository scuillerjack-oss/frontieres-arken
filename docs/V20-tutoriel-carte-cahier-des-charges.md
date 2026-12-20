# V20 — Tutoriel jouable sur sa propre mini-carte

Demande de Jack (15/12/2026, 7 h 35) — retour reçu plusieurs fois des bêta-testeurs, **point faible n°1 du jeu** :
« 90 % des joueurs ne liront pas en entier. Le jeu est un peu complexe : si le joueur n'y comprend rien, il abandonne en
5 minutes. Il faut un tutoriel jouable et rejouable à n'importe quel moment, sur une mini-carte qui réunit les deux cartes.
Le tutoriel dit « cliquez ici » et **montre** : un point s'affiche, le joueur clique sur le point. Quand il faut aller
ailleurs, **la carte bouge toute seule** jusqu'au bon endroit. Il doit faire un peu tout ce qui est possible : déplacer des
troupes de A à B, recruter, construire, déclarer la guerre, faire une alliance, prendre la mer, faire des bateaux,
affronter les barbares… C'est presque le tutoriel qui joue. » Priorité : juste après les V19.2 et V19.3.

Base : le tutoriel V18.3 (4 chapitres, 23 étapes, contour vert `tuto-target`, sur la carte des îles) — on garde le moteur
d'étapes, les chapitres, la sauvegarde à part, la règle « pas de pub », et on le refait sur une carte dédiée.

## 1. La mini-carte du tutoriel
- Carte **dédiée** (`arken-tuto`), petite : ~10-12 provinces, générée par les outils de `tools/carte/` dans le style des
  vraies cartes. Elle réunit : une **partie continentale** (4-5 provinces du joueur + 1 voisin), **une bande barbare**,
  et **une petite île** de l'autre côté d'un bras de mer avec un port (alliance, convoi, navire de guerre).
- 3 nations seulement : le joueur, un voisin ennemi, un allié possible sur l'île. Caractères fixes, scriptés pour que
  chaque étape réussisse (pas de hasard qui fait échouer le joueur). Identifiants propres (`t01`…), jamais mélangés aux
  sauvegardes réelles.

## 2. Montrer au lieu d'expliquer
- **Point pulsant** (gros, visible, animé) posé exactement sur ce qu'il faut toucher : province, bouton, ligne d'une fenêtre.
  Le reste de l'écran est légèrement assombri ; seul l'élément visé est touchable (un toucher ailleurs ne casse rien).
- **La caméra bouge seule** : avant chaque étape, la carte glisse et zoome toute seule vers la cible (ex. de la province
  de départ à la province d'arrivée, puis vers le port, puis vers l'île). Le joueur ne cherche jamais.
- **Bulle d'une phrase** (≤ 15 mots) : quoi faire. Le « pourquoi » en une demi-phrase, ou au ✓ de réussite.
  Exemple : « Touchez Haut-Bois. » → ✓ « Voilà votre armée : elle protège la province. »
- Le temps n'avance que quand l'étape le demande (« regardez votre armée marcher ») et en accéléré.

## 3. Les chapitres (courts, chacun ~1 min, chacun jouable seul)
1. **Premiers pas** : toucher sa capitale · ▶ / ⏸ · lire or et vivres.
2. **Développer** : construire une ferme (vivres) · une banque (or) · recruter dans une autre province.
3. **Bouger** : déplacer des troupes de A à B · regrouper deux armées avec **Grouper** et un point de rendez-vous.
4. **La guerre** : déclarer la guerre / attaquer le voisin · regarder la bataille 
5. **Les Barbares** : la bande sauvage, ses terres fertiles, la prendre · on ne gagne pas tant qu'il reste des Barbares.
6. **La mer et les alliés** : proposer une alliance (Échanges : Oui/Non) · construire un navire · envoyer un convoi vers l'île.
- **Obligatoire au premier lancement : chapitres 1 à 4** (de quoi jouer une vraie partie). 5 et 6 proposés ensuite, et
  rappelés par une bulle la 1re fois que le joueur rencontre les Barbares ou la mer en vraie partie.
- Menu 🎓 Tutoriel (accueil et ⚙) : reprendre, ou rejouer n'importe quel chapitre à tout moment.
- Barre de progression simple « Chapitre 3/6 » ; écran de fin de chapitre (Continuer / Plus tard).

## 3 bis. Fonctions, pas détails (Jack, 15/12, 7 h 44)
- On apprend les **fonctions** du jeu et comment il marche ; pas les détails que le joueur découvre seul en jouant
  (ex. : des armées ennemies qui se croisent se battent — inutile de l'expliquer).
- Une info utile (durée d'une construction, durée d'un recrutement : 30 j, 60 j…) est **entourée en vert une seule fois**,
  au moment où le joueur fait l'action (ex. il touche Recruter → la durée est entourée), avec un petit bouton « Suivant ».
- Chapitres à ajuster en conséquence : le chapitre 4 n'enseigne pas les rencontres en chemin.

## 4. Règle permanente
**Chaque nouvelle règle du jeu passe par le tutoriel** (étape jouable ou bulle de vraie partie), jamais par un pavé de texte.
Les bulles contextuelles de vraie partie (V18.3 §3) restent, au même format : une phrase + le point sur l'élément concerné.

## 5. Contraintes
- Sauvegarde de tutoriel distincte (nouvelle version, `TUTO_VERSION` monte) ; la vraie partie n'est jamais touchée.
- Un joueur qui a fini l'ancien tutoriel n'est pas obligé de refaire le nouveau (« Tutoriel (nouveau) » sur l'accueil).
- Aucune pub, Premium ou 🎁 pendant le tutoriel. Lisible en paysage 915 × 412.
- Moteur : réutiliser le vrai moteur (pas de faux écrans), seuls le scénario et la carte sont propres au tutoriel.

## 6. Contrôles
Tests : chaque chapitre se joue de bout en bout avec le vrai moteur ; aucune bulle > 15 mots ; chaque étape a une cible
visible à l'écran après le mouvement de caméra. Parcours Playwright complet des 6 chapitres avec captures et une courte
vidéo/GIF du chapitre 3 (caméra qui bouge, point pulsant). Relecture indépendante. Version 20.0.0.

## Réalisé
- (en cours de rédaction — voir la fin du document)
