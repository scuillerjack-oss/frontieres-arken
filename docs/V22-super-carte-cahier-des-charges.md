# V22 — La super-carte

Branche `v22-super-carte`, version **22.0.0** (intègre main : V20 tutoriel, PR #82). Une **3e carte** au menu « Nouvelle partie » ;
les îles et le super-continent ne changent pas (aucune carte supprimée, anciennes parties inchangées).

## Décisions de Jack (21/12/2026)
- 5 nations (mêmes identifiants, mêmes caractères), **plus de provinces par nation (7)** et des **provinces plus grandes**
  (lisibilité : seuils tactiles de la V19.4 respectés largement).
- Visuellement **clair et propre**, pas de fouillis. « **Tout continent visible est exploitable** » : aucune terre décorative.
- Un continent principal avec la **ceinture barbare** (6e « dirigeant » muet, règles V19.1 / V19.6 inchangées) + une **partie
  maritime bien pensée** (mer, ports, îles exploitables, convois et navires utiles, routes cohérentes avec les distances).
- L'**île mystérieuse** plus grande (2 ou 3 provinces), peuplée d'un **7e « dirigeant » muet** : ils n'envahissent jamais personne,
  pas de diplomatie, mais soldats, banques et forteresses ; faibles au début, plus forts avec le temps ; les prendre rapporte gros.
- Parties plus longues sur cette carte : **30 ans** au lieu de 20.
- Idées qui améliorent drastiquement la carte : autorisées (2-3 au plus, simples et lisibles).
- Précision de 22 h 01 : la partie maritime doit être **équitable entre les 5 dirigeants** (pistes : toutes les îles aux Barbares,
  ou une île par dirigeant et le reste aux Barbares). Décision : **une île par nation**, symétrique, + des îles barbares à égale
  distance des nations, l'île des Gardiens au centre, à égale distance de tous.

## La carte (choix de Claude)
**Le continent d'Arken fait le tour de la Mer intérieure.** Générateur : `python3 tools/carte/supercarte-v22.py` (≈ 1 min,
déterministe) → `assets/carte-arken-v22-supercarte.jpg` (rendu à 1,5 × : net une fois agrandi), `assets/supercarte-ocean.jpg`,
`tools/carte/arken-v22-supercarte-carte.json`, `src/map/arken-v22-supercarte-data.js` (généré). Module : `src/map/arken-v22-supercarte.js`.

- **5 nations × 7 provinces** (`s01`…`s35`, 7 par nation dans l'ordre valmorne, roc-epine, noireflamme, oroel, aurel ; capitale en
  premier, puis le port, 4 provinces du continent, et l'**île de la nation** en dernier). Chaque nation : 6 provinces sur le continent
  (capitale côté large, entourée de sa nation ; port côté Mer intérieure, voisin de la capitale ; deux colonnes de deux provinces) +
  son île, face à son port. **Deux nations voisines** chacune (même couronne que les îles : Valmorne–Oroël–Noireflamme–Solmara–Roc-Épine).
- **Barbares** : 5 bandes longues et étroites sur la côte du large (`s39`…`s43`), **chacune à cheval sur une frontière** (chaque nation
  touche 2 bandes, aucune place forte) + **5 îles barbares** dans la Mer intérieure (`s44`…`s48`), face aux frontières : chacune à une
  route de deux îles de nation.
- **Île mystérieuse des Gardiens** au centre : 3 provinces (`s36` Phare des Brumes, `s37` Grève-aux-Runes, `s38` Sanctuaire), en tiers égaux.
- **Équité par construction** : les 5 parts sont la MÊME construction tournée d'un cinquième de tour (mêmes graines de provinces,
  même bruit de frontières tourné avec la nation, même île tournée, mêmes îles barbares) ; seuls les tracés de côte varient.
  Le générateur vérifie que les voisinages relatifs sont identiques pour les 5 nations ; les tests aussi (graphe maritime identique).
- **Mer** (« toute la mer passe par les îles », lignes invisibles comme partout depuis la V18.0.1) : un port par nation (décision de
  Jack V17.15). Routes, **toutes de 40 jours** (longueurs 64 à 213 unités, sous 2 étapes de 150) : port ↔ île de la nation ; île de la
  nation ↔ les 2 îles barbares voisines ; île de la nation ↔ sa province de l'île des Gardiens (Oroël et Noireflamme → Phare des
  Brumes, Solmara et Roc-Épine → Grève-aux-Runes, Valmorne → Sanctuaire : 5 routes sur 3 provinces, répartition 2-2-1 inévitable).
  Depuis une île barbare prise, on rejoint l'île voisine (et donc la nation voisine) : la mer est un vrai raccourci vers une nation
  non voisine… qui passe par une île à tenir.
- **Durées de marche** : référence propre à la carte (207) pour une moyenne de 20 jours entre voisines, comme partout.
- **Taille à l'écran** : 48 provinces dans le même cadre que les autres cartes (1826 × 1900, zoom et défilement inchangés), carte
  **agrandie × 2** (`viewScale`, mécanisme de la V19.4 : provinces 2 fois plus grandes, icônes de même taille). Mesures (paysage
  915 × 412, zoom de lancement, `measureTouch`) : aire médiane **35 800 px²** (V19.1 : 23 500), minimum 18 000 (îles) ; carré
  touchable minimum 48 px (seuil 36) ; surface touchable minimum 14 500 px² (seuil 7 744, × 1,9) ; libre minimum 9 800 px² (seuil 3 872).
