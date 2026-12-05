# DEMO 4 - Recovery, the write-ahead log (WAL) and time travel   (Lecture 5)

## 1. Why a COMMIT survives a crash (Durability)
PostgreSQL writes every change to the **WAL** (a log file) and flushes it to disk *before* it tells you `COMMIT` succeeded.
If the server crashes, on restart it **replays the WAL** (REDO) for committed transactions and ignores uncommitted ones (UNDO is
handled by MVCC: uncommitted row versions are simply invisible).

```sql
SELECT pg_current_wal_lsn();                       -- note the position
UPDATE lab_ledger SET balance = balance + 1 WHERE id = 1;
SELECT pg_current_wal_lsn();                       -- it moved forward: that change is in the log
SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0') AS total_wal_bytes_ever;
SHOW wal_level; SHOW fsync; SHOW synchronous_commit; SHOW checkpoint_timeout;
```
The **ADBMS Lab** page in the app runs this and shows the byte difference live.

## 2. Backup + point-in-time recovery (PITR)
```bash
# take a full backup
pg_dump -Fc skillledger > skillledger_backup.dump

# disaster: someone deletes data
psql -d skillledger -c "DELETE FROM endorsement WHERE endorsement_id < 1000;"

# restore into a fresh database
createdb skillledger_restored
pg_restore -d skillledger_restored skillledger_backup.dump
```
For true point-in-time recovery (replay the WAL up to a chosen moment), enable `archive_mode = on` and an `archive_command`,
take a base backup with `pg_basebackup`, then restore with `recovery_target_time = '2026-12-04 15:00:00'`.

## 3. Application-level recovery: "profile time travel"
Every change to a profile creates a version in `profile_history`:
```sql
-- what did Alex's profile look like 20 days ago?
SELECT snapshot->>'headline', jsonb_array_length(snapshot->'skills') AS skills
FROM profile_history
WHERE user_id = (SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev')
  AND valid_during @> now() - interval '20 days';
```
and `SELECT restore_profile(<history_id>)` brings an old version back (this is exactly what the "Restore" button in the app calls).

## 4. Audit log
`audit_log` is filled by triggers on skill_claim, evidence and endorsement, so even a malicious change leaves a trace:
```sql
SELECT at, actor_id, action, entity, detail->>'title' FROM audit_log ORDER BY at DESC LIMIT 10;
```
