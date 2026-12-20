// V19.4 — Mesure de la surface touchable de chaque province (docs/V19.4-cahier-des-charges.md).
// node tools/carte/mesure-touchable.mjs [--avant] [--toutes]
//   --avant  : pastilles NON touchables, taille V19.1.1 (mesure d'avant la V19.4 : seule l'aire libre compte)
//   --toutes : liste toutes les provinces (sinon : les 12 plus petites de chaque carte et celles sous les seuils)
import { arkenV9Map } from '../../src/map/arken-v9-map.js';
import { continentMap } from '../../src/map/arken-v18-continent.js';
import { continentMapV19, continentMapV191 } from '../../src/map/maps.js';
import { measureTouch, touchFailures, TOUCH_THRESHOLDS } from '../../src/presentation/map-touch.js';

export const MAPS = [['Super-continent V19.1 (anneau, nouvelles parties)', continentMapV191], ['Îles', arkenV9Map],
  ['Super-continent V19 (sauvegardes V19)', continentMapV19], ['Super-continent V18.1 (sauvegardes V18)', continentMap]];
export const capitalsOf = m => new Set(Object.values(m.capitals || {}).length ? Object.values(m.capitals) : m.nations.map(n => m.provinces.find(p => p.initialOwner === n.id)?.id));
export const flagsOf = m => new Set(m.provinces.filter(p => p.stronghold).map(p => p.id));
if (import.meta.url === `file://${process.argv[1]}`) {
  const avant = process.argv.includes('--avant'), all = process.argv.includes('--toutes');
  console.log(`Seuils : ${JSON.stringify(TOUCH_THRESHOLDS)} ${avant ? '(mesure AVANT : pastilles non touchables)' : ''}`);
  for (const [label, m] of MAPS) {
    const r = Object.values(measureTouch(m, { capitals: capitalsOf(m), flags: flagsOf(m), badges: !avant })).sort((a, b) => a.square - b.square);
    console.log(`\n## ${label} — ${m.provinces.length} provinces`);
    console.log('| province | aire px² | carré inscrit | touchable px² | carré touchable | libre px² | carré libre | seuils |');
    console.log('|---|---|---|---|---|---|---|---|');
    for (const x of r.filter((x, i) => all || i < 12 || touchFailures(x).length)) {
      const f = touchFailures(x);
      console.log(`| ${x.id} ${x.name} | ${x.area} | ${x.square} | ${x.touchable} | ${x.touchSquare} | ${x.free} | ${x.freeSquare} | ${f.length ? '✗ ' + f.join(', ') : 'ok'} |`);
    }
  }
}
