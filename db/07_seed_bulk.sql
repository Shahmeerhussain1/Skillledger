-- =====================================================================
-- SkillLedger  |  07  Bulk sample data  ({{N}} students)
-- Generated entirely inside PostgreSQL with generate_series().
-- Triggers are switched off while loading (we compute everything in bulk
-- afterwards), then switched back on.
-- =====================================================================
ALTER TABLE skill_claim    DISABLE TRIGGER USER;
ALTER TABLE evidence       DISABLE TRIGGER USER;
ALTER TABLE endorsement    DISABLE TRIGGER USER;
ALTER TABLE student_profile DISABLE TRIGGER USER;
ALTER TABLE project        DISABLE TRIGGER USER;
ALTER TABLE profile_item   DISABLE TRIGGER USER;

-- teachers and recruiters
INSERT INTO app_user (email, password_hash, full_name, role)
SELECT 'teacher' || g || '@campus.dev', '{{HASH}}',
       (ARRAY['Dr.','Prof.'])[1 + g % 2] || ' ' ||
       (ARRAY['Ayesha','Hassan','Maria','Imran','Sofia','Kamran','Elena','Raj','Lena','Tariq'])[1 + g % 10] || ' ' ||
       (ARRAY['Khan','Malik','Rossi','Singh','Novak','Haddad','Lee','Silva','Muller','Raza'])[1 + (g / 10) % 10],
       'endorser'
FROM generate_series(1, {{TEACHERS}}) g;

INSERT INTO app_user (email, password_hash, full_name, role)
SELECT 'recruiter' || g || '@hiring.dev', '{{HASH}}', 'Recruiter ' || g, 'recruiter' FROM generate_series(1, 20) g;

-- students
INSERT INTO app_user (email, password_hash, full_name, role)
SELECT 'student' || g || '@campus.dev', '{{HASH}}',
       (ARRAY['Ayesha','Ali','Fatima','Hassan','Zainab','Omar','Sara','Bilal','Hira','Usman','Maryam','Ahmed','Noor','Hamza','Iqra','Zain','Amna','Daniyal','Laiba','Saad',
              'Emma','Liam','Olivia','Noah','Sophia','Lucas','Mia','Ethan','Ava','Mason','Chen','Wei','Yuki','Kenji','Priya','Arjun','Ananya','Rohan','Lucia','Mateo'])[1 + (g * 7 + g / 3) % 40] || ' ' ||
       (ARRAY['Khan','Malik','Ahmed','Hussain','Raza','Sheikh','Siddiqui','Qureshi','Butt','Iqbal','Smith','Johnson','Garcia','Martinez','Lee','Kim','Nguyen','Patel','Sharma','Singh',
              'Chen','Wang','Tanaka','Silva','Costa','Rossi','Muller','Novak','Ivanov','Haddad'])[1 + (g * 11 + g / 5) % 30],
       'student'
FROM generate_series(1, {{N}}) g;

CREATE TEMP TABLE seed_students AS
  SELECT user_id, (row_number() OVER (ORDER BY user_id))::int AS g FROM app_user WHERE email LIKE 'student%@campus.dev';
CREATE TEMP TABLE seed_teachers AS
  SELECT user_id, (row_number() OVER (ORDER BY user_id))::int AS g FROM app_user WHERE email LIKE 'teacher%@campus.dev';

-- profiles (10 "personas" so that search results are meaningful)
INSERT INTO student_profile (user_id, username, headline, bio, university, location, is_public, theme, settings)
SELECT s.user_id,
       lower(split_part(u.full_name, ' ', 1) || '.' || split_part(u.full_name, ' ', 2)) || s.g,
       (ARRAY['Aspiring full-stack developer','Cloud and DevOps enthusiast','Data science student','Machine learning researcher','Mobile app builder',
              'Cybersecurity learner','Backend engineer in training','UI/UX and creative coder','Embedded systems tinkerer','Game developer'])[1 + s.g % 10],
       'Student who enjoys building real projects and learning in public.',
       (ARRAY['National Institute of Technology','City University','Westbridge University','Northern Polytechnic','Lakeside College','Riverside Institute',
              'Metro Tech University','Capital University','Coastal University','Highland Institute','Summit University','Unity College'])[1 + (s.g / 10) % 12],
       ROW((ARRAY['Karachi','Lahore','Islamabad','London','Toronto','Berlin','Dubai','Singapore','San Francisco','Austin'])[1 + s.g % 10],
           (ARRAY['Pakistan','Pakistan','Pakistan','UK','Canada','Germany','UAE','Singapore','USA','USA'])[1 + s.g % 10])::geo_location,
       (s.g % 20 <> 0),                                          -- 5% private profiles
       (ARRAY['aurora','cyberpunk','sunset','forest','ocean','gold','sakura','terminal','paper','vaporwave'])[1 + s.g % 10],
       '{}'::jsonb
