// Équilibrage V18 (12/12/2026, demande de Jack) — batteries de parties complètes (joueur simulé + 4 IA) sur le vrai moteur,
// pour juger l'équilibrage : 5 profils de joueur × 2 cartes × 3 difficultés, les 5 nations de départ à tour de rôle.
// Ne change AUCUN réglage du jeu : il mesure seulement.
//
//   node tools/v18/equilibrage.mjs [--plan=complet|essai] [--processus=2]          → lance tout et écrit le résumé
//   (mode interne) node tools/v18/equilibrage.mjs --travail --carte=iles|continent --difficulte=… --profil=… --de=0 --a=50 --sortie=f.json
//
// Profils (joueur simulé ; aucun ne triche, mêmes ordres qu'un humain) :
//  - passif      : ne fait rien (mesure de référence de Jack : le Conquérant doit gagner ~30-35 % seulement dans ce cas) ;
//  - batisseur   : « bâtisseur puis offensif » (comme la partie de Jack du 12/12) : construit et s'allie tant qu'il n'est pas
//                  le plus fort, puis conquiert dès qu'il pèse 1,2 fois la plus forte des autres (style « offensif » de la batterie) ;
//  - fonceur     : ne construit rien, tout en infanterie, attaque en masse tout de suite (bêta de Jack du 11/12) ;
//  - diplomate   : défensif, s'allie, défend ses alliés, n'attaque que les agresseurs (caractère Héros) ;
//  - opportuniste: se défend, mais attaque dès que deux autres nations sont en guerre entre elles (ou qu'il domine).
// Mesures en plus de la batterie : coalitions contre le joueur dominant (formation, durée, éclatement par une guerre interne),
// joueur repoussé après avoir dominé, victoire après l'éclatement d'une coalition.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = k => args.find(a => a.startsWith(`--${k}=`))?.split('=')[1];
const PROFILS = {
  passif: { passive: true },
  batisseur: { playerStyle: 'offensif', playerEvery: 5 },
  fonceur: { playerStyle: 'fonceur', playerEvery: 3 },
  diplomate: { playerStyle: 'heros', playerEvery: 5 },
  opportuniste: { playerStyle: 'opportuniste', playerEvery: 5 }
};
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const mean = a => a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

if (args.includes('--travail')) await travail(); else await chef();

