// V22 — Batterie de la super-carte (docs/V22-super-carte-cahier-des-charges.md) : copie de la batterie des Barbares
// (tools/v19/barbares.mjs) sur `--cartes=supercarte`, avec en plus l'île des Gardiens (première prise, provinces tenues à la fin),
// les îles barbares, les débarquements, et l'équité par nation de départ. Ne change aucun réglage : il mesure.
//   node tools/v22/supercarte.mjs --n=100 --processus=2 --etiquette=v22 --cartes=supercarte --profils=fonceur,batisseur,opportuniste --difficultes=normal
//
// (Origine :) V19 — Batterie des Barbares (docs/V19-barbares-cahier-des-charges.md §8) : parties complètes sur le vrai moteur (joueur
// simulé + 4 IA), super-continent AVEC les Terres sauvages (`--carte=sauvage`) et SANS (`continent` : carte de la V18.1, la
// référence « avant », mêmes graines). Ne change aucun réglage du jeu : il mesure.
//
//   node tools/v19/barbares.mjs [--n=40] [--processus=2] [--etiquette=v19] [--cartes=sauvage,continent] [--profils=…] [--difficultes=…]
//   (mode interne) --travail --carte=… --difficulte=… --profil=… --de=0 --a=10 --sortie=f.json
//
// Mesures : victoire du joueur, durée (médiane, et durée moyenne des victoires), défaites ; invasions (cible = 1re au
// classement au départ, provinces perdues par la cible, issue) ; attaques contre les Barbares (joueur / IA, réussies / repoussées) ;
// parties de plus de 6 ans avec au moins une province barbare prise ; erreurs (parties bloquées).
// V19.1 : `--cartes=sauvage` = l'anneau des 6 bandes (nouvelles parties) ; en plus : victoire retenue par les Barbares
// (« retenue » : parties concernées, fin au chrono malgré tout, terres barbares restantes) et équité par nation de départ (« parNation »).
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
  opportuniste: { playerStyle: 'opportuniste', playerEvery: 5 }
};
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const mean = a => a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

if (args.includes('--travail')) await travail(); else await chef();

