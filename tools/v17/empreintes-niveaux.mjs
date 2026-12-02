// V17.19 — Empreintes des parties temps réel par niveau : prouve qu'un réglage réservé au niveau Facile ne change RIEN
// en Normal ni en Difficile (même partie, à l'octet près).
//
//   node tools/v17/empreintes-niveaux.mjs [jours=1500] [--niveaux=normal,difficile] [--ecrire=fichier.json] [--verifier=fichier.json]
//
// Pour chaque niveau : 10 graines × (IA seules, puis joueur simulé sur une nation tournante qui décide comme une IA), on joue
// `jours` jours et l'on garde l'empreinte (FNV-1a) de la sauvegarde encodée, tous les 250 jours.
import { readFileSync, writeFileSync } from 'node:fs';
import { arkenV9Map as map } from '../../src/map/arken-v9-map.js';
import { advanceDay, aiNationOfDay, answerSeaContact, createRealtimeGame, pendingSeaContacts } from '../../src/domain/game-engine.js';
import { encodeSave } from '../../src/persistence/save-codec.js';

const NATIONS = map.nations.map(n => n.id);
const hash = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };

export function fingerprints({ days = 1500, levels = ['normal', 'difficile'], seeds = 10 } = {}) {
  const out = {};
  for (const difficulty of levels) for (let i = 0; i < seeds; i++) for (const player of [false, true]) {
    const nation = NATIONS[i % 5], s = createRealtimeGame({ map, playerNationId: nation, seed: `niv-${i}`, difficulty });
    for (const id of NATIONS) s.controllers[id] = player && id === nation ? 'human' : 'ai';
    const marks = [];
    while (!s.gameOver && s.day < days) {
      for (const c of [...pendingSeaContacts(s)]) answerSeaContact(s, { contactId: c.id, engage: false });
      const human = player && aiNationOfDay(s, s.day) === nation;
      if (human) s.controllers[nation] = 'ai';
      try { advanceDay(s, map); } finally { if (human) s.controllers[nation] = 'human'; }
      if (s.day % 250 === 0) marks.push(hash(encodeSave(s)));
    }
    marks.push(hash(encodeSave(s)));
    out[`${difficulty}/${i}/${player ? 'joueur' : 'ia'}`] = marks.join(' ');
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const args = process.argv.slice(2), opt = k => args.find(a => a.startsWith(`--${k}=`))?.split('=')[1];
  const days = Number(args.find(a => !a.startsWith('--')) || 1500), levels = (opt('niveaux') || 'normal,difficile').split(',');
  const got = fingerprints({ days, levels });
  if (opt('ecrire')) writeFileSync(opt('ecrire'), JSON.stringify({ jours: days, empreintes: got }, null, 1));
  if (opt('verifier')) {
    const ref = JSON.parse(readFileSync(opt('verifier'), 'utf8')).empreintes;
    const diff = Object.keys(got).filter(k => ref[k] !== got[k]);
    console.log(diff.length ? `DIFFÉRENT (${diff.length} sur ${Object.keys(got).length}) : ${diff.join(', ')}` : `IDENTIQUE : ${Object.keys(got).length} parties sur ${Object.keys(got).length}`);
    process.exitCode = diff.length ? 1 : 0;
  } else console.log(JSON.stringify(got, null, 1));
}
