// V19.2 — Mesure des CARACTÈRES des dirigeants IA (docs/V19.2-cahier-des-charges.md) : parties complètes sur le vrai moteur
// (joueur simulé + 4 IA, niveau Normal), sur les deux cartes des nouvelles parties : les îles (`iles`) et le super-continent
// avec les Terres sauvages (`sauvage`). Ne change aucun réglage du jeu : il mesure.
//
//   node tools/v19/caracteres.mjs [--n=100] [--processus=2] [--etiquette=avant] [--cartes=iles,sauvage] [--profils=passif,batisseur]
//   (mode interne) --travail --carte=… --profil=… --de=0 --a=10 --sortie=f.json
//
// Par caractère (nations IA seulement) : assauts lancés contre une NATION (marches hostiles, débarquements, trahisons de
// l'intérieur), assauts contre les Barbares (à part : ce ne sont pas des agressions), par nation et par année de vie ;
// conquêtes, bâtiments par province, victoires. Par profil : victoire du joueur, caractère du vainqueur (référence de Jack :
// joueur passif → le Conquérant gagne ~30-35 % des parties).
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
  opportuniste: { playerStyle: 'opportuniste', playerEvery: 5 },
  fonceur: { playerStyle: 'fonceur', playerEvery: 3 },
  // 5 IA, parties de 7 ans : la mesure du test V17.5b (carte des îles), sans joueur.
  'ia-courte': { player: false, short: true }
};
const ARCHS = ['conquerant', 'traitre', 'heros', 'batisseur'];
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const mean = a => a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0;

if (args.includes('--travail')) await travail(); else await chef();

async function travail() {
  const { playBattery } = await import('../v17/batterie-v17.9b.mjs');
  const { archetypeOf } = await import('../../src/domain/leaders.js');
  const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
  const profil = opt('profil'), carte = opt('carte');
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const out = [];
  for (let i = Number(opt('de')); i < Number(opt('a')); i++) {
    const nation = NATIONS[i % NATIONS.length];
    const per = Object.fromEntries(NATIONS.map(id => [id, { nations: 0, barbares: 0, conquetes: 0 }]));
    let idx = 0;
    // V19.2 (relecture) : ruptures « idleBreak » du Conquérant suivies d'une guerre ou d'une attaque contre l'ex-allié dans
    // l'année ; abandons d'un allié en perdition (« ally-abandoned »).
    const brk = [], abandons = [];
    const onDay = s => {
      for (; idx < s.events.length; idx++) {
        const e = s.events[idx], p = per[e.nationId];
        // Le joueur simulé (qui décide parfois « comme une IA ») n'est pas compté : seulement les IA.
        const ia = e.nationId !== s.playerNationId || s.controllers?.[s.playerNationId] === 'ai' && profil === 'ia-courte';
        if (ia && e.type === 'alliance-broken' && s.ai?.plans?.[e.nationId]?.idleBroke?.[e.target] === s.turn) brk.push({ c: e.nationId, t: e.target, day: s.day, followed: false });
        if (ia && e.type === 'ally-abandoned') abandons.push({ by: e.nationId, arch: s.leaders?.[e.nationId]?.archetype, ally: e.target, enemy: e.enemy, day: s.day, amount: e.amount });
        for (const b of brk) if (!b.followed && s.day - b.day <= 365 && (s.diplomacy.wars || []).some(w => w.active !== false && w.participants.includes(b.c) && w.participants.includes(b.t))) b.followed = true;
        if (e.type === 'conquest' && per[e.attacker] && e.defender != null) { per[e.attacker].conquetes++; continue; }
        if (!p) continue;
        if (e.type === 'march-departed' && e.hostile) {
          const m = (s.marches || []).find(x => x.id === e.marchId);
          if (m && m.targetOwner == null) p.barbares++; else p.nations++;
        } else if (e.type === 'stationed-betrayal' && (!e.betrayer || e.betrayer === e.nationId)) p.nations++;
        else if (e.type === 'convoy-departed' && !e.returning) {
          const t = (s.transports || []).find(x => x.id === e.convoyId), owner = s.provinces[e.toId]?.ownerId;
          if (t && !t.passage && owner !== e.nationId) { if (owner) p.nations++; else if (s.barbarians?.lands?.[e.toId]) p.barbares++; }
        }
      }
    };
    let g;
    try { g = playBattery(`v192-${carte}-${profil}-${i}`, { player: true, nation, short: false, difficulty: 'normal', invariants: false, saveChecks: 0, onDay, ...PROFILS[profil] }); }
    catch (err) { out.push({ i, nation, error: String(err) }); continue; }
    const won = (g.reason === 'capitals' || g.reason === 'last-nation' || g.reason === 'turn-limit' || g.reason === 'peace') ? g.winnerId === nation : g.reason === 'alliance';
    out.push({ i, nation, player: g.player, reason: g.reason, winner: g.winnerId, winnerArch: g.winnerArch, won, endDay: g.endDay, error: g.error,
      ruptures: brk.map(b => b.followed), abandons, conquests: g.conquests,
      ia: NATIONS.filter(id => id !== g.player).map(id => ({ id, arch: g.leaders[id], ...per[id], jours: g.alive[id], provinces: g.provinces[id] })) });
  }
  writeFileSync(opt('sortie'), JSON.stringify(out));
}

