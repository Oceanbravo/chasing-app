// Review pins for the regression fixture. Changing a roster requires a separate
// review of the ID diff. Counts alone cannot detect a lost row plus a substitute.
// This test has no role in publication or the independent 155 historical-ID gate.
import {createHash} from 'node:crypto';

const sets = {
  legacy: [183, 'cd04a9699810768547f24c83bb29526cfb62cede1c49c383363ab6f12a4a04d5'],
  combined: [188, 'b47453503102d1175ebdb33de34051aae4c4ba025379e8b90a448c9ffa9620b6'],
  upcomingDec23: [46, 'b2af38df05cbb7308e3628c55f8892e3b62defc3269757258a5497979776e9c1'],
  shortTitles: [112, '46b5b3566e4b74cd8820b1c9c000204ac73cc898da11c9a360662b2b6f83e257'],
  archives: [47, '816a5fbca8ef44e53e554dfe999f866d51e4ef40e001b9c0052ffac0d87384ca'],
  structured: [35, '252b73715c04de75f5cf79101b2c94c58691424cf0adf5db92d4895f9809824b'],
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
  return versions.length === 1 && versions[0][1] === 'chasing-v79' &&
    sw.includes('caches.open(CACHE_NAME)') && sw.includes('cache.addAll(CORE_ASSETS.map(');
}