// ---------------------------------------------------------------------------------------------------------------------
async function travail() {
  // La batterie choisit sa carte à l'import (--carte=continent dans process.argv).
  const { playBattery } = await import('../v17/batterie-v17.9b.mjs');
  const { strengthOf } = await import('../../src/domain/leaders.js');
  const { mapById, ISLANDS_MAP_ID, CONTINENT_MAP_ID } = await import('../../src/map/maps.js');
  const carte = opt('carte'), map = mapById(carte === 'continent' ? CONTINENT_MAP_ID : ISLANDS_MAP_ID);
  const NATIONS = map.nations.map(n => n.id), difficulty = opt('difficulte'), profil = opt('profil');
  const from = Number(opt('de')), to = Number(opt('a'));
  // --variante=sansbonus : mesure de l'effet du bonus de position du super-continent (V18.1) — retiré EN MÉMOIRE seulement,
  // dans ce processus de mesure ; le jeu et ses fichiers ne changent pas. Mêmes graines que la batterie normale (comparaison par paires).
  if (opt('variante') === 'sansbonus') { const { RULES } = await import('../../src/domain/constants.js'); delete RULES.mapPositionBonus['arken-v18-continent']; }
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const atWar = (s, a, b) => (s.diplomacy.wars || []).some(w => w.active !== false && w.participants.includes(a) && w.participants.includes(b));
  const allied = (s, a, b) => (s.diplomacy.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(a) && t.parties.includes(b));
  const out = [];
  for (let i = from; i < to; i++) {
    const nation = NATIONS[i % NATIONS.length];
    const c = { peak: 0, peakShare: 0, domDay: null, coalDays: 0, coalFirst: null, coalAfterDom: null, coalMax: 0, breaks: 0, breakDays: [], pushed: null, members: [], dominantDays: 0 };
    const onDay = (s, g, day) => {
      if (day % 5) return;
      const me = s.playerNationId, total = Object.keys(s.provinces).length;
      const mine = Object.values(s.provinces).filter(p => p.ownerId === me).length;
      if (mine > c.peak) c.peak = mine;
      c.peakShare = Math.max(c.peakShare, mine / total);
      const others = NATIONS.filter(id => id !== me && !s.nations[id].eliminated);
      const myS = strengthOf(s, me), top = Math.max(0, ...others.map(id => strengthOf(s, id)));
      const dominant = mine / total >= 0.4 || (others.length && myS >= 1.5 * top);
      if (dominant) { c.dominantDays += 5; if (c.domDay === null) c.domDay = day; }
      // Coalition : au moins 2 IA en guerre contre le joueur, dont au moins 2 alliées entre elles.
      const foes = others.filter(id => atWar(s, me, id));
      const coal = foes.filter(a => foes.some(b => b !== a && allied(s, a, b)));
      // Éclatement : deux anciens membres de la coalition se font la guerre.
      if (c.members.length >= 2) for (let x = 0; x < c.members.length; x++) for (let y = x + 1; y < c.members.length; y++) {
        const [a, b] = [c.members[x], c.members[y]];
        if (!s.nations[a].eliminated && !s.nations[b].eliminated && atWar(s, a, b)) { c.breaks++; c.breakDays.push(day); c.members = []; x = y = 99; }
      }
      if (coal.length >= 2) {
        c.coalDays += 5; c.coalMax = Math.max(c.coalMax, coal.length); c.members = [...new Set([...c.members, ...coal])];
        if (c.coalFirst === null) c.coalFirst = day;
        if (c.domDay !== null && c.coalAfterDom === null) c.coalAfterDom = day;
      }
      if (c.domDay !== null && c.pushed === null && c.peak >= 6 && mine <= 0.6 * c.peak) c.pushed = day;
    };
    const t = performance.now();
    const g = playBattery(`eq-${carte}-${difficulty}-${profil}-${i}`, { player: true, nation, difficulty, invariants: false, saveChecks: 0, onDay, ...PROFILS[profil] });
    out.push({ i, nation, reason: g.reason, winner: g.winnerId, winnerArch: g.winnerArch, endDay: g.endDay, rank: g.playerRank, error: g.error,
      leaders: g.leaders, eliminated: g.eliminations.map(e => e.id), playerProvinces: g.provinces[nation], ms: Math.round(performance.now() - t),
      dom: c.domDay, domDays: c.dominantDays, peak: c.peak, peakShare: round(c.peakShare, 2), coalFirst: c.coalFirst, coalAfterDom: c.coalAfterDom, coalDays: c.coalDays, coalMax: c.coalMax,
      breaks: c.breaks, firstBreak: c.breakDays[0] ?? null, pushed: c.pushed, alliances: g.alliances });
  }
  writeFileSync(opt('sortie'), JSON.stringify(out));
}

