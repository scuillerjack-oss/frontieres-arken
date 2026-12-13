// V18.5 « nourriture » (bêta de Jack du 12/12/2026) — mesure du poids des fermes et des vivres dans de vraies parties
// (joueur simulé + 4 IA, vrai moteur). Ne change aucun réglage : il mesure.
//
//   node tools/v18/nourriture-v18.mjs [--n=60] [--processus=2] [--etiquette=apres]   → lance et écrit tools/v18/resultats-nourriture-<etiquette>.json
//   (mode interne) --travail --carte=iles|continent --profil=… --de=0 --a=10 --sortie=f.json
//
// Mesures, par nation et par partie :
//  - jours de famine (en % des jours où la nation est en vie), désertions ;
//  - niveaux de ferme possédés à la fin, au 5e et au 10e an ;
//  - or engagé : fermes / troupes / autres bâtiments (entrées nouvelles de la file de production, coût réel payé) ;
//  - armée (valeur en or) moyenne, réserve de vivres moyenne en jours de consommation.
// Plus, pour le joueur simulé : victoire, rang, durée.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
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

if (args.includes('--travail')) await travail(); else await chef();

async function travail() {
  const { playBattery } = await import('../v17/batterie-v17.9b.mjs');
  const { mapById, ISLANDS_MAP_ID, CONTINENT_MAP_ID } = await import('../../src/map/maps.js');
  const { RULES } = await import('../../src/domain/constants.js');
  const { foodStatus } = await import('../../src/domain/realtime/food.js');
  const carte = opt('carte'), map = mapById(carte === 'continent' ? CONTINENT_MAP_ID : ISLANDS_MAP_ID);
  const NATIONS = map.nations.map(n => n.id), profil = opt('profil');
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const TYPES = ['infantry', 'cavalry', 'armor', 'artillery'];
  const armyGold = (s, id) => {
    let v = 0; const add = u => { for (const k of TYPES) v += (u?.[k] || 0) * RULES.units[k].cost / RULES.units[k].amount; };
    for (const p of Object.values(s.provinces)) if (p.ownerId === id) add(p.units);
    for (const x of [...(s.marches || []), ...(s.transports || []), ...(s.stationed || [])]) if (x.nationId === id) add(x.units);
    for (const b of s.battles || []) for (const e of b.attackers || []) if (e.nationId === id) add(e.units);
    return v;
  };
  const farms = (s, id) => Object.values(s.provinces).filter(p => p.ownerId === id).reduce((n, p) => n + (Number(p.buildings?.farm) || 0), 0);
  const out = [];
  for (let i = Number(opt('de')); i < Number(opt('a')); i++) {
    const nation = NATIONS[i % NATIONS.length];
    const seen = new WeakSet();
    const m = Object.fromEntries(NATIONS.map(id => [id, { alive: 0, farmGold: 0, unitGold: 0, otherGold: 0, army: [], reserveDays: [], farms5: null, farms10: null, short: 0 }]));
    const onDay = (s, g, day) => {
      for (const q of s.productionQueue || []) {
        if (seen.has(q)) continue; seen.add(q);
        const x = m[q.nationId]; if (!x) continue;
        const c = Number(q.cost) || 0;
        if (q.kind === 'building' && q.type === 'farm') x.farmGold += c; else if (q.kind === 'unit') x.unitGold += c; else x.otherGold += c;
      }
      for (const id of NATIONS) {
        if (s.nations[id].eliminated) continue;
        const x = m[id]; x.alive++;
        if (day % 10 === 0) {
          const f = foodStatus(s, id); x.army.push(armyGold(s, id));
          if (f.consumption > f.production) x.short++;
          x.reserveDays.push(f.consumption ? Math.min(365, f.reserve / f.consumption) : 365);
        }
        if (day === 365 * 5) x.farms5 = farms(s, id);
        if (day === 365 * 10) x.farms10 = farms(s, id);
      }
    };
    let g;
    try { g = playBattery(`nourriture-${carte}-${profil}-${i}`, { player: true, nation, difficulty: 'normal', invariants: false, saveChecks: 0, onDay, ...PROFILS[profil] }); }
    catch (e) { out.push({ i, error: String(e) }); continue; }
    // (playBattery garde la partie interne ; les fermes de fin sont relues dans l'état final exposé par la batterie, ou à défaut au dernier relevé)
    const nations = {};
    for (const id of NATIONS) {
      const x = m[id], fam = g.famine?.[id] || { days: 0, deserted: 0 };
      nations[id] = { player: id === nation, arch: g.leaders?.[id] || null, alive: x.alive, famineDays: fam.days, faminePct: round(100 * fam.days / Math.max(1, x.alive)), deserted: fam.deserted || 0,
        farmGold: x.farmGold, unitGold: x.unitGold, otherGold: x.otherGold, farms5: x.farms5, farms10: x.farms10, army: round(mean(x.army)), reserveDays: round(mean(x.reserveDays)),
        shortPct: round(100 * x.short / Math.max(1, x.army.length)) };
    }
    out.push({ i, nation, winner: g.winnerId, reason: g.reason, endDay: g.endDay, rank: g.playerRank, nations });
  }
  writeFileSync(opt('sortie'), JSON.stringify(out));
}

