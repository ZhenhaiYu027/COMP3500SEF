# Frontend · Multi-page version

A static multi-page frontend: 13 HTML pages, one shared stylesheet, shared JavaScript,
and one page script per page. No npm, no bundler, and no live backend connection.

## Run

~~~bash
cd Frontend
python -m http.server 8000
~~~

Open http://127.0.0.1:8000/

You can also open index.html directly, but a static server is recommended because
some browsers restrict localStorage on file:// pages.

## Demo accounts

| Role | Account | Password | Note |
|---|---|---|---|
| Voter | 2023110456 | Vote@2026 | Alex Wang |
| Election officer | admin | Admin@2026 | Verification code 246810 |

## Pages and scripts

| Page | Script | Purpose |
|---|---|---|
| index.html | inline | Redirects to home / admin / login based on the session |
| login.html | pages/login.js | Voter sign-in, officer sign-in + MFA |
| register.html | pages/register.js | Voter registration (mock, stored in this browser) |
| home.html | pages/home.js | Open elections, receipts, other elections |
| elections.html | pages/elections.js | All elections + status filter |
| election.html | pages/election.js | Election details, contests, candidates |
| ballot.html | pages/ballot.js | Multi-contest ballot + confirmation dialog |
| success.html | pages/success.js | Anonymous receipt |
| results.html | pages/results.js | Results index |
| result.html | pages/result.js | Result bars; officers can preview unpublished counts |
| admin.html | pages/admin.js | Stats, turnout chart, recent activity |
| admin-elections.html | pages/admin-elections.js | Create, schedule, open, close, publish |
| admin-audit.html | pages/admin-audit.js | Audit filters and table |

## Shared files

| File | Purpose |
|---|---|
| assets/css/app.css | Design system + multi-page components |
| assets/js/config.js | Storage key, demo accounts, MFA code |
| assets/js/data.js | Four demo elections, candidates, results, audit logs |
| assets/js/core.js | Session, mock API, route guards, receipts |
| assets/js/ui.js | Header, footer, cards, chart, dialogs |

## State and reset

- localStorage key: emvs.mpa.v1
- Stores the session, receipts, registered accounts, created elections, status changes,
  published results, and extra audit entries.
- Use **Reset demo** in the footer, or run localStorage.removeItem("emvs.mpa.v1") in the console.

## Connecting a real backend

Pages only call EMVS.api.* in core.js. Once the backend implements the contract in
db/SCHEMA_V2.md, replace these functions with fetch calls; page code does not need to change:

- loginVoter / beginAdminLogin / verifyAdminMfa
- getElections / getElection / getBallot / castBallot / getVotingStatus
- getResults / getAdminOverview / createElection / setStatus / publishResults
- getAuditLogs

## Design notes

- Layout, forms, cards, tables, result bars: based on the v1 Flask design system.
- Multi-contest ballots, anonymous receipts, result publishing, MFA, audit, turnout chart: v2.
- Date fields use an in-page English calendar/time popup, not the browser's localized native picker.
- The older single-file prototype is kept separately from this multi-page build.