async function travail() {
  const { playBattery } = await import('../v17/batterie-v17.9b.mjs');
  // V23 : réglages de défense de l'IA à essayer (ARKEN_DEFENSE='{"menace":false}'), sans toucher le jeu.
  if (process.env.ARKEN_DEFENSE) { try { const m = await import('../../src/domain/realtime/ai-defense.js'); m.setDefenseTuning?.(JSON.parse(process.env.ARKEN_DEFENSE)); } catch (e) { if (!String(e).includes('Cannot find')) throw e; } }
  const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
  const profil = opt('profil'), difficulty = opt('difficulte'), carte = opt('carte');
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const out = [];
  for (let i = Number(opt('de')); i < Number(opt('a')); i++) {
    const nation = NATIONS[i % NATIONS.length];
    const m = { guardFirst: null, guardFirstBy: null, isleFirst: null, landings: 0, idx: 0, attacks: { joueur: { won: 0, lost: 0 }, ia: { won: 0, lost: 0 } }, firstTake: null, invasions: [], wildOwned: 0, blocked: null, wildLeft: null };
    const onDay = (s, g, day) => {
      if (!s.barbarians) return;
      for (let k = m.idx; k < s.events.length; k++) {
        const e = s.events[k];
        if (e.type === 'conquest' && e.defender == null && (s.barbarians.guardians || []).includes(e.provinceId) && m.guardFirst === null) { m.guardFirst = day; m.guardFirstBy = e.attacker; }
        if (e.type === 'conquest' && e.defender == null && /^s4[4-8]$/.test(e.provinceId) && m.isleFirst === null) m.isleFirst = day;
        if (e.type === 'convoy-arrived') m.landings++;
        if ((e.type === 'battle' || e.type === 'conquest') && e.defender == null && s.barbarians.lands?.[e.provinceId]) {
          const who = e.attacker === s.playerNationId ? 'joueur' : 'ia', won = e.type === 'conquest';
          m.attacks[who][won ? 'won' : 'lost']++;
          if (won && m.firstTake === null) m.firstTake = day;
        }
        // V19.1 : victoire retenue par les Barbares (5 capitales / dernière nation / alliance, mais des terres barbares restent).
        // V19.6 : victoire solo retenue (capitales / dernière nation, mais pas tout le territoire) : 'victory-remaining'.
        if (e.type === 'barbarian-remaining' || e.type === 'victory-remaining') { if (!m.blocked) m.blocked = { day, nationId: e.nationId, why: e.why, left: e.left }; m.blocked.lastLeft = e.left; }
      }
      m.idx = s.events.length;
      m.wildOwned = s.barbarians.wild.filter(id => s.provinces[id].ownerId).length;
      m.wildLeft = Object.keys(s.barbarians.lands || {}).filter(id => s.provinces[id] && s.provinces[id].ownerId == null).length;
      m.history = s.barbarians.history;
      m.guardHeld = (s.barbarians.guardians || []).filter(id => s.provinces[id].ownerId).length; m.islesHeld = ['s44','s45','s46','s47','s48'].filter(id => s.provinces[id]?.ownerId).length;
    };
    const t = performance.now();
    let g;
    try { g = playBattery(`v22-${difficulty}-${profil}-${i}`, { player: true, nation, difficulty, invariants: false, saveChecks: 0, onDay, ...PROFILS[profil] }); }
    catch (err) { out.push({ i, nation, error: String(err) }); continue; }
    const won = (g.reason === 'conquest' || g.reason === 'capitals' || g.reason === 'last-nation' || g.reason === 'turn-limit' || g.reason === 'peace') ? g.winnerId === nation : g.reason === 'alliance';
    out.push({ i, nation, reason: g.reason, winner: g.winnerId, won, endDay: g.endDay, rank: g.playerRank, error: g.error, ms: Math.round(performance.now() - t),
      provincesEnd: g.provinces?.[nation] ?? null, guardFirst: m.guardFirst, guardFirstBy: m.guardFirstBy, guardHeld: m.guardHeld, isleFirst: m.isleFirst, islesHeld: m.islesHeld, landings: m.landings, attacks: m.attacks, firstTake: m.firstTake, wildOwned: m.wildOwned, blocked: m.blocked, wildLeft: m.wildLeft, invasions: (m.history || []).filter(h => !h.postponed), postponed: (m.history || []).filter(h => h.postponed).length, noBorder: (m.history || []).filter(h => h.blocked === 'no-border').length });
  }
  writeFileSync(opt('sortie'), JSON.stringify(out));
}

