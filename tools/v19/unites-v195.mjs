// V19.5 — Batterie « unités » (docs/V19.5-cahier-des-charges.md) : parties complètes sur le vrai moteur (joueur simulé + 4 IA),
// pour juger le rééquilibrage des unités. Ne change aucun réglage du jeu : il mesure.
//
//   node tools/v19/unites-v195.mjs [--n=100] [--processus=2] [--etiquette=v195] [--cartes=sauvage,iles] [--profils=…] [--difficultes=normal]
//   (mode interne) --travail --carte=… --difficulte=… --profil=… --de=0 --a=10 --sortie=f.json
//
// Mesures : victoire du joueur, élimination, durée ; composition des armées des IA (or dépensé en recrues par type, et valeur
// en or des troupes tenues au bout de 5 ans et à la fin, par type) ; même chose pour le joueur simulé ; famine (IA / joueur) ;
// attaques des IA contre les Barbares (réussies / repoussées) ; erreurs.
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
const TYPES = ['infantry', 'cavalry', 'artillery', 'armor', 'warship'];
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const mean = a => a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

if (args.includes('--travail')) await travail(); else await chef();

async function travail() {
  const { playBattery } = await import('../v17/batterie-v17.9b.mjs');
  const { RULES } = await import('../../src/domain/constants.js');
  const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
  const profil = opt('profil'), difficulty = opt('difficulte');
  const unitGold = k => RULES.units[k].cost / RULES.units[k].amount;
  const zero = () => Object.fromEntries(TYPES.map(k => [k, 0]));
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const out = [];
  for (let i = Number(opt('de')); i < Number(opt('a')); i++) {
    const nation = NATIONS[i % NATIONS.length];
    const m = { idx: 0, recruits: { ia: zero(), joueur: zero() }, army5: null, barb: { won: 0, lost: 0 } };
    const armyValue = (s, who) => {
      const v = zero();
      const take = (owner, units = {}, ships = 0) => { if (!owner || (who === 'joueur') !== (owner === s.playerNationId)) return; for (const k of TYPES) v[k] += (k === 'warship' ? ships : units[k] || 0) * unitGold(k); };
      for (const p of Object.values(s.provinces)) take(p.ownerId, p.units, p.warships);
      for (const a of s.marches || []) take(a.nationId, a.units, a.warships);
      for (const t of s.transports || []) take(t.nationId, t.units, t.warships);
      return v;
    };
    const onDay = (s, g, day) => {
      for (let k = m.idx; k < s.events.length; k++) {
        const e = s.events[k];
        if (e.type === 'production-complete' && e.kind === 'unit' && TYPES.includes(e.productionType)) {
          const who = e.nationId === s.playerNationId ? 'joueur' : 'ia';
          m.recruits[who][e.productionType] += (e.amount - (e.bonus || 0)) * unitGold(e.productionType);
        }
        if (s.barbarians && (e.type === 'battle' || e.type === 'conquest') && e.defender == null && s.barbarians.lands?.[e.provinceId] && e.attacker !== s.playerNationId)
          m.barb[e.type === 'conquest' ? 'won' : 'lost']++;
      }
      m.idx = s.events.length;
      if (day === 5 * 365) {
        m.army5 = { ia: armyValue(s, 'ia'), joueur: armyValue(s, 'joueur') };
        const alive = Object.keys(s.nations).filter(id => id !== s.playerNationId && !s.nations[id].eliminated);
        m.factories5 = alive.map(id => Object.values(s.provinces).filter(p => p.ownerId === id && p.buildings?.factory).length);
      }
      m.last = s;
    };
    const t = performance.now();
    let g;
    try { g = playBattery(`v19-${difficulty}-${profil}-${i}`, { player: true, nation, difficulty, invariants: false, saveChecks: 0, onDay, ...PROFILS[profil] }); }
    catch (err) { out.push({ i, nation, error: String(err) }); continue; }
    const won = (g.reason === 'capitals' || g.reason === 'last-nation' || g.reason === 'turn-limit' || g.reason === 'peace') ? g.winnerId === nation : g.reason === 'alliance';
    const fam = g.famine || {};
    out.push({ i, nation, reason: g.reason, winner: g.winnerId, won, endDay: g.endDay, rank: g.playerRank, error: g.error, ms: Math.round(performance.now() - t),
      recruits: m.recruits, army5: m.army5, factories5: m.factories5 || [], armyEnd: m.last ? { ia: armyValue(m.last, 'ia'), joueur: armyValue(m.last, 'joueur') } : null, barb: m.barb,
      famineIa: Object.entries(fam).filter(([id]) => id !== nation).map(([, f]) => f.days), famineJoueur: fam[nation]?.days || 0 });
  }
  writeFileSync(opt('sortie'), JSON.stringify(out));
}

