#!/usr/bin/env node
// FRONTIÈRES: ARKEN — V21 « modèle économique » : rentabilité avec les règles de pub décidées par Jack le 21/12/2026
// (docs/V21-modele-economique.md). Déterministe, sans réseau. Lit les règles du jeu (RULES.realtime.ads / .premium / .clock).
//   node tools/v21/economie-v21.mjs          (--json : sortie lisible par un programme)
//
// Ce qui change par rapport à la projection V17.7 (tools/v17/economie-v17.mjs) :
//   - pub imposée : au plus 1 toutes les 10 min de jeu ACTIF, déclenchée seulement quand le joueur touche Recruter ou
//     Construire, jamais pendant une bataille ; une nouvelle partie remet le compteur à zéro ; 2 min sans pub après chaque
//     ouverture de l'appli. `declenchement` = part des fenêtres de 10 min où le joueur touche bien une de ces actions
//     hors bataille (plus bas que les « moments calmes » de la V17.7 : en pleine guerre, il y a souvent une bataille) ;
//   - pub récompensée 🎁 : délai minimal de 5 min de jeu, récompense au choix (or, production, troupes, bâtiment) ;
//     `prisRecomp` = part des 🎁 disponibles réellement regardées ; la mission publicité compte la même vue (pas de vue en plus) ;
//   - missions par partie (2 jetons pour 5/5) : progression gratuite plus rapide → achats de jetons réduits (`effetJetons`).
//     V21.0.1 : au plus 2 parties récompensées par jour (4 jetons/jour) : ne touche pas les joueurs moyens (≤ 1 partie par
//     jour de jeu dans les 3 scénarios), borne les très gros joueurs ; `effetJetons` inchangé (hypothèse prudente).
// Hypothèses de marché (eCPM, remplissage, consentement, TVA, commission Google) : celles de tools/economie-v14-4.mjs.
import { SCENARIOS as V14, netAchat, TVA, COMMISSION_GOOGLE } from '../economie-v14-4.mjs';
import { REALTIME_RULES } from '../../src/domain/realtime/rules.js';
import { GAME_REWARD_TOKENS, GAME_REWARDS_PER_DAY } from '../../src/domain/profile.js';

const ADS = REALTIME_RULES.ads, PREMIUM = REALTIME_RULES.premium, CLOCK = REALTIME_RULES.clock;

export const JOUEURS = 10000;
export const COUT_FONCTIONNEMENT_MENSUEL = 0;
export const COTISATIONS_APPROX = 0.22;
export const PRIX = Object.freeze({ premium: PREMIUM.priceEur, pack_debutant: PREMIUM.starterPackEur, jetons_1: 0.49, jetons_5: 1.99, jetons_12: 3.99 });
export const MINUTES_ENTRE_PUBS_IMPOSEES = ADS.forcedEveryMinutes;
export const MINUTES_SANS_PUB_AU_LANCEMENT = ADS.forcedGraceMinutes;
export const MINUTES_ENTRE_RECOMPENSES = ADS.rewardedMinMinutes;
/** V21.0.1 : plafond de jetons gagnés par les missions en un jour, et jours de missions au minimum pour tout maximiser (50 jetons). */
export const JETONS_MISSIONS_MAX_PAR_JOUR = GAME_REWARD_TOKENS * GAME_REWARDS_PER_DAY;
export const JOURS_MIN_TOUT_MAXIMISER = Math.ceil(50 / JETONS_MISSIONS_MAX_PAR_JOUR);
/** Minutes réelles par année de jeu, vitesse normale (×1, sans Premium) et ×2 (Premium). */
export const MINUTES_PAR_AN = Object.freeze({ normal: 365 * CLOCK.msPerDay / 60000, rapide: 365 * CLOCK.fastMsPerDay / 60000 });
const FACTEUR_SANS_CONSENTEMENT = 0.4, ACHATS_PAR_ACHETEUR_JETONS = 1.3;
const MIX_JETONS = { jetons_1: 0.2, jetons_5: 0.5, jetons_12: 0.3 };

export const SCENARIOS = Object.freeze({
  bas:     { ...V14.bas,     minutesSession: 12, minutesPartie: 40, declenchement: 0.55, prisRecomp: 0.08, convPremium: 0.005, convPack: 0.002, effetJetons: 0.7, retention: 0.88 },
  central: { ...V14.central, minutesSession: 20, minutesPartie: 60, declenchement: 0.70, prisRecomp: 0.15, convPremium: 0.015, convPack: 0.005, effetJetons: 0.75, retention: 0.92 },
  haut:    { ...V14.haut,    minutesSession: 30, minutesPartie: 90, declenchement: 0.85, prisRecomp: 0.25, convPremium: 0.030, convPack: 0.010, effetJetons: 0.8, retention: 0.96 }
});
const valeurEcpm = (ecpm, s) => ecpm * (s.consentement + (1 - s.consentement) * FACTEUR_SANS_CONSENTEMENT);

/**
 * Pubs imposées dans UNE partie jouée d'une traite pendant `minutes` réelles (vitesse ×1 : un Premium n'en a aucune).
 * Maximum : la 1re à 10 min (nouvelle partie = compteur à zéro), puis une toutes les 10 min ; attendu : × `declenchement`.
 */
export function pubsParPartie(minutes, declenchement = SCENARIOS.central.declenchement) {
  const max = Math.floor(Math.max(0, minutes) / MINUTES_ENTRE_PUBS_IMPOSEES);
  return { max, attendu: +(max * declenchement).toFixed(1), recompMax: Math.floor(Math.max(0, minutes) / MINUTES_ENTRE_RECOMPENSES) };
}
/** Tableau par durée de partie (années de jeu à vitesse normale, plus les repères 1 h 30 et 2 h). */
export function tableauParties() {
  const rows = [1, 2, 5, 10, 15, 20].map(ans => ({ ans, minutes: +(ans * MINUTES_PAR_AN.normal).toFixed(1) }));
  return rows.map(r => ({ ...r, ...pubsParPartie(r.minutes), bas: pubsParPartie(r.minutes, SCENARIOS.bas.declenchement).attendu, haut: pubsParPartie(r.minutes, SCENARIOS.haut.declenchement).attendu }));
}

