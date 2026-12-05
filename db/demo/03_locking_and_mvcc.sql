-- DEMO 3  |  Locking (S / X locks) and MVCC   (Lecture 4)
-- This one needs TWO terminal windows (psql sessions). Run the A lines in window A, B lines in window B.

-- ============ Shared (S) vs Exclusive (X) row locks ============
-- A:  BEGIN;
-- A:  SELECT * FROM lab_ledger WHERE id = 1 FOR SHARE;          -- S lock
-- B:  BEGIN;
-- B:  SELECT * FROM lab_ledger WHERE id = 1 FOR SHARE;          -- OK: S + S are compatible
-- B:  SELECT * FROM lab_ledger WHERE id = 1 FOR UPDATE NOWAIT;  -- ERROR: S + X conflict
-- B:  ROLLBACK;
-- A:  ROLLBACK;

-- ============ Exclusive lock makes the second writer WAIT ============
-- A:  BEGIN;
-- A:  UPDATE lab_ledger SET balance = balance - 10 WHERE id = 1;   -- X lock held until COMMIT
-- B:  BEGIN;
-- B:  UPDATE lab_ledger SET balance = balance - 10 WHERE id = 1;   -- ...B hangs here
-- A:  COMMIT;                                                      -- B continues immediately
-- B:  COMMIT;
-- Watch the lock from a third window:
--   SELECT pid, wait_event_type, wait_event, state, left(query, 60) FROM pg_stat_activity WHERE datname = 'skillledger';
--   SELECT locktype, mode, granted, pid FROM pg_locks WHERE relation = 'lab_ledger'::regclass;

-- ============ The real app uses this: endorse_claim() takes FOR UPDATE on the claim ============
-- so two people endorsing the same skill at the same moment are processed one after the other
-- and the trust score is never calculated from a stale count.

-- ============ MVCC: readers do not block writers ============
-- A:  BEGIN ISOLATION LEVEL REPEATABLE READ;
-- A:  SELECT id, balance, xmin FROM lab_ledger WHERE id = 2;    -- sees 500
-- B:  UPDATE lab_ledger SET balance = balance + 100 WHERE id = 2;   -- not blocked; creates a NEW row version
-- A:  SELECT id, balance, xmin FROM lab_ledger WHERE id = 2;    -- STILL 500 (A's snapshot)
-- A:  COMMIT;
-- A:  SELECT id, balance, xmin FROM lab_ledger WHERE id = 2;    -- now 600, with a new xmin
-- Clean up:  UPDATE lab_ledger SET balance = 500 WHERE id = 2;

-- ============ Deadlock (2PL danger) ============
-- A:  BEGIN; UPDATE lab_ledger SET balance = balance WHERE id = 1;
-- B:  BEGIN; UPDATE lab_ledger SET balance = balance WHERE id = 2;
-- A:  UPDATE lab_ledger SET balance = balance WHERE id = 2;   -- waits for B
-- B:  UPDATE lab_ledger SET balance = balance WHERE id = 1;   -- PostgreSQL detects the cycle: one gets ERROR: deadlock detected
-- Prevention: always lock rows in the same order (e.g. lowest id first).