// ---------------------------------------------------------------------------------------------------------------------
async function chef() {
  const plan = opt('plan') || 'econome', procs = Number(opt('processus') || 2);
  const jobs = [];
  const add = (carte, difficulte, profil, n, variante = '') => jobs.push({ carte, difficulte, profil, n, variante });
  if (plan === 'bonus') { for (const p of ['passif', 'batisseur', 'fonceur', 'opportuniste']) add('continent', 'normal', p, 100, 'sansbonus'); }
  else if (plan === 'essai') { add('iles', 'normal', 'batisseur', 4); add('continent', 'normal', 'opportuniste', 4); }
  else if (plan === 'complet') {
    // Normal : les 5 profils sur les 2 cartes, 200 parties chacun (40 par nation de départ).
    for (const carte of ['iles', 'continent']) for (const p of Object.keys(PROFILS)) add(carte, 'normal', p, Number(opt('n') || 200));
    for (const carte of ['iles', 'continent']) for (const d of ['facile', 'difficile']) for (const p of ['passif', 'batisseur', 'fonceur']) add(carte, d, p, Number(opt('n2') || 100));
  } else if (plan === 'v18') {
    // Plan retenu (12/12/2026, 2 cœurs, ~2 h de calcul) : normal = référence de Jack, plus de parties ; facile et difficile
    // pour les 3 profils qui comptent le plus (passif = réglage du Conquérant, bâtisseur = partie de Jack, fonceur = stratégie rapide).
    // Mis à jour après une première passe rapide (~25 min) : 200 parties par case en Normal, 100 en Facile et Difficile.
    for (const carte of ['iles', 'continent']) for (const d of ['normal', 'facile', 'difficile']) for (const p of Object.keys(PROFILS)) add(carte, d, p, d === 'normal' ? 200 : 100);
  } else {
    // « econome » (12/12/2026 : 2 cœurs partagés avec deux autres équipes) : le fonceur est repris des batteries V18.2
    // (100 parties par case, même code) ; ici les profils nouveaux et les mesures de coalition.
    for (const carte of ['iles', 'continent']) { add(carte, 'normal', 'batisseur', 80); add(carte, 'normal', 'opportuniste', 80); add(carte, 'normal', 'passif', 50); add(carte, 'normal', 'diplomate', 50); }
    for (const carte of ['iles', 'continent']) for (const d of ['facile', 'difficile']) add(carte, d, 'batisseur', 50);
  }
  const dir = join(tmpdir(), 'arken-equilibrage'); mkdirSync(dir, { recursive: true });
  const CHUNK = 10, tasks = [];
  for (const j of jobs) for (let a = 0; a < j.n; a += CHUNK) tasks.push({ ...j, de: a, a: Math.min(j.n, a + CHUNK), file: join(dir, `${j.variante ? j.variante + '-' : ''}${j.carte}-${j.difficulte}-${j.profil}-${a}.json`) });
  let next = 0, done = 0; const t0 = Date.now();
  await new Promise(res => {
    const launch = () => {
      if (next >= tasks.length) { if (done === tasks.length) res(); return; }
      const k = tasks[next++];
      if (existsSync(k.file)) { done++; launch(); return; } // reprise après coupure
      const p = spawn(process.execPath, ['--max-old-space-size=2500', fileURLToPath(import.meta.url), '--travail', `--carte=${k.carte}`, `--difficulte=${k.difficulte}`, `--profil=${k.profil}`, `--de=${k.de}`, `--a=${k.a}`, `--sortie=${k.file}`, `--variante=${k.variante}`], { stdio: ['ignore', 'ignore', 'inherit'] });
      p.on('exit', code => { done++; if (code) console.error(`échec ${k.file} (${code})`); else console.error(`${done}/${tasks.length} ${k.carte} ${k.difficulte} ${k.profil} ${k.de}-${k.a} (${Math.round((Date.now() - t0) / 1000)} s)`); launch(); if (done === tasks.length) res(); });
    };
    for (let i = 0; i < procs; i++) launch();
  });
  const resultats = {};
  for (const j of jobs) {
    const games = tasks.filter(k => k.variante === j.variante && k.carte === j.carte && k.difficulte === j.difficulte && k.profil === j.profil).flatMap(k => existsSync(k.file) ? JSON.parse(readFileSync(k.file, 'utf8')) : []);
    resultats[`${j.variante ? j.variante + ' ' : ''}${j.carte} ${j.difficulte} ${j.profil}`] = resume(games);
  }
  const file = join(HERE, plan === 'essai' ? 'resultats-equilibrage-essai.json' : plan === 'bonus' ? 'resultats-equilibrage-v18-sans-bonus.json' : 'resultats-equilibrage-v18.json');
  writeFileSync(file, JSON.stringify({ date: '2026-12-12', version: JSON.parse(readFileSync(join(HERE, '../../package.json'), 'utf8')).version, secondes: Math.round((Date.now() - t0) / 1000), resultats }, null, 1));
  console.error(`écrit ${file}`);
}