async function chef() {
  const n = Number(opt('n') || 40), procs = Number(opt('processus') || 2), tag = opt('etiquette') || 'v19';
  const cartes = (opt('cartes') || 'supercarte').split(','), profils = (opt('profils') || 'batisseur,opportuniste,fonceur,passif').split(','), diffs = (opt('difficultes') || 'normal,facile,difficile').split(',');
  const jobs = [];
  for (const carte of cartes) for (const d of diffs) for (const p of profils) jobs.push({ carte, difficulte: d, profil: p, n });
  const dir = join(tmpdir(), `arken-v22-${tag}`); mkdirSync(dir, { recursive: true });
  const CHUNK = 5, tasks = [];
  for (const j of jobs) for (let a = 0; a < j.n; a += CHUNK) tasks.push({ ...j, de: a, a: Math.min(j.n, a + CHUNK), file: join(dir, `${j.carte}-${j.difficulte}-${j.profil}-${a}.json`) });
  let next = 0, done = 0; const t0 = Date.now();
  await new Promise(res => {
    const launch = () => {
      if (next >= tasks.length) { if (done === tasks.length) res(); return; }
      const k = tasks[next++];
      if (existsSync(k.file)) { done++; launch(); if (done === tasks.length) res(); return; }
      const p = spawn(process.execPath, ['--max-old-space-size=2500', fileURLToPath(import.meta.url), '--travail', `--carte=${k.carte}`, `--difficulte=${k.difficulte}`, `--profil=${k.profil}`, `--de=${k.de}`, `--a=${k.a}`, `--sortie=${k.file}`], { stdio: ['ignore', 'ignore', 'inherit'] });
      p.on('exit', code => { done++; console.error(`${code ? 'ÉCHEC ' : ''}${done}/${tasks.length} ${k.carte} ${k.difficulte} ${k.profil} ${k.de}-${k.a} (${Math.round((Date.now() - t0) / 1000)} s)`); launch(); if (done === tasks.length) res(); });
    };
    for (let i = 0; i < procs; i++) launch();
  });
  const resultats = {};
  for (const j of jobs) {
    const games = tasks.filter(k => k.carte === j.carte && k.difficulte === j.difficulte && k.profil === j.profil).flatMap(k => existsSync(k.file) ? JSON.parse(readFileSync(k.file, 'utf8')) : []);
    resultats[`${j.carte} ${j.difficulte} ${j.profil}`] = resume(games);
  }
  const file = join(HERE, `resultats-${tag}.json`);
  writeFileSync(file, JSON.stringify({ date: new Date().toISOString().slice(0, 10), version: JSON.parse(readFileSync(join(HERE, '../../package.json'), 'utf8')).version, secondes: Math.round((Date.now() - t0) / 1000), resultats }, null, 1));
  console.error(`écrit ${file}`);
  for (const [k, r] of Object.entries(resultats)) console.log(k.padEnd(32), JSON.stringify({ g: r.joueur.gagne, el: r.joueur.elimine, dur: r.duree.victoiresMoyenneAns, inv: r.invasions.parPartie, cible1: r.invasions.cibleEnTetePct, perdues: r.invasions.provincesPerduesMoyenne, plus4: r.invasions.plusDe4Pct, iaPerdues: r.barbares.iaAttaquesPerduesPct, prise6ans: r.barbares.priseSiPlusDe6AnsPct, retenue: r.retenue.pct, sansFrontiere: r.invasions.bloqueesSansFrontiere, dureeMed: r.duree.medianeAns, chronoRetenue: r.retenue.finChronoPct, fins: r.fins, err: r.erreurs, gardiens: r.gardiens, iles: r.ilesBarbares, deb: r.debarquementsParPartie, nations: Object.fromEntries(Object.entries(r.parNation).map(([k, v]) => [k, v.gagne])) }));
}

