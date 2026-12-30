# DATA-AUTOPUBLISH-01 PoC (isolated, not deployed)
Split: fixed code allowlist (102 pin, unchanged) vs dynamic data generations.
Public: current.json manifest -> immutable generations/<gen>/{events.json,calendar.ics,manifest.json}.
Admission: AUTO approved source/method/fields/rights/time; REVIEW unknown/conflict; DENY hold/withdrawn/restricted.
Atomic switch: write generation fully, verify hash, rename current.json (CAS via expectedPrev). Failure keeps previous.
Scheduling proposal (not enabled): 15-min GitHub Actions cron in a separate data-only repo; writer token scoped to that repo only, no main/code write; Workers/Pages serve static generations. Existing Actions free for public repo; private repo minutes quota must be checked before enabling. No new credentials created in PoC.