async function chef() {
  const n = Number(opt('n') || 60), procs = Number(opt('processus') || 2), tag = opt('etiquette') || 'apres';
  const dir = join(tmpdir(), `arken-nourriture-${tag}`);
  if (args.includes('--neuf')) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const jobs = [];
  for (const carte of ['iles', 'continent']) for (const profil of (opt('profils') || Object.keys(PROFILS).join(',')).split(',')) jobs.push({ carte, profil, n });
  const CHUNK = 10, tasks = [];
  for (const j of jobs) for (let a = 0; a < j.n; a += CHUNK) tasks.push({ ...j, de: a, a: Math.min(j.n, a + CHUNK), file: join(dir, `${j.carte}-${j.profil}-${a}.json`) });
  let next = 0, done = 0; const t0 = Date.now();
  await new Promise(res => {
    const launch = () => {
      if (next >= tasks.length) { if (done === tasks.length) res(); return; }
      const k = tasks[next++];
      if (existsSync(k.file)) { done++; launch(); return; }
      const p = spawn(process.execPath, ['--max-old-space-size=2500', fileURLToPath(import.meta.url), '--travail', `--carte=${k.carte}`, `--profil=${k.profil}`, `--de=${k.de}`, `--a=${k.a}`, `--sortie=${k.file}`], { stdio: ['ignore', 'ignore', 'inherit'] });
      p.on('exit', code => { done++; console.error(`${done}/${tasks.length} ${k.carte} ${k.profil} ${k.de}-${k.a}${code ? ' ÉCHEC' : ''} (${Math.round((Date.now() - t0) / 1000)} s)`); launch(); if (done === tasks.length) res(); });
    };
    for (let i = 0; i < procs; i++) launch();
  });
  const resultats = {};
  for (const j of jobs) {
    const games = tasks.filter(k => k.carte === j.carte && k.profil === j.profil).flatMap(k => existsSync(k.file) ? JSON.parse(readFileSync(k.file, 'utf8')) : []);
    resultats[`${j.carte} ${j.profil}`] = resume(games);
  }
  const file = join(HERE, `resultats-nourriture-${tag}.json`);
  writeFileSync(file, JSON.stringify({ date: '2026-12-12', version: JSON.parse(readFileSync(join(HERE, '../../package.json'), 'utf8')).version, secondes: Math.round((Date.now() - t0) / 1000), resultats }, null, 1));
  console.log(JSON.stringify(resultats, null, 1));
}

function resume(games) {
  const ok = games.filter(g => !g.error), all = ok.flatMap(g => Object.values(g.nations)), ai = all.filter(x => !x.player), pl = all.filter(x => x.player);
  const share = xs => { const f = xs.reduce((n, x) => n + x.farmGold, 0), u = xs.reduce((n, x) => n + x.unitGold, 0); return round(100 * f / Math.max(1, f + u)); };
  const famine = xs => round(mean(xs.map(x => x.faminePct)));
  return {
    parties: ok.length, erreurs: games.length - ok.length,
    victoireJoueur: round(100 * ok.filter(g => g.winner === g.nation).length / Math.max(1, ok.length)),
    rangMoyen: round(mean(ok.map(g => g.rank || 0)), 2), dureeAns: round(mean(ok.map(g => (g.endDay || 0) / 365)), 1),
    famineIA: famine(ai), famineJoueur: famine(pl), iaEnFamine10pc: round(100 * ai.filter(x => x.faminePct >= 10).length / Math.max(1, ai.length)),
    desertionsIA: round(mean(ai.map(x => x.deserted))), desertionsJoueur: round(mean(pl.map(x => x.deserted))),
    fermes5ansIA: round(mean(ai.filter(x => x.farms5 !== null).map(x => x.farms5))), fermes10ansIA: round(mean(ai.filter(x => x.farms10 !== null).map(x => x.farms10))),
    fermes5ansJoueur: round(mean(pl.filter(x => x.farms5 !== null).map(x => x.farms5))),
    partFermesIA: share(ai), partFermesJoueur: share(pl),
    armeeOrIA: round(mean(ai.map(x => x.army))), armeeOrJoueur: round(mean(pl.map(x => x.army))),
    reserveJoursIA: round(mean(ai.map(x => x.reserveDays))), deficitIA: round(mean(ai.map(x => x.shortPct)))
  };
}
