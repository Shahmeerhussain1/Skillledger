# SkillLedger — verified student profiles with AI search (MongoDB edition)

A student profile where every skill has **evidence, endorsements and a trust score**. Recruiters find students by *meaning*
("someone who can build a mobile app"). Students get a **PDF CV (6 templates)** and a **portfolio website (6 designs)**.
The UI has **8 themes** and a quiet 3D form.

Built for the **Advanced DBMS** course. Database: **MongoDB 9** (single-node replica set). Backend: Node + Express. Frontend: React + Three.js.

> This is the MongoDB rebuild of the original PostgreSQL version. Section 4 lists what changed and why.

---

## 1. Run it

You need **MongoDB 7 or newer** (`mongod` on your PATH, or set `MONGOD_BIN`) and **Node 20+**.
Docker alternative for step 1: run `mongod` in a container with the same flags that `scripts/db-start.js` prints.

```bash
cd server && npm install

# 1) Terminal A: start MongoDB as a replica set with authentication (keep it running)
npm run db:start

# 2) Terminal B: create roles, collections, validators, catalogue, demo accounts, 100,000 students, indexes, views (~20 s)
npm run db:setup          # "npm run db:reset" wipes and rebuilds

# 3) Frontend build (the API serves web/dist)
cd ../web && npm install && npm run build

# 4) Start the API
cd ../server && npm start # open http://localhost:7000
npm test                  # 49 end-to-end checks
```

Hot reload for the UI: `npm start` in `server/` and `npm run dev` in `web/` (http://localhost:5173).

**Why a replica set?** Multi-document transactions and change streams only exist on replica sets. A one-member set is enough.

| Variable | Default |
|---|---|
| `MONGODB_URI` | `mongodb://sl_app:skillledger_app@127.0.0.1:27017/skillledger?authSource=admin&replicaSet=rs0&directConnection=true` (an Atlas URI works too) |
| `SEED_STUDENTS` | `100000` (use `5000` for a quick setup) |
| `MONGO_PORT` / `MONGOD_BIN` | `27017` / `mongod` |
| `JWT_SECRET` | dev value, change for real use |

## 2. Demo accounts (password `demo1234`)

| Role | Email |
|---|---|
| Student (Alex Rivera) | student@skillledger.dev |
| Recruiter | recruiter@skillledger.dev |
| Teacher / endorser | teacher@skillledger.dev |
| Admin | admin@skillledger.dev |

## 3. Where each ADBMS concept lives

| Concept | MongoDB feature | Where to show it |
|---|---|---|
| Data model | one **embedded document** per student (skills, evidence, endorsements inside), references for users and shortlists | `scripts/setup.js` (`profileDoc`), `src/lib/profiles.js` |
| Object-relational ideas | arrays, nested documents, ObjectId, `$jsonSchema` validators (enums, level 1–5, trust 0–100) | `scripts/setup.js` (`profileSchema`) |
| Indexing | unique, compound **multikey**, partial, hashed, covered queries, `explain("executionStats")` | `scripts/setup.js` (`indexes`), **Lab → Indexing** |
| Query optimisation | `COLLSCAN` vs `IXSCAN`, `.hint({ $natural: 1 })`, docs examined | `src/routes/lab.js` (`/lab/explain`) |
| Transactions / ACID | `session.withTransaction`, snapshot read concern, majority write concern | `src/db.js` (`withTxn`), **Lab → Transactions** |
| Concurrency control | document-level locking, `WriteConflict`, optimistic `rev` field | `src/lib/profiles.js` (`mutateProfile`), **Lab → Locking** |
| MVCC / isolation | snapshot transactions vs plain reads | **Lab → MVCC** |
| Recovery | WiredTiger journal, checkpoints, oplog, `j: true`, kill -9 demo | **Lab → Recovery**, `db/demo/recovery.md`, `npm run demo:crash` |
| Security | custom roles, three DB users, read-only **view**, ownership rules in the API | `scripts/setup.js` (`roles`, `views`), **Lab → Security** |
| Triggers | **change streams** to a capped, append-only `audit_log`; service hooks recompute trust, embedding, snapshot | `src/audit.js`, `src/lib/profiles.js` |
| Temporal data | `profile_history` with `valid_from` / `valid_to` and a partial unique index | `src/lib/profiles.js`, **Dashboard → Time travel** |
| AI search | 16-number vectors, multikey shortlist, cosine similarity in an aggregation pipeline | `src/routes/public.js` (`searchAi`) |
| Aggregation | `$group`, `$unwind`, `$lookup` (join), `$bucket`-style histograms | `src/routes/admin.js`, `src/routes/public.js` |

## 4. What had to bend (PostgreSQL → MongoDB)

| PostgreSQL feature | MongoDB replacement | Honest difference |
|---|---|---|
| Row-level security | read-only **view** for the public, API checks "is this yours" using the signed token | MongoDB cannot enforce per-row rules for users inside the database |
| Triggers (trust score, snapshots, audit) | service code inside one transaction + **change stream** for audit | The audit trail is asynchronous (milliseconds later), not part of the same commit |
| GIN trigram "contains" search | `name_tokens` array + anchored prefix search | Finds word starts ("hass"), not middles of words |
| `FOR SHARE / FOR UPDATE / NOWAIT` | `WriteConflict` fail-fast, waiting plain writes, optimistic `rev` | No explicit shared lock |
| `EXCLUDE USING gist` (no overlapping versions) | partial unique index on open versions | Only guarantees one open version per student |
| Custom SQL functions | JavaScript service + aggregation pipeline | Logic lives in the app, not the database |
| `pgvector`-style SQL math | `$reduce` cosine in a pipeline (`$vectorSearch` is Atlas-only) | Scans the shortlisted profiles, no ANN index |
| Table joins | embedding (most) and `$lookup` (shortlist) | Duplicated names (`full_name`, endorser name) must be kept in step |
| `pg_stat_activity`, `pg_locks` | `explain`, `serverStatus` | Less lock detail is exposed |

## 5. Folder map

```
db/catalog.json          skills, categories, search words (loaded by setup)
db/demo/recovery.md      crash and backup walkthrough
server/scripts/          db-start.js, setup.js, smoke-test.js, crash-demo.js
server/src/              index.js, db.js, auth.js, audit.js, lib/, routes/
web/                     React + Three.js frontend
```