- **Bande du défilement** : océan seul (aucun « Terres inconnues » sur cette carte).

## Les Gardiens de l'île (7e « dirigeant » muet)
Module pur `src/domain/guardians.js`, réglages `RULES.realtime.guardians`.
- Comme les Barbares : sans propriétaire, pas une nation (ni diplomatie, ni classement), garnison toujours visible (arrondie),
  on ne peut que les attaquer. Techniquement leurs provinces sont dans `state.barbarians.lands` (combats, vision, victoire et IA
  d'attaque communs) et listées dans `state.barbarians.guardians`.
- Différences : **ils n'envahissent jamais** (les invasions ne partent que des terres des Barbares eux-mêmes), **les attaquer n'est
  pas une guerre avec les Barbares**, leurs terres ne sont pas « sauvages » (vivres et or normaux).
- **Faibles au début** : 150 par province, 250 au Sanctuaire (× le niveau, comme les Barbares). **Plus forts avec le temps** : chaque
  1er janvier +20 % de la garnison de départ (plafond × 5, atteint en 20 ans : 750 / 1 250), forteresse niveau 1 en 2030 (an 3),
  2 en 2036 (an 9), 3 en 2043 (an 16), une banque dans chaque province en 2032 (le Sanctuaire l'a dès le départ).
- **Les prendre rapporte gros** : super banque **par province** (+3 or / mois ; le Sanctuaire +6), en plus de leurs bâtiments, qui
  restent (banque, forteresse).
- **Requis pour la victoire « tout le territoire »** — décision et raison : « tout continent visible est exploitable » ; la règle
  de la V19.6 dit « tout le territoire » ; la victoire en alliance attend aussi la dernière terre muette (comme les Barbares).
  Ils ne menacent personne, donc les garder pour la fin est un choix… qui coûte cher (ils grossissent).

## Chrono et seuils
- **30 ans** (fin le 31/12/2056), partie courte **10 ans** (même rapport ; Jack n'en a pas parlé : à valider). Écrit dans la sauvegarde
  à la création (`state.gameDays`) : une partie garde sa durée. Menu, aide « Fin de partie », écran du classement, palmarès
  (« 30 ans (super-carte) ») lisent la carte. Les autres cartes : 20 / 7 ans, inchangés.
- **Seuils « en provinces » à l'échelle** (`src/domain/map-scale.js`, × 7 / 4, seulement si `state.provincesPerNation` existe) :
  coalition (12 provinces et 5 d'avance, dissoute à 9), nation « à achever » (5), nation « extrêmement dangereuse » (18). Sans ça,
  chaque nation déclencherait une coalition dès le premier jour.
- Réglages des alliances avec le joueur du super-continent (V18.2, `continentTuning`) appliqués aussi ici (un seul continent).
- Barbares propres à la carte : bandes à 200 (× 0,8), îles à 150 (× 0,6), **horde × 0,6** (`map.wild`) — voir la batterie.

## IA
- `src/domain/engine/ai-sea-lands.js` : l'IA débarque sur une terre muette (île barbare, province des Gardiens) au bout d'une route
  depuis un point de port à elle, seulement avec 1,5 × la garnison (même règle que les Barbares à terre, simulation du vrai combat),
  escorte si une flotte ennemie menace, jamais en guerre dangereuse ni en famine. Sinon, si la cible est à sa portée (troupes libres
  du port, de ses voisines et déjà sur l'île), elle **rassemble** : convoi port → île, marche voisine → port (au plus un de chaque par
  décision). Une fois une province de l'île des Gardiens prise, les autres se prennent par la terre (IA des Barbares, inchangée).
- Joueur simulé « fonceur » (batterie) : mêmes fonctions quand il chasse les terres muettes au-delà de la mer.

## Idées ajoutées (autorisées par Jack, 3)
1. **« Toute la mer passe par les îles »** : chaque nation a son île face à son port, reliée aux 2 îles barbares voisines et à une
   province des Gardiens ; aucune route directe entre nations. Lisible (pas de toile de routes), chaque île devient un enjeu, et la mer
   devient le raccourci vers une nation non voisine… à condition de tenir les îles entre les deux.
2. **Les Gardiens paient province par province** (super banque sur chacune, le double au Sanctuaire, leurs bâtiments restent) : une
   prise partielle rapporte déjà, ce qui pousse à y aller tôt, quand ils sont faibles — et récompense la mer.
3. **Lisibilité** : pas de grand nom sur les petites îles barbares (la pastille ≈150 suffit), pas d'ancre de port sur les îles sans
   maître, un seul nom « ÎLE MYSTÉRIEUSE », pastilles violettes pour les Gardiens, mer intérieure plus claire que l'océan.

## Batterie (`tools/v22/supercarte.mjs`, Normal, joueur simulé + 4 IA, parties complètes de 30 ans)
_Section remplie à la fin de la batterie (voir Réalisé)._

## Réalisé
_Voir la fin du fichier._

## Reprise
- Si une session reprend ce chantier : branche `v22-super-carte` ; batterie `node tools/v22/supercarte.mjs --n=100 --processus=2
  --etiquette=v22-final --cartes=supercarte --profils=fonceur,batisseur,opportuniste --difficultes=normal` (lancée depuis une copie du
  dépôt pour ne pas mélanger deux versions du code) ; parcours Chrome : `tools/v22/parcours-playwright.mjs`.