export function simuler(s, joueurs = JOUEURS) {
  const premium = joueurs * (s.convPremium + s.convPack);            // acheteurs (plus de pub imposée)
  const autres = joueurs - premium;
  const minutes = s.joursJeu * s.minutesSession;                      // minutes de jeu actif par joueur et par mois
  const minutesAutres = minutes * s.retention;
  // Minutes « perdues » pour la pub imposée : 2 min après chaque ouverture, ~5 min en moyenne de compteur effacé à chaque nouvelle partie.
  const sessions = s.joursJeu, parties = minutesAutres / s.minutesPartie;
  const utiles = Math.max(0, minutesAutres - sessions * MINUTES_SANS_PUB_AU_LANCEMENT - parties * MINUTES_ENTRE_PUBS_IMPOSEES / 2);
  const imposees = autres * (utiles / MINUTES_ENTRE_PUBS_IMPOSEES) * s.declenchement * s.remplissage;
  const recomp = (autres * minutesAutres + premium * minutes) / MINUTES_ENTRE_RECOMPENSES * s.prisRecomp * s.remplissage;
  const pubsImposees = imposees / 1000 * valeurEcpm(s.ecpmInter, s);
  const pubsRecomp = recomp / 1000 * valeurEcpm(s.ecpmRecomp, s);
  const achatsPremium = joueurs * s.convPremium * netAchat(PRIX.premium) + joueurs * s.convPack * netAchat(PRIX.pack_debutant);
  const panier = Object.entries(MIX_JETONS).reduce((t, [id, p]) => t + p * PRIX[id], 0);
  const achatsJetons = joueurs * s.convJetons * s.effetJetons * ACHATS_PAR_ACHETEUR_JETONS * netAchat(panier);
  const net = pubsImposees + pubsRecomp + achatsPremium + achatsJetons - COUT_FONCTIONNEMENT_MENSUEL;
  return {
    joueurs, minutesParJoueur: minutes, partiesParJoueur: +(minutes / s.minutesPartie).toFixed(1),
    pubsImposeesParJoueurNonPremium: +(imposees / Math.max(1, autres)).toFixed(1), vuesRecompParJoueur: +(recomp / joueurs).toFixed(1),
    pubsImposees, pubsRecomp, achatsPremium, achatsJetons, net, netParJoueur: net / joueurs, netApresCotisations: net * (1 - COTISATIONS_APPROX)
  };
}
export const joueursPour = (s, cible) => Math.ceil(cible / simuler(s).netParJoueur);
export function rapport() {
  const out = { jetonsMissionsMaxParJour: JETONS_MISSIONS_MAX_PAR_JOUR, joursMinToutMaximiser: JOURS_MIN_TOUT_MAXIMISER, netPremium: +netAchat(PRIX.premium).toFixed(2), netPack: +netAchat(PRIX.pack_debutant).toFixed(2), minutesParAn: MINUTES_PAR_AN, parties: tableauParties(), scenarios: {}, objectifs: {}, seuil: {} };
  for (const [n, s] of Object.entries(SCENARIOS)) {
    out.scenarios[n] = simuler(s); out.objectifs[n] = Object.fromEntries([100, 500, 1000].map(c => [c, joueursPour(s, c)]));
    // Seuil de rentabilité : 0 € de coût de fonctionnement => le premier joueur qui rapporte quoi que ce soit suffit.
    out.seuil[n] = { joueurs: simuler(s, 1).net > COUT_FONCTIONNEMENT_MENSUEL ? 1 : null, coutMensuel: COUT_FONCTIONNEMENT_MENSUEL };
  }
  return out;
}
const e = x => `${Math.round(x)} €`;
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const r = rapport();
  if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
  else {
    console.log(`ARKEN V21 — ${r.minutesParAn.normal.toFixed(1)} min réelles par année de jeu (×1), ${r.minutesParAn.rapide.toFixed(1)} en ×2 ; Premium net ${r.netPremium} € (TVA ${TVA * 100} %, Google ${COMMISSION_GOOGLE * 100} %)`);
    console.log(`  missions : au plus ${r.jetonsMissionsMaxParJour} jetons par jour → tout maximiser (50 jetons) demande au moins ${r.joursMinToutMaximiser} jours sans rien acheter`);
    for (const p of r.parties) console.log(`  partie de ${String(p.ans).padStart(2)} ans (${p.minutes} min) : pubs imposées max ${p.max}, attendues ${p.bas} / ${p.attendu} / ${p.haut} ; 🎁 possibles ${p.recompMax}`);
    for (const [n, x] of Object.entries(r.scenarios)) {
      console.log(`${n.padEnd(8)} ${x.minutesParJoueur} min/mois (${x.partiesParJoueur} parties) | imposées ${e(x.pubsImposees)} (${x.pubsImposeesParJoueurNonPremium}/joueur) | 🎁 ${e(x.pubsRecomp)} (${x.vuesRecompParJoueur}/joueur) | Premium+Pack ${e(x.achatsPremium)} | jetons ${e(x.achatsJetons)} => ${e(x.net)}/mois (~${e(x.netApresCotisations)} après cotisations)`);
      console.log(`         joueurs pour 100/500/1000 € nets : ${Object.values(r.objectifs[n]).join(' / ')}`);
    }
  }
}