async function chef() {
  const n = Number(opt('n') || 100), procs = Number(opt('processus') || 2), tag = opt('etiquette') || 'essai';
  const cartes = (opt('cartes') || 'iles,sauvage').split(','), profils = (opt('profils') || 'passif,batisseur').split(',');
  const jobs = [];
  for (const carte of cartes) for (const p of profils) jobs.push({ carte, profil: p, n });
  const dir = join(tmpdir(), `arken-v192-${tag}`); mkdirSync(dir, { recursive: true });
  const CHUNK = 5, tasks = [];
  for (const j of jobs) for (let a = 0; a < j.n; a += CHUNK) tasks.push({ ...j, de: a, a: Math.min(j.n, a + CHUNK), file: join(dir, `${j.carte}-${j.profil}-${a}.json`) });
  let next = 0, done = 0; const t0 = Date.now();
  await new Promise(res => {
    const launch = () => {
      if (next >= tasks.length) { if (done === tasks.length) res(); return; }
      const k = tasks[next++];
      if (existsSync(k.file)) { done++; launch(); if (done === tasks.length) res(); return; } // reprise après coupure
      const p = spawn(process.execPath, ['--max-old-space-size=2500', fileURLToPath(import.meta.url), '--travail', `--carte=${k.carte}`, `--profil=${k.profil}`, `--de=${k.de}`, `--a=${k.a}`, `--sortie=${k.file}`], { stdio: ['ignore', 'ignore', 'inherit'] });
      p.on('exit', code => { done++; console.error(`${code ? 'ÉCHEC ' : ''}${done}/${tasks.length} ${k.carte} ${k.profil} ${k.de}-${k.a} (${Math.round((Date.now() - t0) / 1000)} s)`); launch(); if (done === tasks.length) res(); });
    };
    for (let i = 0; i < procs; i++) launch();
  });
  const resultats = {};
  const load = f => tasks.filter(f).flatMap(k => existsSync(k.file) ? JSON.parse(readFileSync(k.file, 'utf8')) : []);
  for (const j of jobs) resultats[`${j.carte} normal ${j.profil}`] = resume(load(k => k.carte === j.carte && k.profil === j.profil));
  resultats['tout'] = resume(load(() => true));
  const file = join(HERE, `resultats-v192-${tag}.json`);
  writeFileSync(file, JSON.stringify({ date: new Date().toISOString().slice(0, 10), version: JSON.parse(readFileSync(join(HERE, '../../package.json'), 'utf8')).version, secondes: Math.round((Date.now() - t0) / 1000), resultats }, null, 1));
  console.error(`écrit ${file}`);
  for (const [k, r] of Object.entries(resultats)) console.log(k.padEnd(26), JSON.stringify({ assauts: r.assautsNations, parAn: r.assautsParAn, ecart: r.ecartVsTraitre, vainq: r.vainqueurPct, joueur: r.joueurGagnePct, ruptures: r.rupturesConquerant, abandons: r.abandons, sansConquete: r.partiesSansConquetePct, err: r.erreurs }));
}

export function resume(games) {
  const ok = games.filter(g => !g.error && g.ia), n = ok.length || 1;
  const ns = a => ok.flatMap(g => g.ia.filter(x => x.arch === a));
  const att = Object.fromEntries(ARCHS.map(a => [a, round(mean(ns(a).map(x => x.nations)), 2)]));
  const perYear = Object.fromEntries(ARCHS.map(a => { const l = ns(a); return [a, round(l.reduce((t, x) => t + x.nations, 0) / Math.max(1, l.reduce((t, x) => t + x.jours, 0) / 365), 2)]; }));
  return {
    parties: games.length, erreurs: games.length - ok.length + ok.filter(g => g.reason === 'erreur').length,
    nationsParCaractere: Object.fromEntries(ARCHS.map(a => [a, ns(a).length])),
    assautsNations: att, assautsParAn: perYear,
    ecartVsTraitre: { conquerant: round(100 * (att.conquerant / att.traitre - 1)), batisseur: round(100 * (att.batisseur / att.traitre - 1)), heros: round(100 * (att.heros / att.traitre - 1)) },
    assautsBarbares: Object.fromEntries(ARCHS.map(a => [a, round(mean(ns(a).map(x => x.barbares)), 2)])),
    conquetes: Object.fromEntries(ARCHS.map(a => [a, round(mean(ns(a).map(x => x.conquetes)), 2)])),
    vainqueurPct: Object.fromEntries([...ARCHS, 'joueur'].map(a => [a, round(100 * ok.filter(g => a === 'joueur' ? g.player && g.winner === g.player : g.winner !== g.player && g.winnerArch === a).length / n)])),
    joueurGagnePct: round(100 * ok.filter(g => g.player && g.won).length / n),
    fins: ok.reduce((o, g) => (o[g.reason] = (o[g.reason] || 0) + 1, o), {}),
    // V19.2 (Jack, 15/12) : parties où aucune province n'a changé de main (le Conquérant lié à tous, sans plafond d'alliances).
    partiesSansConquetePct: round(100 * ok.filter(g => g.conquests === 0).length / n, 1),
    // V19.2 (relecture) : ruptures du Conquérant (idleBreak) et part suivie d'une guerre contre l'ex-allié dans l'année.
    rupturesConquerant: (() => { const r = ok.flatMap(g => g.ruptures || []); return { total: r.length, parPartie: round(r.length / n, 2), suiviesDeGuerrePct: round(100 * r.filter(Boolean).length / Math.max(1, r.length)) }; })(),
    // V19.2 (Jack, 14/12) : abandons d'un allié en perdition.
    abandons: (() => { const a = ok.flatMap(g => g.abandons || []); return { total: a.length, partiesAvecAbandonPct: round(100 * ok.filter(g => (g.abandons || []).length).length / n), parCaractere: a.reduce((o, x) => (o[x.arch || 'joueur'] = (o[x.arch || 'joueur'] || 0) + 1, o), {}) }; })()
  };
}