function resume(games) {
  const ok = games.filter(g => !g.error), n = ok.length || 1, pct = f => round(100 * ok.filter(f).length / n);
  const total = g => g.reason === 'conquest' || g.reason === 'capitals' || g.reason === 'last-nation';
  const win = g => g.winner === g.nation || g.reason === 'alliance' && g.rank === 1 || (g.reason === 'alliance' && g.winner === g.nation);
  const won = g => (total(g) && g.winner === g.nation) || g.reason === 'alliance' || (g.reason === 'turn-limit' && g.winner === g.nation);
  const nations = [...new Set(ok.map(g => g.nation))];
  const lostTo = {}; for (const g of ok.filter(g => !won(g) && g.winner && g.winner !== g.nation)) lostTo[g.winnerArch || '?'] = (lostTo[g.winnerArch || '?'] || 0) + 1;
  const dom = ok.filter(g => g.dom !== null), coalDom = dom.filter(g => g.coalAfterDom !== null), broke = coalDom.filter(g => g.breaks > 0);
  const pushed = dom.filter(g => g.pushed !== null);
  return {
    parties: games.length, erreurs: games.length - ok.length, secondesParPartie: round(mean(ok.map(g => g.ms)) / 1000, 2),
    joueur: {
      gagne: pct(won), victoireTotale: pct(g => total(g) && g.winner === g.nation), victoireEnAlliance: pct(g => g.reason === 'alliance'), chronoPremier: pct(g => g.reason === 'turn-limit' && g.winner === g.nation),
      elimine: pct(g => g.reason === 'player-eliminated'), conqueteParUneIA: pct(g => total(g) && g.winner !== g.nation), chronoPasPremier: pct(g => g.reason === 'turn-limit' && g.winner !== g.nation),
      rangMoyen: round(mean(ok.map(g => g.rank || 5)), 2)
    },
    dureeAns: { mediane: round(median(ok.map(g => g.endDay)) / 365, 1), victoiresMediane: round(median(ok.filter(won).map(g => g.endDay)) / 365, 1), finiesAvantChronoPct: pct(g => g.reason !== 'turn-limit') },
    quandLeJoueurPerdGagnant: Object.fromEntries(Object.entries(lostTo).map(([k, v]) => [k, round(100 * v / n)])),
    parNationDeDepart: Object.fromEntries(nations.map(id => { const a = ok.filter(g => g.nation === id); return [id, { parties: a.length, gagne: round(100 * a.filter(won).length / Math.max(1, a.length)), elimine: round(100 * a.filter(g => g.reason === 'player-eliminated').length / Math.max(1, a.length)) }]; })),
    domination: {
      partiesOuLeJoueurDomine: pct(g => g.dom !== null), jourMedian: median(dom.map(g => g.dom)),
      coalitionContreLuiPct: round(100 * coalDom.length / Math.max(1, dom.length)), coalitionDelaiJoursMedian: median(coalDom.map(g => g.coalAfterDom - g.dom)),
      coalitionDureeJoursMediane: median(coalDom.map(g => g.coalDays)), coalitionTailleMax: median(coalDom.map(g => g.coalMax)),
      coalitionEclateeParGuerreInternePct: round(100 * broke.length / Math.max(1, coalDom.length)), eclatementApresJoursMedian: median(broke.map(g => g.firstBreak - g.coalAfterDom)),
      repousseApresDominationPct: round(100 * pushed.length / Math.max(1, dom.length)),
      gagneQuandDomine: round(100 * dom.filter(won).length / Math.max(1, dom.length)),
      gagneQuandCoalitionEclatee: round(100 * broke.filter(won).length / Math.max(1, broke.length)),
      gagneQuandCoalitionTient: round(100 * coalDom.filter(g => !g.breaks).filter(won).length / Math.max(1, coalDom.filter(g => !g.breaks).length)),
      revenuApresAvoirEteRepousse: round(100 * pushed.filter(won).length / Math.max(1, pushed.length))
    },
    coalitionContreLeJoueurPct: pct(g => g.coalFirst !== null),
    fins: ok.reduce((o, g) => (o[g.reason] = (o[g.reason] || 0) + 1, o), {})
  };
}
