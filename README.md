# SkillLedger — verified student profiles with AI search

A student profile where every skill has **evidence, endorsements and a trust score** computed by the database.
Recruiters find students by *meaning* ("someone who can build a mobile app"). Students get a **PDF CV (6 templates)** and a
**portfolio website (6 designs: Editorial, Noir, Gallery, Swiss, Terminal, Monolith)**. The UI is an editorial design with **8 themes** (palette, typography and a quiet wireframe 3D form change together).

Built for the **Advanced DBMS** course. Database: **PostgreSQL 16**. Backend: Node + Express. Frontend: React + Three.js.

---

## 1. Run it (about 5 minutes)

You need **PostgreSQL 16+** and **Node 20+**.

```bash
# 1) PostgreSQL (easiest: Docker)
docker run -d --name sl-pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16

# 2) Backend: create the database, load schema + 100,000 demo students (about 1-2 minutes)
cd server
npm install
npm run db:setup          # use "npm run db:reset" to wipe and rebuild

# 3) Frontend
cd ../web
npm install
npm run build             # the API serves web/dist

# 4) Start
cd ../server
npm start                 # open http://localhost:4000
```

Developing the UI with hot reload: run `npm start` in `server/` and `npm run dev` in `web/` (http://localhost:5173).

**Settings** (environment variables, all optional)

| Variable | Default |
|---|---|
| `ADMIN_URL` (used by setup only) | `postgres://postgres:postgres@localhost:5432/postgres` |
| `DATABASE_URL` (used by the app) | `postgres://sl_app:skillledger_app@localhost:5432/skillledger` |
| `SEED_STUDENTS` | `100000` (use `5000` for a quick setup) |
| `JWT_SECRET` | dev value, change for real use |

## 2. Demo accounts (password `demo1234`)

| Role | Email |
|---|---|
| Student (Alex Rivera) | student@skillledger.dev |
| Recruiter | recruiter@skillledger.dev |
| Teacher / endorser | teacher@skillledger.dev |
| Admin | admin@skillledger.dev |

The landing page has one-click login buttons for all four.

## 3. Where each ADBMS concept lives (for your presentation)

| Concept | Where to show it |
|---|---|
| **Indexing** (B-tree, covering, GIN trigram, hash, GiST) | `db/02_schema.sql`, **Lab → Indexing**, `db/demo/01_indexing_and_explain.sql` |
| **Query optimisation** (`EXPLAIN ANALYZE`, planner choices) | **Lab → Indexing** (1000×+ speed-up), `db/demo/01_...` |
| **Transactions / ACID** | **Lab → Transactions**, `db/demo/02_transactions_acid.sql` |
| **Locking** (shared / exclusive, NOWAIT) | **Lab → Locking**, `db/demo/03_locking_and_mvcc.sql` (two terminals) |
| **MVCC / isolation levels** | **Lab → MVCC** |
| **Recovery / WAL** | **Lab → WAL**, `db/demo/04_recovery_and_wal.md` (kill the server, data survives) |
| **Role-based access** (roles, column GRANTs, row-level security) | `db/01_roles.sql`, `db/05_security.sql`, **Lab → Security**, `db/demo/05_...` |
| **Object-relational features** (composite type, enums, JSONB, ranges, INHERITS) | `db/02_schema.sql`, `db/demo/05_...` |
| **Triggers / stored functions** (trust score, audit log, versioning) | `db/03_functions.sql`, `db/04_triggers.sql`, Admin → audit log |
| **Temporal data / time travel** | `profile_history` (`tstzrange` + exclusion constraint), Dashboard → Time Travel |
| **AI search without extensions** | `search_students_ai()`: 16-dim fingerprints, GIN shortlist, cosine ranking in plain SQL |

## 4. How security works (good question for the teacher)

The Node API **never decides permissions**. For each request it runs `SET LOCAL ROLE sl_student` (or recruiter, endorser, admin, public)
and sets `app.user_id`. PostgreSQL then enforces column-level GRANTs and row-level security. A student cannot forge a trust score, even
with a bug in the API, because the database refuses.

## 5. Notes

* **PDF export** uses the browser's print dialog (choose "Save as PDF"). No headless browser needed.
* **AI search** is implemented in pure SQL (no pgvector), so it runs on any PostgreSQL 16 install.
* Tests: with the server running, `cd server && npm test` runs 45 end-to-end checks. It changes demo data, so run `npm run db:reset` afterwards.

## 6. Folder map

```
db/       01_roles  02_schema  03_functions  04_triggers  05_security  06_seed_catalog  07_seed_bulk  demo/
server/   Express API (src/routes: account, me, public, admin, lab), setup + smoke-test scripts
web/      React app (pages/, components/, themes.js, cv.css, portfolio.css)
```
