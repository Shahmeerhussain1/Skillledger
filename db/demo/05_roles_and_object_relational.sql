-- DEMO 5  |  Role-based access control (RBAC + row-level security)   and   object-relational features (Lecture 2)

-- ============ RBAC: act as each role ============
\echo '--- recruiter can read, cannot write ---'
BEGIN;
SET LOCAL ROLE sl_recruiter;
SELECT count(*) AS visible_public_profiles FROM student_profile;
UPDATE student_profile SET headline = 'hacked' WHERE username = 'alex';     -- ERROR: permission denied
ROLLBACK;

\echo '--- nobody except admin can read e-mail or password hashes (column-level GRANT) ---'
BEGIN; SET LOCAL ROLE sl_student;
SELECT full_name FROM app_user LIMIT 1;       -- allowed column
SELECT email FROM app_user LIMIT 1;           -- ERROR: permission denied for table app_user
ROLLBACK;

\echo '--- a student cannot forge a trust score (no UPDATE grant on that column) ---'
BEGIN; SET LOCAL ROLE sl_student;
UPDATE skill_claim SET trust_score = 100;     -- ERROR
ROLLBACK;

\echo '--- row-level security: a student only edits OWN rows ---'
SELECT user_id AS alex FROM app_user WHERE email = 'student@skillledger.dev' \gset
BEGIN; SET LOCAL ROLE sl_student;
SELECT set_config('app.user_id', :'alex', true);
UPDATE skill_claim SET level = 1 WHERE user_id <> app_uid();                   -- UPDATE 0 : other people's rows are invisible
ROLLBACK;

\echo '--- the policies and grants themselves ---'
SELECT tablename, policyname, cmd, roles FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;

-- ============ Object-relational features ============
-- (a) user-defined composite type: student_profile.location is a geo_location (city, country)
SELECT username, (location).city, (location).country FROM student_profile WHERE username = 'alex';

-- (b) table inheritance (Lecture 2 "Inheritance") - a separate sandbox so it does not affect the app
CREATE TEMP TABLE person (id serial PRIMARY KEY, name text, email text);
CREATE TEMP TABLE teacher_demo (department text) INHERITS (person);
CREATE TEMP TABLE student_demo (gpa numeric(3,2)) INHERITS (person);
INSERT INTO teacher_demo (name, email, department) VALUES ('Dr. Khan', 'khan@uni.edu', 'Databases');
INSERT INTO student_demo (name, email, gpa)        VALUES ('Alex', 'alex@uni.edu', 3.8);
SELECT tableoid::regclass AS kind, name FROM person;     -- querying the parent returns children too
SELECT name FROM ONLY person;                            -- only the parent's own rows (none)

-- (c) "member functions" = stored functions that operate on a row's data
SELECT calculate_trust_score(claim_id) AS trust, profile_completeness(user_id) AS completeness
FROM skill_claim WHERE user_id = (SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev') LIMIT 3;

-- (d) semi-structured data: JSONB column with its own operators
SELECT username, settings->'links'->>'github' AS github FROM student_profile WHERE settings ? 'links';
