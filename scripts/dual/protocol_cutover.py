"""Add a protocol boundary to an isolated overlay export; never publish or approve.
Usage: protocol_cutover.py OVERLAY_EXPORT LEGACY_EXPORT LEGACY_IDS_JSON
The caller must supply a nonempty explicit subset for private rehearsal or separately
reviewed legacy admission. This script cannot confer data rights.
Run after overlay.py and fixed calendar generation, before re-pinning.
"""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

root, old, ids_file = map(lambda x: Path(x).resolve(), sys.argv[1:4])
assert root != old and not (root / '.git').exists(), 'disposable export required'
assert not (root / 'data/releases').exists(), 'do not overwrite a prior release'
def edit(name, a, b, count=None):
    path = root / name
    s = path.read_text()
    n = s.count(a)
    assert n > 0 and (count is None or n == count), (name, a, n)
    path.write_text(s.replace(a, b))
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

sw = (root / 'sw.js').read_text()
rev = int(re.search(r"const CACHE_NAME = 'chasing-v([0-9]+)'", sw).group(1))
assert rev > 90
tag = f'v{rev}'
path = f'data/releases/{tag}/events.json'
module = f'assets/catalog-{tag}.mjs'
db_names = ('chasing-db-ver', 'chasing-db', 'chasing-approved-catalog-v3',
            'chasing-events-cached-at')
legacy_ids = json.loads(ids_file.read_text())
assert isinstance(legacy_ids, list) and legacy_ids and all(isinstance(x,str) for x in legacy_ids)
assert len(set(legacy_ids)) == len(legacy_ids)
snapshot_path = root / 'data/events.json'
snap = json.loads(snapshot_path.read_bytes())
old_ids = {x['id'] for x in json.loads((old/'data/events.json').read_bytes())['events']}
modern = {x['id']:x for x in snap['events']}
assert set(legacy_ids) <= old_ids & modern.keys(), 'legacy subset must be a current projection of known legacy IDs'
# No timestamp, membership requirement, ticket node, session, end or claimed
# availability is copied into the legacy protocol. Old format needs nonempty rows.
rows = []
for key in legacy_ids:
    e = modern[key]
    row = {k:e[k] for k in ('id','star','date','city','scope','category','title','location','sourceUrl','official_url') if k in e}
    row.update(time='未公布', desc='舊版相容資料：時間請查閱官方公告。', ticket_url='',
               route=[], guide={'checklist':[],'security':[]})
    rows.append(row)
legacy = {k:snap[k] for k in ('updatedAt','autoFetchedAt','manualVerifiedAt') if k in snap}
legacy.update(source='舊版相容事實投影；詳細時間請使用新版。', stars=sorted({r['star'] for r in rows}),events=rows)
modern_path = root/path
modern_path.parent.mkdir(parents=True,exist_ok=False)
shutil.copyfile(snapshot_path,modern_path)
snapshot_path.write_text(json.dumps(legacy,ensure_ascii=False,indent=2)+'\n')
# The old document may lazy-load its original module after the release:
# a query suffix alone is NOT a distinct static asset.
shutil.copyfile(root/'assets/catalog.mjs',root/module)
shutil.copyfile(old/'assets/catalog.mjs',root/'assets/catalog.mjs')
edit(module, "verifiedJSON('data/events.json'", f"verifiedJSON('{path}'", 1)
edit(module, "const url=new URL('../data/events.json',import.meta.url);", f"const url=new URL('../{path}',import.meta.url);",1)
edit(module, "'chasing-approved-catalog-v3'", f"'chasing-approved-catalog-{tag}'",1)
old_shell_hash = digest(root/'index.html')
edit('index.html','assets/catalog.mjs?reader=2',module)
edit('index.html',"const SHARED_EVENTS_URL = 'data/events.json'",f"const SHARED_EVENTS_URL = '{path}'",1)
# Separate ONLY public event-catalog storage; do not rename favorites, user identity,
# account settings, drafts, theme, or other feature storage.
for key in db_names:
    new_key = 'chasing-approved-catalog-'+tag if key=='chasing-approved-catalog-v3' else key+'-'+tag
    edit('index.html',repr(key),repr(new_key))
# Preserve update-prompt behavior already present on old/new pages. Activation
# never calls WindowClient.navigate; only the user's existing refresh button reloads.
sw=sw.replace('assets/catalog.mjs?reader=2',module)
sw=sw.replace('/data/events.json','/'+path).replace("'./data/events.json'",repr('./'+path))
sw=sw.replace(f"if(url.pathname.endsWith('/{path}')||url.pathname.includes('/calendar/'))return;",
    f"if(url.pathname.endsWith('/{path}')||url.pathname.endsWith('/data/events.json')||url.pathname.endsWith('/assets/catalog.mjs')||url.pathname.includes('/calendar/'))return;")
sw,n=re.subn(r'async function migrate\(\)\{.*?\n\}\n(?=self.addEventListener)', '', sw, flags=re.S)
assert n==1
sw,n=re.subn(r"    if\(keys.some\(k=>/\^chasing-v\[0-9\]\+\$/\.test\(k\)&&k!==CACHE_NAME\)\)await migrate\(\);\n",'',sw)
assert n==1 and 'client.navigate(' not in sw and 'await migrate()' not in sw
assert sw.count(old_shell_hash)==1
(root/'sw.js').write_text(sw.replace(old_shell_hash,digest(root/'index.html')))
# Explicit closure edges support the old shell; both protocol files remain under
# normal exact pins, MIME, HOLD and approval gates. Never exempt them from validation.
edit('scripts/build-public-release.mjs',"  add('manifest.webmanifest', 'index.html link[rel=manifest]');",
    "  add('manifest.webmanifest', 'index.html link[rel=manifest]');\n"
    "  add('assets/catalog.mjs', 'legacy reader compatibility');\n"
    "  add('data/events.json', 'legacy date-only compatibility');",1)
edit('scripts/build-public-release.mjs', "for (const req of ['./data/events.json',",f"for (const req of ['./{path}',",1)
# The archived calendar and state must continue to use the exact modern bytes.
# Do not redirect calendar generation to the downlevel date-only compatibility file.
edit('scripts/check-calendar.mjs', "'data/events.json'",repr(path),2)
edit('scripts/generate-calendar-ics.mjs', "'data/events.json'",repr(path),1)
print(json.dumps({'revision':rev,'legacyRows':len(rows),'modernRows':len(modern),
    'legacySHA256':digest(snapshot_path),'modernSHA256':digest(modern_path),
    'legacyModuleSHA256':digest(root/'assets/catalog.mjs'),'modernModuleSHA256':digest(root/module)}))
