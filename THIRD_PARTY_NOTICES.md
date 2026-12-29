# Third-Party Notices

This file lists third-party software, libraries, map/data services, analytics, and external materials referenced by or used with CHASING. Each item remains subject to its own license, terms of service, and rights holders.

Nothing in this file claims ownership of third-party materials or supersedes rights granted under applicable third-party licenses. Items marked **Pending Verification** require manual confirmation before formal rights sign-off.

## Frontend Runtime Libraries & External Services

| Component | Source | Version | License / Terms | Attribution Required | Web Display | Redistribution Notes | Status |
|---|---|---|---|---|---|---|---|
| MapLibre GL JS | `unpkg.com/maplibre-gl` (loaded dynamically by `assets/venue-map.js`) | `4.7.1` (pinned) | BSD-3-Clause (verify exact dist LICENSE) | Yes (per BSD-3-Clause) | Loaded via CDN; not vendored | Not bundled in repo; CDN only | Pending Verification |
| OpenFreeMap | `tiles.openfreemap.org/styles/liberty` | Live style endpoint | OpenFreeMap Terms / MIT (verify exact terms) | Yes (`OpenFreeMap`) | Displayed in map attribution control (`assets/venue-map.js`) | Tile requests only; no tile redistribution | Pending Verification |
| OpenStreetMap Data | via OpenFreeMap | Live tiles | ODbL 1.0 | Yes (`© OpenStreetMap contributors`) | Displayed in map attribution control (`assets/venue-map.js`) | Tile requests only; no database redistribution | Pending Verification |
| Supabase (Auth / REST / Storage) | `supabase.co` (backend client via `assets/cloud-favorites.js`, `assets/profile-cloud.js`, `assets/fan-spots.js`) | Hosted service (REST API) | Apache-2.0 (client) / Service Terms | No UI attribution required for REST API | Backend API only | Hosted service; no SDK vendored | Pending Verification |
| GoatCounter | `gc.zgo.at/count.js` (`oceanbravo.goatcounter.com`) | Live script | ISC / Hosted Service Terms (verify exact terms) | Optional | Script tag in `index.html` (Founder approved 2026-12-29) | Loaded from external CDN; not vendored | Pending Verification |

## Fonts, Icons & Media

| Component | Source | Version | License / Terms | Attribution Required | Web Display | Redistribution Notes | Status |
|---|---|---|---|---|---|---|---|
| System / UI Fonts | Device OS font stack | OS-provided | OS vendor terms | No | Used via CSS font families | Not bundled in repo | N/A |
| Inline SVG UI Icons | Repository HTML/CSS | Current | CHASING original / Pending provenance check | No | Inline SVG | Check individual icon provenance | Pending Verification |
| Brand Logo & App Icons (`logo.png`, `logo-black.png`, `icons/*`) | Repository root / `icons/` | Current | CHASING original artwork (confirm AI/designer provenance) | CHASING | Web / PWA icons | Verify generation/creation provenance in private ledger | Pending Verification |

## External Event Data, Trademarks & Links

| Component | Source | Version | License / Terms | Attribution Required | Web Display | Redistribution Notes | Status |
|---|---|---|---|---|---|---|---|
| Artist, Group, Event & Venue Names | Public official announcements and factual listings | Ongoing | Respective rights holders' trademarks and terms | Source links provided where verified | Informational reference only; non-affiliation disclaimer applies | Factual data only; no affiliation or endorsement claimed | Pending Verification |
| Official Ticketing & Venue Links | External official platforms (Melon Ticket, YES24, WithLIVE, Google Maps, etc.) | Live links | Respective platform terms | Link destination labeled | Outbound links only | No scraping/mirroring license claimed | Pending Verification |
| Community-Submitted Fan Spots / Posts | User submissions (Supabase UGC) | Live | Platform moderation & user terms | Author/community label (`Fan submission · Unofficial`) | Displayed per moderation rules | Rights remain with submitters; takedown flow applies | Pending Verification |

## Notice

For the CHASING proprietary software notice covering original CHASING materials, see [LICENSE](LICENSE).
