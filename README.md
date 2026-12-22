# SkillLedger — verified student profiles with AI search (MongoDB edition)

A student profile where every skill has **evidence, endorsements and a trust score**. Recruiters find students by *meaning*
("someone who can build a mobile app"). Students get a **PDF CV (6 templates)** and a **portfolio website (6 designs)**.
The UI has **8 themes** and a quiet 3D form.

Built for the **Advanced DBMS** course. Database: **MongoDB Atlas** (cloud). Backend: Node + Express. Frontend: React + Three.js.

> This is the MongoDB rebuild of the original PostgreSQL version. Section 4 lists what changed and why.
> **Nothing runs locally except the app.** The database lives in your Atlas cluster and you only need its connection string.

---

## 1. Run it (Atlas only, no local MongoDB)

You need **Node 20+** and a free **MongoDB Atlas** account.

**Step 1. Make the cluster.** In Atlas create a free **M0** cluster (any region). Atlas clusters are replica sets, which is what transactions and change streams need.
**Step 2. Make a database user.** Atlas > *Database Access* > *Add New Database User* > password login > role **"Read and write to any database"**. Use a simple password (letters and numbers), or URL-encode special characters.
**Step 3. Allow your computer.** Atlas > *Network Access* > *Add IP Address* > *Add Current IP Address* (for a class demo, "Allow access from anywhere" also works).
**Step 4. Copy the URI.** Atlas > *Connect* > *Drivers* > copy the `mongodb+srv://...` string, put your password in it, and add `/skillledger` before the `?`.
**Step 5. Put it in `.env`:**

```bash
cd server
cp .env.example .env      # then open .env and paste your URI after MONGODB_URI=
npm install
npm run db:check          # tells you exactly what to fix if something is wrong
npm run db:setup          # loads the data into the cloud (about 1 minute for 5,000 students)
cd ../web && npm install && npm run build
cd ../server && npm start # open http://localhost:7000
npm test                  # 49 end-to-end checks (run "npm run db:reset" first if you ran it before)
```

Hot reload for the UI: `npm start` in `server/` and `npm run dev` in `web/` (http://localhost:5173).

**Step 6 (optional). A read-only Atlas user.** For one extra security trial in the Lab: Atlas > *Database Access* > *Custom Roles* > add role `sl_reader_role` with action `find` on database `skillledger`, collection `public_profiles`; add a user with that role; put its URI in `.env` as `MONGODB_URI_READER=...`.

| `.env` variable | Meaning |
|---|---|
| `MONGODB_URI` | your Atlas connection string (required) |
| `JWT_SECRET` | any long text; signs login tokens |
| `SEED_STUDENTS` | students created by `db:setup` (default 5,000). Or `npm run db:setup -- --students 20000` |
| `MONGODB_URI_READER` | optional read-only user, see step 6 |

**If something fails.** `npm run db:check` prints one line per test. The usual causes: your IP is not in Network Access, the password has a special character that is not URL-encoded, or the database user was not given read and write permission.
**Free tier notes.** M0 stores 512 MB. 5,000 students use about 16 MB, so even 50,000 fit. Data loads over the internet, so 50,000 takes a few minutes; setup retries on network hiccups. `npm run db:reset` empties the SkillLedger collections and rebuilds them; it never touches other databases.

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
| Recovery | WiredTiger journal, checkpoints, oplog, `j: true` with `w: majority`, Atlas backups | **Lab → Recovery**, `db/demo/recovery.md` |
| Security | read-only **view**, `$jsonSchema` validators, unique indexes, optional Atlas custom role, ownership rules in the API | `scripts/setup.js` (`views`), `src/routes/lab.js` (`/lab/security`), **Lab → Security** |
| Triggers | **change streams** into a capped (fixed-size, rolling) `audit_log`; service hooks recompute trust, embedding, snapshot | `src/audit.js`, `src/lib/profiles.js` |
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
| `pg_stat_activity`, `pg_locks` | `explain`, `serverStatus` | Less lock detail is exposed; `serverStatus` may be hidden on the free tier |
| Roles and GRANTs created by SQL | Atlas custom roles (made in the Atlas web page) | A script cannot create roles on Atlas; the audit log can only be made tamper-proof with such a role |

## 5. Folder map

```
db/catalog.json          skills, categories, search words (loaded by setup)
db/demo/recovery.md      crash and backup walkthrough
server/scripts/          check-db.js, setup.js, smoke-test.js
server/src/              index.js, db.js, auth.js, audit.js, lib/, routes/
web/                     React + Three.js frontend
```
