// PUBLICATION-ISOLATION-REPAIR-03 — canonical public-path rules, shared by
// the builder (allowlist validation) and the simulated serving layer in
// tests. The real hosting layer (Pages/Cloudflare) must enforce the same
// rules before any formal switch; until then this module is the contract.
//
// Default-deny: a request is served ONLY if, after stripping the site base
// ('' for root hosting, '/chasing-app' for subpath hosting), the raw path
// is byte-for-byte one of the allowlisted relative paths, or the site root
// itself ('' / 'index.html' -> index.html). Everything else is denied,
// including shapes that case-insensitive or normalizing file systems and
// static hosts would silently alias onto a real file:
//   * case variants            INDEX.HTML, Data/Events.json
//   * URL encoding             %69ndex.html, %2e%2e/, ..%2f, %5c, double %252e
//   * dot segments             ./index.html, assets/./travel.js, a/../b
//   * empty segments           //index.html, assets//travel.js
//   * trailing slash / index   index.html/, assets/, assets/index.html
//   * backslash, NUL, control  assets\travel.js
// Methods other than GET/HEAD are denied for every path; GET/HEAD on a
// denied path is denied exactly the same way (HEAD is not a loophole).

export function canonicalAllowlistPathError(p) {
  if (typeof p !== 'string' || !p) return 'empty path';
  if (p.includes('\0') || /[\x00-\x1f\x7f]/.test(p)) return 'control character';
  if (p.includes('\\')) return 'backslash';
  if (p.includes('%')) return 'url-encoded segment';
  if (p.includes('*') || p.includes('?') || p.includes('#')) return 'wildcard/query/fragment';
  if (p.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)) return 'absolute path';
  if (p.endsWith('/')) return 'trailing slash';
  const segs = p.split('/');
  if (segs.some((s) => s === '')) return 'empty segment (double slash)';
  if (segs.some((s) => s === '.' || s === '..')) return 'dot segment alias';
  if (segs.some((s) => s.startsWith('.'))) return 'hidden segment';
  // Canonical form must be itself: no normalization may change the path.
  const norm = segs.join('/');
  if (norm !== p) return 'non-canonical path';
  return null;
}

// Resolve one HTTP request against the allowlist set.
// rawUrl: origin-form request target as received (NOT decoded).
// basePath: '' (root site) or '/chasing-app' (subpath site, no trailing /).
// Returns { status, path } where path is the allowlisted relative path to
// serve on 200, else null. HEAD is served like GET minus body (caller).
export function resolvePublicRequest({ method, rawUrl, basePath = '', allowSet }) {
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, path: null };
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/')) return { status: 404, path: null };
  const rawPath = rawUrl.split(/[?#]/)[0];
  // Any encoding at all is denied: allowlisted paths need no encoding, so
  // %XX can only be an alias attempt (incl. double-encoding %252e).
  if (rawPath.includes('%') || rawPath.includes('\\') || /[\x00-\x1f\x7f]/.test(rawPath)) {
    return { status: 404, path: null };
  }
  let rest = rawPath;
  if (basePath) {
    if (rest === basePath) rest = '/';
    else if (rest.startsWith(basePath + '/')) rest = rest.slice(basePath.length);
    else return { status: 404, path: null };
  }
  if (rest === '/' || rest === '/index.html') return { status: 200, path: 'index.html' };
  const rel = rest.slice(1);
  if (canonicalAllowlistPathError(rel)) return { status: 404, path: null };
  // Exact, case-sensitive membership. On a case-insensitive filesystem the
  // caller must still use this result, never the raw request path, to open
  // the file — that is what closes the case/alias bypass.
  if (!allowSet.has(rel)) return { status: 404, path: null };
  return { status: 200, path: rel };
}
