# Recovery and durability (Atlas edition)

MongoDB (WiredTiger) protects committed data with a **journal** (a write-ahead log), regular **checkpoints**, and, on a replica set, an **oplog** that every member replays.

**In the Lab (Recovery tab)** one update is written with `{ w: "majority", j: true }`: MongoDB answers only after a majority of members flushed their journal. The page shows the cluster time of that write and, if your Atlas user may read `serverStatus`, the journal bytes added.

**What Atlas does for you**
- Every cluster has 3 members. If the primary dies, another is elected in seconds and committed writes survive because they were on a majority.
- Backups: paid tiers have continuous cloud backup with point-in-time restore. The free M0 can be backed up manually with `mongodump` (MongoDB Database Tools):
  `mongodump --uri="<your MONGODB_URI>" --out=backup/`   and restore with   `mongorestore --uri="<uri>" backup/`

**Local crash experiment (done during development, not needed for Atlas):** on a laptop mongod, writing 500 documents with `j: true`, then `kill -9`, then restarting kept 500 of 500; the log showed the oplog being applied from the last stable checkpoint.
