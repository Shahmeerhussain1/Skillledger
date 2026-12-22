# Recovery and durability demo (about 2 minutes)

MongoDB (WiredTiger) protects committed data with a **journal** (a write-ahead log), regular **checkpoints**, and, on a replica set, an **oplog**.

1. Make sure `npm run db:start` is running in another terminal.
2. `cd server && npm run demo:crash`
   It writes 500 documents with `{ w: 1, j: true }`. `j: true` means "do not answer until the journal is flushed to disk".
3. Kill the server the rude way: `kill -9 $(pgrep -x mongod)` (no clean shutdown, no final checkpoint).
4. `npm run db:start` again. The log shows `Starting recovery oplog application at the stable timestamp`.
5. `node scripts/crash-demo.js check` -> `500 of 500 demo documents survived.`

Recorded run on the build machine: 500 of 500 survived, recovery applied the journal tail in milliseconds.

Backups: `mongodump --uri="..." --out=backup/` and `mongorestore backup/` (part of MongoDB Database Tools, installed separately).
