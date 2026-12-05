-- DEMO 2  |  Transactions and ACID   (Lecture 4)   -- uses the lab_ledger scratch table
SELECT * FROM lab_ledger ORDER BY id;

\echo '--- WITHOUT a transaction: a crash between the two steps loses money ---'
UPDATE lab_ledger SET balance = balance - 200 WHERE id = 1;       -- step 1 committed on its own
-- ...imagine the server crashes here, step 2 never runs...
SELECT * FROM lab_ledger ORDER BY id;                              -- Alice -200, Bob unchanged: 200 vanished
UPDATE lab_ledger SET balance = balance + 200 WHERE id = 1;       -- put it back

\echo '--- WITH a transaction: Atomicity ---'
BEGIN;
UPDATE lab_ledger SET balance = balance - 200 WHERE id = 1;
-- crash / error here => ROLLBACK undoes step 1
ROLLBACK;
SELECT * FROM lab_ledger ORDER BY id;                              -- unchanged

\echo '--- Consistency: the CHECK (balance >= 0) rule rejects an impossible transfer ---'
BEGIN;
UPDATE lab_ledger SET balance = balance - 5000 WHERE id = 1;       -- ERROR: violates check constraint
ROLLBACK;

\echo '--- Successful transfer: COMMIT makes it Durable (written to the WAL first) ---'
BEGIN;
UPDATE lab_ledger SET balance = balance - 200 WHERE id = 1;
UPDATE lab_ledger SET balance = balance + 200 WHERE id = 2;
COMMIT;
SELECT *, (SELECT sum(balance) FROM lab_ledger) AS total_must_stay_1500 FROM lab_ledger ORDER BY id;
UPDATE lab_ledger SET balance = CASE id WHEN 1 THEN 1000 ELSE 500 END;   -- reset

\echo '--- Savepoints: undo just part of a transaction ---'
BEGIN;
UPDATE lab_ledger SET balance = balance + 1 WHERE id = 1;
SAVEPOINT before_mistake;
UPDATE lab_ledger SET balance = 0 WHERE id = 1;
ROLLBACK TO before_mistake;
COMMIT;
UPDATE lab_ledger SET balance = 1000 WHERE id = 1;
