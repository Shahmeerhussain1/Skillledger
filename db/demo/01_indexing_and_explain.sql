-- DEMO 1  |  Indexing + query optimization   (Lectures 3 and 6)
-- Run in psql:  psql -d skillledger -f db/demo/01_indexing_and_explain.sql
-- Look at: the scan type (Seq Scan vs Index Scan) and "Execution Time" in each plan.

SELECT user_id AS alex FROM app_user WHERE email = 'student@skillledger.dev' \gset

\echo '=== EXPERIMENT 1: load one student''s skills (the profile page query) ==='
\echo '--- WITHOUT idx_claim_user: PostgreSQL must read all ~500,000 claims ---'
BEGIN;
SET LOCAL enable_indexscan = off; SET LOCAL enable_bitmapscan = off; SET LOCAL enable_indexonlyscan = off;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM skill_claim WHERE user_id = :alex;
ROLLBACK;
\echo '--- WITH idx_claim_user (B-tree secondary index): jumps straight to the rows ---'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM skill_claim WHERE user_id = :alex;

\echo '=== EXPERIMENT 2: recruiter search "React, trust >= 60, best first" ==='
SELECT skill_id AS react FROM skill WHERE name = 'React' \gset
\echo '--- WITHOUT idx_claim_skill_trust ---'
BEGIN;
SET LOCAL enable_indexscan = off; SET LOCAL enable_bitmapscan = off; SET LOCAL enable_indexonlyscan = off;
EXPLAIN (ANALYZE, BUFFERS) SELECT user_id, level, trust_score FROM skill_claim
 WHERE skill_id = :react AND trust_score >= 60 ORDER BY trust_score DESC LIMIT 20;
ROLLBACK;
\echo '--- WITH the covering B-tree index (skill_id, trust_score DESC) INCLUDE (user_id, level): Index Only Scan ---'
EXPLAIN (ANALYZE, BUFFERS) SELECT user_id, level, trust_score FROM skill_claim
 WHERE skill_id = :react AND trust_score >= 60 ORDER BY trust_score DESC LIMIT 20;

\echo '=== EXPERIMENT 3: partial name search - GIN trigram index ==='
BEGIN;
SET LOCAL enable_bitmapscan = off; SET LOCAL enable_indexscan = off;
EXPLAIN (ANALYZE) SELECT user_id FROM app_user WHERE full_name ILIKE '%hassan kh%';
ROLLBACK;
EXPLAIN (ANALYZE) SELECT user_id FROM app_user WHERE full_name ILIKE '%hassan kh%';

\echo '=== Which indexes exist, and how big are they? ==='
SELECT indexname, pg_size_pretty(pg_relation_size(indexname::regclass)) AS size, indexdef
FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('skill_claim', 'app_user', 'student_profile') ORDER BY tablename, indexname;

\echo '=== Hash index (Lecture 3: hashing) - equality lookups only ==='
CREATE INDEX IF NOT EXISTS demo_username_hash ON student_profile USING hash (username);
EXPLAIN (ANALYZE) SELECT user_id FROM student_profile WHERE username = 'alex';
DROP INDEX demo_username_hash;

\echo '=== Clustering (Lecture 3): physically order the table by an index ==='
-- CLUSTER skill_claim USING idx_claim_skill_trust;   -- rewrites the table; uncomment to try

\echo '=== AI search: GIN shortlist + cosine ranking ==='
EXPLAIN (ANALYZE) SELECT * FROM search_students_ai('cloud deployment pipelines', 10);
