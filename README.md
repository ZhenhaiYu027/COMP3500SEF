# EMVS · Complete Software Package

> COMP3500SEF · Election Management and Voting System  
> Member 6 (backend) + Member 5 (frontend) + Member 4 (database), all contained in this folder.  
> All candidates, accounts, and vote counts are course demo data.

---

## 1. One-Click Launch

Double-click the following file in this folder:

```text
start_all.bat
```

This opens two command-line windows:

- `EMVS Backend`: Python API, port `8787`
- `EMVS Frontend`: static frontend, port `5500`

Then it automatically opens:

```text
http://127.0.0.1:5500/login.html?api=http://127.0.0.1:8787/api
```

> On first launch you must include `?api=http://127.0.0.1:8787/api`, otherwise the frontend enters the original mock mode.  
> The browser saves the address, and subsequent in-page navigation continues to use that API.

---

## 2. Demo Accounts

| Role | Account | Password | Two-factor verification |
|---|---|---|---|
| Voter Alex Wang | `2023110456` | `Vote@2026` | — |
| Admin | `admin` | `Admin@2026` | `246810` |

Admin entry: select **Election officer** on the login page.

---

## 3. Current Software Directory

```text
EMVS_Complete/
├─ start_all.bat              Launch frontend and backend together
├─ start_frontend.bat         Launch frontend only
├─ Frontend/                  Original frontend (unmodified)
├─ Frontend-api/              GitHub Pages deployable version
├─ backend/                   Python Flask backend
│  ├─ app.py
│  ├─ config.py
│  ├─ store.py
│  ├─ data/emvs.db            Current runtime database (contains your election data)
│  ├─ frontend_adapter/       API adapter layer + Ballot setup page
│  ├─ docs/                   Backend documentation and screenshots
│  ├─ tests/                  Tests
│  ├─ start_backend.bat
│  └─ requirements.txt
└─ db/
   ├─ database.py             Member 4 data access layer
   ├─ schema.sql              Tables / views / triggers
   ├─ SCHEMA_V2.md
   └─ emvs.db                 Original database (preserved)
```

---

## 4. Admin Workflow

### 4.1 Enter the Admin Interface

```text
http://127.0.0.1:5500/login.html?api=http://127.0.0.1:8787/api
→ Election officer
→ admin / Admin@2026
→ MFA 246810
```

Admin pages:

| Page | Address |
|---|---|
| Overview | `http://127.0.0.1:5500/admin.html` |
| Election management | `http://127.0.0.1:5500/admin-elections.html` |
| Ballot setup / candidates | `http://127.0.0.1:5500/admin-ballot.html` |
| Audit log | `http://127.0.0.1:5500/admin-audit.html` |

### 4.2 Create a Votable Election

```text
Elections → New election
  → Ballot setup: Add contest
  → single contest: Add candidate
  → yesno contest: Add option
  → Elections: Schedule
  → Elections: Open voting
  → Voters can vote
  → Close voting
  → Publish results
```

Notes:

- A new election is `draft`, and voters cannot vote yet;
- **Open voting** is unavailable when there are no contests/candidates;
- `Publish results` can only be run after `closed`, and no further voting is allowed after publishing;
- Once `active`, the database trigger locks the ballot configuration.

---

## 5. Backend API

```text
http://127.0.0.1:8787/api
http://127.0.0.1:8787/api/health
```

- Uses Bearer Token, not Cookie;
- CORS is enabled for cross-origin, convenient for GitHub Pages;
- Admin must pass MFA to obtain an admin Token;
- For detailed endpoints, design, and tests, see [backend/README.md](backend/README.md).

---

## 6. Database and Backup

Current runtime database:

```text
backend/data/emvs.db
```

Original database:

```text
db/emvs.db
```

`backend/data/emvs.db` contains your current data such as `666` and `222`; **do not overwrite it** unless you want to reset the demo.

Backup:

```powershell
copy backend\data\emvs.db backend\data\emvs.backup.db
```

Management commands (in the `backend` directory):

```powershell
python manage.py stats
python manage.py check
python manage.py passwd admin "new long password" --mfa "new 6-digit code"
```

If the local Python is unavailable, use:

```powershell
& "C:\Users\ASUS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" manage.py stats
```

---

## 7. GitHub Pages

`Frontend-api/` is the generated deployment copy:

- The original `Frontend/` is unmodified;
- The copy adds `api-adapter.js`, `admin-ballot.html/admin-ballot.js`, `favicon.ico`, `robots.txt`;
- A Ballot setup link is added to `admin-elections.js` in the copy;
- After deploying to GitHub Pages, use:

```text
https://<user>.github.io/<repo>/login.html?api=https://<backend>/api
```

GitHub Pages only hosts static files; if the backend runs on your machine, other computers cannot access your `127.0.0.1`. To let others use it:

```text
backend/start_tunnel.bat
```

Fill the resulting HTTPS address into `?api=`.

- Detailed steps: [backend/docs/GITHUB_PAGES.md](backend/docs/GITHUB_PAGES.md)
- Backend notes: [backend/README.md](backend/README.md)

---

## 8. Testing

```powershell
cd backend
python -m unittest discover -s tests -v
```

Current results:

- Backend API tests 2/2 pass;
- Real browser cross-origin test: voter voting + admin publishing, 0 console / 0 HTTP errors;
- Screenshots: `backend/docs/screenshots/`.

---

## 9. Notes

- This folder is the organized complete runnable version; the previously scattered `Architectural.fix/Architectural` working directories are no longer the entry point.
- The original `Frontend/` and `db/` are preserved; the backend connects through the adapter layer without modifying the original frontend code.
- For production/public environments, change the admin password and MFA first, and restrict CORS.