FROM seed_students s JOIN app_user u ON u.user_id = s.user_id;

-- skill claims: 4 persona skills (primary / secondary category alternating) + 0-3 random ones
INSERT INTO skill_claim (user_id, skill_id, level)
SELECT DISTINCT ON (p.user_id, sk.skill_id) p.user_id, sk.skill_id, 1 + floor(random() * 5)::int
FROM (
  SELECT s.user_id, s.g, k,
         CASE WHEN k <= 4 THEN
                CASE WHEN k % 2 = 1 THEN (ARRAY[2,5,6,7,3,9,1,10,11,12])[1 + s.g % 10]
                                     ELSE (ARRAY[1,4,7,6,2,15,8,2,15,10])[1 + s.g % 10] END
              ELSE 1 + floor(random() * 16)::int END AS cat
  FROM seed_students s, generate_series(1, 4 + s.g % 4) AS k
) p
CROSS JOIN LATERAL (SELECT skill_id FROM skill WHERE category_id = p.cat ORDER BY random() LIMIT 1) sk;

-- evidence on roughly 45% of the claims
INSERT INTO evidence (claim_id, type, title, url)
SELECT c.claim_id,
       (ARRAY['github','certificate','project','article','video','other'])[1 + (c.claim_id + k)::int % 6]::evidence_type,
       'Evidence for ' || sk.name,
       'https://example.com/evidence/' || c.claim_id || '/' || k
FROM skill_claim c
JOIN skill sk ON sk.skill_id = c.skill_id
CROSS JOIN LATERAL generate_series(1, 1 + (c.claim_id % 3)::int) AS k
WHERE c.claim_id % 20 < 9;

-- endorsements by teachers (about 20% of claims get one, 7% get two)
INSERT INTO endorsement (claim_id, endorser_id, comment)
SELECT c.claim_id, t.user_id,
       (ARRAY['Strong grasp of the fundamentals.','Delivered excellent work in my class.','Reliable and quick learner.','Great project, well documented.'])[1 + (c.claim_id % 4)::int]
FROM skill_claim c JOIN seed_teachers t ON t.g = 1 + (c.claim_id % {{TEACHERS}})::int
WHERE c.claim_id % 5 = 0
ON CONFLICT DO NOTHING;

INSERT INTO endorsement (claim_id, endorser_id, comment)
SELECT c.claim_id, t.user_id, 'Would recommend without hesitation.'
FROM skill_claim c JOIN seed_teachers t ON t.g = 1 + ((c.claim_id * 7 + 3) % {{TEACHERS}})::int
WHERE c.claim_id % 15 = 0
ON CONFLICT DO NOTHING;

-- projects (about 1.2 per student) and education / experience rows
INSERT INTO project (user_id, title, description, url, tech)
SELECT s.user_id,
       (ARRAY['Campus Marketplace','Weather Dashboard','Chat Application','Expense Tracker','Portfolio Website','Study Planner','Recipe Finder','Fitness Tracker','Library System','Quiz Platform'])[1 + (s.g + k) % 10],
       'Built as a ' || (ARRAY['course project','hackathon entry','personal project','team project'])[1 + (s.g + k) % 4] || '.',
       'https://github.com/example/project-' || s.g || '-' || k,
       ARRAY[(ARRAY['React','Node.js','Python','PostgreSQL','Docker','Flutter','Django','Go'])[1 + (s.g + k) % 8]]
