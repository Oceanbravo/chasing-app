// Review pins for the regression fixture. Changing a roster requires a separate
// review of the ID diff. Counts alone cannot detect a lost row plus a substitute.
// Expected disjoint legacy roster includes both #106 rows. Four reserved IDs
// cannot also appear in legacy. Check unfiltered inputs, never dedupe fixtures.
// This test has no role in publication or the independent 155 historical-ID gate.
import {createHash} from 'node:crypto';

const sets = {
  legacy: [185, 'b5e72f58c5ca8acda3fc410a2ae23a0bfd96dd5bd28061e24527d8b5198ff3cb'],
  combined: [190, 'b4b01da46a85b6db116bb9408135e68308e47c0ef41f30666e49a40346b948ce'],
  upcomingDec23: [48, '836e3d96690054c9cd28f4b5f8530913a020cc2e3dcba7a723792e62dba4bab4'],
  shortTitles: [114, '3b8bcf76b11207f05c0937b17016a87685ff382a41d58eb0d7535e2614fe40c7'],
  archives: [47, '816a5fbca8ef44e53e554dfe999f866d51e4ef40e001b9c0052ffac0d87384ca'],
  structured: [37, '6de88e0f035bd713119685346268083a0a6f39754a33125a66d280ea9810850e'],
};
export function matchesRoster(rows, name, key='id') {
  const [count, expected] = sets[name];
  if (!Array.isArray(rows) || rows.length !== count) return false;
  const ids = rows.map(row => row[key]).sort();
  return ids.every(id => typeof id === 'string' && id.trim()) &&
    new Set(ids.map(id=>id.toLowerCase())).size === count &&
    createHash('sha256').update(JSON.stringify(ids)).digest('hex') === expected;
}

// Pin the active declaration, not an old comment or a substring of v770.
// Check cache construction too. Feature-specific checks stay with each owner.
export function currentCache(sw) {
  const versions = [...sw.matchAll(/^const CACHE_NAME = '([^']+)';/gm)];
  return versions.length === 1 && versions[0][1] === 'chasing-v81' &&
    sw.includes('caches.open(CACHE_NAME)') && sw.includes('cache.addAll(CORE_ASSETS.map(');
}