async function chef() {
  const n = Number(opt('n') || 100), procs = Number(opt('processus') || 2), tag = opt('etiquette') || 'v195';
  const cartes = (opt('cartes') || 'sauvage').split(','), profils = (opt('profils') || 'batisseur,opportuniste,fonceur,passif').split(','), diffs = (opt('difficultes') || 'normal').split(',');
  const jobs = [];
  for (const carte of cartes) for (const d of diffs) for (const p of profils) jobs.push({ carte, difficulte: d, profil: p, n: carte === 'iles' ? Number(opt('n-iles') || n) : n });
  const dir = join(tmpdir(), `arken-v195-${tag}`); mkdirSync(dir, { recursive: true });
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
  for (const [k, r] of Object.entries(resultats)) console.log(k.padEnd(28), JSON.stringify({ g: r.joueur.gagne, el: r.joueur.elimine, dur: r.duree, recruesIA: r.recruesIA, armee5IA: r.armee5IA, recruesJ: r.recruesJoueur, usines: r.usinesIA5ans, fam: r.famine, barb: r.barbaresIA, err: r.erreurs }));
}

function shares(list) {
  const tot = Object.fromEntries(TYPES.map(k => [k, list.reduce((n, v) => n + (v?.[k] || 0), 0)]));
  const all = Object.values(tot).reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(TYPES.map(k => [k, round(100 * tot[k] / all)]));
}

function resume(games) {
  const ok = games.filter(g => !g.error), n = ok.length || 1, pct = f => round(100 * ok.filter(f).length / n);
  const wins = ok.filter(g => g.won);
  const fi = ok.flatMap(g => g.famineIa || []);
  return {
    parties: games.length, erreurs: games.length - ok.length + ok.filter(g => g.reason === 'erreur').length,
    joueur: { gagne: pct(g => g.won), elimine: pct(g => g.reason === 'player-eliminated'), rangMoyen: round(mean(ok.map(g => g.rank || 5)), 2) },
    duree: { medianeAns: round(median(ok.map(g => g.endDay)) / 365), victoiresMoyenneAns: round(mean(wins.map(g => g.endDay)) / 365, 2) },
    // Parts (en % de l'or) par type : recrues livrées, et armée tenue au bout de 5 ans / à la fin.
    recruesIA: shares(ok.map(g => g.recruits?.ia)), recruesJoueur: shares(ok.map(g => g.recruits?.joueur)),
    orRecruesIAParPartie: Math.round(mean(ok.map(g => Object.values(g.recruits?.ia || {}).reduce((a, b) => a + b, 0)))),
    armee5IA: shares(ok.map(g => g.army5?.ia)), armeeFinIA: shares(ok.map(g => g.armyEnd?.ia)),
    usinesIA5ans: round(mean(ok.flatMap(g => g.factories5 || [])), 2),
    famine: { iaNationsPct: round(100 * fi.filter(d => d > 0).length / Math.max(1, fi.length)), iaJoursMoyens: round(mean(fi), 0), joueurPct: pct(g => g.famineJoueur > 0), joueurJoursMoyens: round(mean(ok.map(g => g.famineJoueur)), 0) },
    barbaresIA: (() => { const w = ok.reduce((a, g) => a + (g.barb?.won || 0), 0), l = ok.reduce((a, g) => a + (g.barb?.lost || 0), 0); return { prises: w, repoussees: l, perduesPct: round(100 * l / Math.max(1, w + l)) }; })(),
    fins: ok.reduce((o, g) => (o[g.reason] = (o[g.reason] || 0) + 1, o), {})
  };
}