function resume(games) {
  const ok = games.filter(g => !g.error), n = ok.length || 1, pct = f => round(100 * ok.filter(f).length / n);
  const wins = ok.filter(g => g.won), inv = ok.flatMap(g => g.invasions || []), long = ok.filter(g => g.endDay > 6 * 365);
  const ia = ok.reduce((o, g) => ({ won: o.won + (g.attacks?.ia.won || 0), lost: o.lost + (g.attacks?.ia.lost || 0) }), { won: 0, lost: 0 });
  const pl = ok.reduce((o, g) => ({ won: o.won + (g.attacks?.joueur.won || 0), lost: o.lost + (g.attacks?.joueur.lost || 0) }), { won: 0, lost: 0 });
  const done = inv.filter(h => h.outcome);
  return {
    parties: games.length, erreurs: games.length - ok.length + ok.filter(g => g.reason === 'erreur').length,
    joueur: { gagne: pct(g => g.won), elimine: pct(g => g.reason === 'player-eliminated'), rangMoyen: round(mean(ok.map(g => g.rank || 5)), 2) },
    duree: { medianeAns: round(median(ok.map(g => g.endDay)) / 365), victoiresMoyenneAns: round(mean(wins.map(g => g.endDay)) / 365, 2), victoiresMedianeAns: round(median(wins.map(g => g.endDay)) / 365, 1) },
    invasions: { total: inv.length, parPartie: round(inv.length / n, 2), reportsParPartie: round(mean(ok.map(g => g.postponed || 0)), 2), bloqueesSansFrontiere: ok.reduce((x, g) => x + (g.noBorder || 0), 0), bloqueesSansFrontiereParPartie: round(mean(ok.map(g => g.noBorder || 0)), 2), cibleEnTetePct: round(100 * inv.filter(h => h.topAtLaunch).length / Math.max(1, inv.length)),
      cibleJoueurPct: round(100 * inv.filter(h => ok.some(g => g.invasions?.includes(h) && g.nation === h.targetId)).length / Math.max(1, inv.length)),
      provincesPerduesMoyenne: round(mean(done.map(h => h.taken.length)), 2), plusDe4Pct: round(100 * done.filter(h => h.taken.length > 4).length / Math.max(1, done.length)),
      zeroPct: round(100 * done.filter(h => !h.taken.length).length / Math.max(1, done.length)),
      issues: done.reduce((o, h) => (o[h.outcome] = (o[h.outcome] || 0) + 1, o), {}) },
    barbares: { iaAttaques: ia.won + ia.lost, iaPrises: ia.won, iaAttaquesPerduesPct: round(100 * ia.lost / Math.max(1, ia.won + ia.lost)), joueurPrises: pl.won, joueurEchecs: pl.lost,
      partiesPlusDe6Ans: long.length, priseSiPlusDe6AnsPct: round(100 * long.filter(g => g.firstTake !== null).length / Math.max(1, long.length)), premierePriseMedianeAns: round(median(ok.filter(g => g.firstTake !== null).map(g => g.firstTake)) / 365, 1),
      terresTenuesFinMoyenne: round(mean(ok.map(g => g.wildOwned || 0)), 1) },
    fins: ok.reduce((o, g) => (o[g.reason] = (o[g.reason] || 0) + 1, o), {}),
    // V19.1 : victoire retenue par les Barbares — parties concernées, fin au chrono malgré tout (dernières terres barbares),
    // délai entre la condition remplie et la fin ; équité : victoires du joueur par nation de départ.
    retenue: (() => { const b = ok.filter(g => g.blocked); const chrono = b.filter(g => g.reason === 'turn-limit');
      return { parties: b.length, pct: round(100 * b.length / n), joueur: b.filter(g => g.blocked.nationId === g.nation).length, finChrono: chrono.length, finChronoPct: round(100 * chrono.length / n),
        delaiMedianJours: Math.round(median(b.filter(g => g.reason !== 'turn-limit').map(g => g.endDay - g.blocked.day))), terresRestantesChrono: chrono.map(g => g.wildLeft) }; })(),
    gardiens: { prisePct: pct(g => g.guardFirst !== null), premierePriseMedianeAns: round(median(ok.filter(g => g.guardFirst !== null).map(g => g.guardFirst)) / 365, 1),
      parJoueurPct: pct(g => g.guardFirstBy === g.nation), tenuesFinMoyenne: round(mean(ok.map(g => g.guardHeld || 0)), 2), toutesFinPct: pct(g => g.guardHeld === 3) },
    ilesBarbares: { prisePct: pct(g => g.isleFirst !== null), premierePriseMedianeAns: round(median(ok.filter(g => g.isleFirst !== null).map(g => g.isleFirst)) / 365, 1), tenuesFinMoyenne: round(mean(ok.map(g => g.islesHeld || 0)), 2) },
    // V22.0.1 : provinces tenues par le joueur à la fin (sur 48) : à quelle distance de la conquête totale ?
    provincesFin: (() => { const v = ok.map(g => g.provincesEnd).filter(Number.isFinite); return v.length ? { moyenne: round(mean(v), 1), mediane: median(v), max: Math.max(...v), auMoins40: round(100 * v.filter(x => x >= 40).length / v.length) } : null; })(),
    debarquementsParPartie: round(mean(ok.map(g => g.landings || 0)), 1),
    parNation: Object.fromEntries(['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'].map(id => { const gs = ok.filter(g => g.nation === id);
      return [id, { parties: gs.length, gagne: round(100 * gs.filter(g => g.won).length / Math.max(1, gs.length)), elimine: round(100 * gs.filter(g => g.reason === 'player-eliminated').length / Math.max(1, gs.length)), rang: round(mean(gs.map(g => g.rank || 5)), 2) }]; }))
  };
}
