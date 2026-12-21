# V19.6.1 — Musique d'ambiance d'ARKEN

**Retour de bêta de Jack (20/12/2026)** : « La musique, c'est vraiment mauvais actuellement : trois notes qui se courent
après, c'est plus désagréable qu'autre chose. Pourquoi pas une petite musique libre de droits, sans paroles, juste une
mélodie, un truc agréable à entendre. »

## Choix

- **Pas de musique téléchargée** : pas d'accès Internet depuis l'atelier, et surtout aucun fichier dont on ne maîtrise
  pas les droits. La musique est donc **une œuvre originale du studio JS GAMES**, composée pour ARKEN : droits garantis,
  0 €, aucune attribution à afficher.
- **Synthèse Web Audio générative dans le code** (pas de fichier audio dans le jeu) : 0 octet à télécharger, la musique
  ne se répète jamais à l'identique (sections enchaînées au hasard), et elle peut changer d'ambiance en douceur.
  Le jeu n'embarque toujours **aucun** fichier audio (`sw.js` vérifié par les tests).

## La musique

Partition : `src/presentation/music-score.js` (module pur, testé sous Node). Moteur : `src/presentation/sound-engine.js`.

| | Paix | Guerre |
|---|---|---|
| Tonalité | ré dorien (couleur médiévale, si bécarre) | ré mineur (la majeur pour la tension) |
| Tempo | 72 battements/min | 84 battements/min |
| Instruments | nappe de cordes douce, basse lente, flûte (léger vibrato), harpe, cloches | nappe, basse, cor feutré, timbales douces |

- 3 sections de 8 mesures par ambiance : **A** (thème), **B** (réponse), **C** (respiration : harpe arpégée lente,
  quelques cloches, pas de mélodie). Les sections s'enchaînent au hasard d'une graine (jamais le même ordre),
  avec des variantes : 2 mélodies par section, mélodie qui n'entre qu'à mi-section, mélodie à la harpe au lieu de la
  flûte, une octave plus bas, basse en rondes ou en blanches. Une section dure ~27 s (paix) : sur 1 h 30, des centaines
  de combinaisons.
- Mélodie qui respire : notes d'au moins un temps (0,83 s), souvent 2 à 4 temps, et des silences.
- Douceur : chaque voix passe par un filtre passe-bas, puis un filtre général à 2 800 Hz ; attaques lentes pour les sons
  tenus (nappe 1,4 s) ; petite réverbération (2,6 s) ; **fondu d'entrée de 4 s**, fondu de sortie de 1,5 s quand on coupe
  le réglage.
- Volume bas : environ -30 dBFS en moyenne dans le jeu (les effets sonores restent au-dessus). La musique a ses propres
  voix : elle ne prive jamais les effets sonores de place (limite de 16 voix des effets inchangée).

### Paix / guerre

Ambiance « guerre » **pendant qu'une bataille concerne le joueur** (il se défend ou il attaque), sinon « paix »
(`musicMood()`). L'ambiance n'est relue qu'**entre deux sections** : pas de saut à chaque escarmouche, la transition se
fait sur une fin de phrase, la nappe de la section précédente s'éteint sous la nouvelle.

### Inchangé

- Réglage « Musique » (Réglages) : coupe la musique (maintenant en fondu) et la relance.
- Rien ne sonne avant le premier geste du joueur ; tout se coupe en arrière-plan / écran éteint / pendant une publicité.
- Web Audio absent, bloqué ou limité (pas de filtre, pas de réverbération) : aucune erreur, la musique joue sans
  l'effet manquant ou ne joue pas.

## Écouter (pour Jack)

Extraits de 80 s, joués hors ligne avec **exactement les mêmes notes et les mêmes timbres** que le jeu :

- `docs/assets/musique-paix.mp3`
- `docs/assets/musique-guerre.mp3`

(Volume remonté pour l'écoute sur téléphone ; dans le jeu, la musique est plus basse.)

## Régénérer les extraits

```
node scripts/render-music.mjs [secondes=80] [graine=arken]
```

Rendu en JavaScript pur (oscillateurs, enveloppes, filtres et réverbération identiques au moteur), encodage MP3 par
`ffmpeg` s'il est installé (sinon un WAV). Pour changer la musique : modifier `music-score.js` (accords, mélodies,
`VOICES` pour les timbres, `REVERB`), relancer `npm test` puis le script.

## Licence

Œuvre originale du studio JS GAMES (composition, partition et code de synthèse), créée pour FRONTIÈRES: ARKEN en
décembre 2026. Aucun échantillon, aucun emprunt à une œuvre existante. Tous droits au studio.

## Tests

`tests/v19-6-1-musique.test.js` : tempo, mesures, mélodie sans notes rapides, timbres filtrés, graine reproductible,
variété des sections, ambiance paix/guerre, fondus, arrière-plan, audio bloqué ou limité sans erreur, effets sonores
jamais bloqués, aucun fichier audio dans le jeu, extraits d'écoute présents.