FROM seed_students s CROSS JOIN LATERAL generate_series(1, CASE WHEN s.g % 5 = 0 THEN 2 ELSE 1 END) k
WHERE s.g % 5 <> 4;

INSERT INTO profile_item (user_id, kind, title, organization, start_date, details)
SELECT s.user_id, 'education', 'BS ' || (ARRAY['Computer Science','Software Engineering','Information Technology','Data Science'])[1 + s.g % 4],
       p.university, ('2022-09-01'::date + (s.g % 4) * 365), 'Expected graduation in ' || (2026 + s.g % 3) || '.'
FROM seed_students s JOIN student_profile p ON p.user_id = s.user_id;

INSERT INTO profile_item (user_id, kind, title, organization, start_date, end_date, details)
SELECT s.user_id, 'experience', (ARRAY['Software Intern','Junior Developer','Research Assistant','Freelance Developer'])[1 + s.g % 4],
       (ARRAY['Northwind Labs','Acme Software','Blue Harbor','Orbit Systems','Pixel Foundry'])[1 + s.g % 5],
       '2025-06-01', '2025-09-01', 'Worked on real features with a small team.'
FROM seed_students s WHERE s.g % 10 < 3;

-- trust score for every claim (same formula as calculate_trust_score(), done in bulk)
WITH ev AS (SELECT claim_id, sum(evidence_weight(type)) AS w FROM evidence GROUP BY claim_id),
     en AS (SELECT claim_id, count(*) AS n FROM endorsement GROUP BY claim_id),
     t  AS (SELECT c.claim_id, (LEAST(60, COALESCE(ev.w, 0)) + LEAST(40, 12 * COALESCE(en.n, 0)))::numeric(5,2) AS score
            FROM skill_claim c LEFT JOIN ev ON ev.claim_id = c.claim_id LEFT JOIN en ON en.claim_id = c.claim_id)
UPDATE skill_claim c SET trust_score = t.score FROM t WHERE t.claim_id = c.claim_id AND c.trust_score <> t.score;

-- AI fingerprints for everybody
SELECT refresh_embeddings();

ALTER TABLE skill_claim    ENABLE TRIGGER USER;
ALTER TABLE evidence       ENABLE TRIGGER USER;
ALTER TABLE endorsement    ENABLE TRIGGER USER;
ALTER TABLE student_profile ENABLE TRIGGER USER;
ALTER TABLE project        ENABLE TRIGGER USER;
ALTER TABLE profile_item   ENABLE TRIGGER USER;

-- Alex (demo student): hand-made version history so the time-travel demo has something to show
DELETE FROM profile_history WHERE user_id = (SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev');
DO $$
DECLARE u bigint; cur jsonb; v1 jsonb; v2 jsonb;
BEGIN
  SELECT user_id INTO u FROM app_user WHERE email = 'student@skillledger.dev';
  cur := build_profile_json(u);
  v1 := jsonb_set(jsonb_set(cur, '{headline}', '"Computer science student"'),
                  '{skills}', (SELECT COALESCE(jsonb_agg(e), '[]') FROM (SELECT e FROM jsonb_array_elements(cur->'skills') e ORDER BY (e->>'level')::int, e->>'skill' LIMIT 2) q));
  v2 := jsonb_set(jsonb_set(cur, '{headline}', '"Web developer learning databases"'),
                  '{skills}', (SELECT COALESCE(jsonb_agg(e), '[]') FROM (SELECT e FROM jsonb_array_elements(cur->'skills') e ORDER BY (e->>'level')::int, e->>'skill' LIMIT 6) q));
  v1 := jsonb_set(v1, '{completeness}', '35');
  v2 := jsonb_set(v2, '{completeness}', '70');
  INSERT INTO profile_history (user_id, snapshot, valid_during, reason) VALUES
    (u, v1,  tstzrange(now() - interval '60 days', now() - interval '30 days'), 'registered'),
    (u, v2,  tstzrange(now() - interval '30 days', now() - interval '7 days'),  'skill_claim insert'),
    (u, cur, tstzrange(now() - interval '7 days', NULL),                         'endorsement insert');
END $$;

ANALYZE;
