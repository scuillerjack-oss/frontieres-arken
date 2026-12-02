# V18 — Deuxième carte : le super-continent

Demande de Jack du 01/12/2026, confirmée le 02/12/2026. Gros chantier à lancer le **dimanche matin**, après la réinitialisation
du quota hebdomadaire. Rien n'est codé à ce stade. Ordre prévu : V18 (carte), puis V17.20 si le quota le permet ;
la version anglaise et la réécriture des fiches Google Play viendront à la fin.

## But
Une deuxième carte pour que le joueur ne se lasse pas.

## La carte
- Un **super-continent terrestre** : le joueur + 4 IA, entouré de mer.
- Sur cette carte uniquement : **aucun port, aucun navire de guerre, aucun accès à l'eau**. Toute la guerre se fait par la terre.
- Même objectif que la carte actuelle (mêmes règles de victoire, y compris la victoire en alliance de la V17.20 quand elle existera).
- Même style visuel que la carte actuelle (référence d'ergonomie : AM 3 Simulator) ; carte claire et lisible au dézoom.
- Aucune nation avantagée par sa position : frontières et distances équilibrées, vérifiées en simulation.

## Menu
- Choix de la carte au menu avant la partie : carte actuelle (îles) ou super-continent.

## Points d'attention
- Tout ce qui suppose la mer doit être neutralisé proprement sur cette carte : construction de port, recrutement naval,
  convois, rencontres en mer, bombardement des forteresses par la mer, île mystérieuse, aides et tutoriel qui en parlent.
- Les IA (Héros, Traître, Conquérant, Bâtisseur) doivent rester cohérentes sans la mer.
- Identifiants existants inchangés (nations, provinces p01…p20 de la carte actuelle, clé de sauvegarde) ;
  la sauvegarde doit retenir la carte jouée, les anciennes sauvegardes restent sur la carte actuelle.
- Tutoriel : une étape (ou variante) pour la nouvelle carte.

## Règles habituelles
Tests, npm test vert, Playwright, relecture indépendante, version 18.0.0, cahier mis à jour avec ce qui a été fait.
