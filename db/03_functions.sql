-- =====================================================================
-- SkillLedger  |  03  Stored functions  (the "member functions" of the app)
-- Business logic lives IN the database so every client gets the same rules.
-- =====================================================================

-- Who is making this request?  The API sets this per transaction.
CREATE FUNCTION app_uid() RETURNS bigint LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::bigint $$;

-- Owner of a claim (SECURITY DEFINER so RLS policies can call it without recursion)
CREATE FUNCTION claim_owner(p_claim bigint) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT user_id FROM skill_claim WHERE claim_id = p_claim $$;

-- ---------------------------------------------------------------------
-- TRUST SCORE  =  min(60, evidence points) + min(40, 12 * endorsements)
-- ---------------------------------------------------------------------
CREATE FUNCTION evidence_weight(t evidence_type) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE t WHEN 'certificate' THEN 25 WHEN 'github' THEN 15 WHEN 'project' THEN 15
                WHEN 'article' THEN 8 WHEN 'video' THEN 8 ELSE 5 END::numeric $$;

CREATE FUNCTION calculate_trust_score(p_claim_id bigint) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT (LEAST(60, COALESCE((SELECT sum(evidence_weight(e.type)) FROM evidence e WHERE e.claim_id = p_claim_id), 0))
        + LEAST(40, 12 * COALESCE((SELECT count(*) FROM endorsement n WHERE n.claim_id = p_claim_id), 0)))::numeric(5,2) $$;

-- ---------------------------------------------------------------------
-- PROFILE COMPLETENESS  (0-100)
-- ---------------------------------------------------------------------
CREATE FUNCTION profile_completeness(p_user_id bigint) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT (  CASE WHEN COALESCE(p.headline,'')   <> '' THEN 10 ELSE 0 END
          + CASE WHEN COALESCE(p.bio,'')        <> '' THEN 10 ELSE 0 END
          + CASE WHEN COALESCE(p.university,'') <> '' THEN  5 ELSE 0 END
          + CASE WHEN (SELECT count(*) FROM skill_claim c WHERE c.user_id = p.user_id) >= 3 THEN 20 ELSE 0 END
          + CASE WHEN EXISTS (SELECT 1 FROM evidence e JOIN skill_claim c USING (claim_id) WHERE c.user_id = p.user_id) THEN 15 ELSE 0 END
          + CASE WHEN EXISTS (SELECT 1 FROM endorsement n JOIN skill_claim c USING (claim_id) WHERE c.user_id = p.user_id) THEN 15 ELSE 0 END
          + CASE WHEN EXISTS (SELECT 1 FROM project j WHERE j.user_id = p.user_id) THEN 15 ELSE 0 END
          + CASE WHEN EXISTS (SELECT 1 FROM profile_item i WHERE i.user_id = p.user_id) THEN 10 ELSE 0 END)::int
  FROM student_profile p WHERE p.user_id = p_user_id $$;

-- ---------------------------------------------------------------------
-- AI SEARCH, part 1: "meaning fingerprints"
-- Each student gets a 16-number vector (one number per skill category),
-- weighted by skill level and trust.  A search phrase is turned into the
-- same kind of vector, and similarity = cosine of the angle between them.
-- (Same idea as pgvector / embeddings, implemented in plain SQL.)
-- ---------------------------------------------------------------------
CREATE FUNCTION l2_normalize(v real[]) RETURNS real[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN s.n IS NULL OR s.n = 0 THEN v
              ELSE (SELECT array_agg((t.x / s.n)::real ORDER BY t.i) FROM unnest(v) WITH ORDINALITY AS t(x, i)) END
  FROM (SELECT sqrt(sum(u.x * u.x)) AS n FROM unnest(v) AS u(x)) s $$;

CREATE FUNCTION cosine_sim(a real[], b real[]) RETURNS float8 LANGUAGE sql IMMUTABLE AS $$
  -- both vectors are unit length with 16 dimensions, so the dot product IS the cosine.
  -- Written out term by term so PostgreSQL can inline it (about 50x faster than unnest()).
  SELECT (a[1]*b[1] + a[2]*b[2] + a[3]*b[3] + a[4]*b[4] + a[5]*b[5] + a[6]*b[6] + a[7]*b[7] + a[8]*b[8]
        + a[9]*b[9] + a[10]*b[10] + a[11]*b[11] + a[12]*b[12] + a[13]*b[13] + a[14]*b[14] + a[15]*b[15] + a[16]*b[16])::float8 $$;

CREATE FUNCTION refresh_embeddings(p_user_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  WITH w AS (
    SELECT c.user_id, sk.category_id AS d, SUM(c.level * (1 + c.trust_score / 50.0)) AS w
    FROM skill_claim c JOIN skill sk ON sk.skill_id = c.skill_id
    WHERE p_user_id IS NULL OR c.user_id = p_user_id
    GROUP BY c.user_id, sk.category_id
  ), raw AS (
    SELECT u.user_id, array_agg(COALESCE(w.w, 0)::real ORDER BY g.d) AS v
    FROM (SELECT DISTINCT user_id FROM w) u
    CROSS JOIN generate_series(1, 16) AS g(d)
    LEFT JOIN w ON w.user_id = u.user_id AND w.d = g.d
    GROUP BY u.user_id
  ), norm AS (SELECT user_id, l2_normalize(v) AS v,
                     sqrt((SELECT sum(x * x) FROM unnest(v) AS q(x)))::real AS strength FROM raw)
  UPDATE student_profile p
     SET embedding = n.v, strength = n.strength,
         concepts  = COALESCE((SELECT array_agg(t.i::int) FROM unnest(n.v) WITH ORDINALITY AS t(x, i) WHERE t.x >= 0.3), '{}')
    FROM norm n WHERE p.user_id = n.user_id;

  IF p_user_id IS NOT NULL AND NOT FOUND THEN       -- student deleted their last skill
    UPDATE student_profile SET embedding = NULL, strength = 0, concepts = '{}' WHERE user_id = p_user_id;
  END IF;
END $$;

CREATE FUNCTION embed_query(p_text text) RETURNS real[] LANGUAGE sql STABLE AS $$
  WITH toks AS (SELECT DISTINCT lower(m[1]) AS tok FROM regexp_matches(lower(p_text), '([a-z0-9#+.]+)', 'g') AS m),
       agg  AS (SELECT a.category_id AS d, SUM(a.weight) AS w
                FROM toks t JOIN skill_alias a ON a.alias = t.tok GROUP BY a.category_id)
  SELECT l2_normalize(array_agg(COALESCE(agg.w, 0)::real ORDER BY g.d))
  FROM generate_series(1, 16) AS g(d) LEFT JOIN agg ON agg.d = g.d $$;

-- ---------------------------------------------------------------------
-- SEARCH FUNCTIONS (SECURITY DEFINER: they only ever return PUBLIC profiles)
-- ---------------------------------------------------------------------
-- (a) AI search: GIN shortlist on "concepts", then cosine re-ranking
CREATE FUNCTION search_students_ai(p_query text, p_limit int DEFAULT 24)
RETURNS TABLE (user_id bigint, full_name text, username text, headline text, university text, score float8, top_skills text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH q  AS (SELECT embed_query(p_query) AS v),
       qm AS (SELECT q.v, (SELECT max(y) FROM unnest(q.v) AS y) AS mx FROM q),
       -- MATERIALIZED makes the query vector a plain column, which lets cosine_sim() be inlined (20x faster)
       qd AS MATERIALIZED (SELECT qm.v, COALESCE((SELECT array_agg(t.i::int) FROM unnest(qm.v) WITH ORDINALITY AS t(x, i)
                                      WHERE qm.mx > 0 AND t.x >= 0.5 * qm.mx), '{}') AS dims FROM qm),
       cand AS (
         -- meaning match (cosine) x a small bonus for strong, well-evidenced skills
         SELECT p.user_id, p.username, p.headline, p.university,
                cosine_sim(p.embedding, qd.v) * (0.75 + 0.25 * LEAST(1.0, p.strength / 40.0)) AS sim
         FROM student_profile p, qd
         WHERE p.is_public AND p.embedding IS NOT NULL AND p.concepts && qd.dims
       ),
       best AS (SELECT c.*, u.full_name FROM cand c JOIN app_user u ON u.user_id = c.user_id
                ORDER BY c.sim DESC, c.user_id LIMIT p_limit)
  SELECT b.user_id, b.full_name, b.username, b.headline, b.university, b.sim,
         ARRAY(SELECT s.name FROM skill_claim k JOIN skill s ON s.skill_id = k.skill_id
               WHERE k.user_id = b.user_id ORDER BY k.trust_score DESC, k.level DESC LIMIT 5)
  FROM best b ORDER BY b.sim DESC, b.user_id $$;

-- (b) Exact skill search - the query used by the EXPLAIN demo (B-tree index)
CREATE FUNCTION search_students_skill(p_skill text, p_min_trust numeric DEFAULT 0, p_limit int DEFAULT 24)
RETURNS TABLE (user_id bigint, full_name text, username text, headline text, university text, level int, trust_score numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.user_id, u.full_name, p.username, p.headline, p.university, c.level::int, c.trust_score
  FROM skill s
  JOIN skill_claim c ON c.skill_id = s.skill_id
  JOIN student_profile p ON p.user_id = c.user_id
  JOIN app_user u ON u.user_id = p.user_id
  WHERE lower(s.name) = lower(p_skill) AND p.is_public AND c.trust_score >= p_min_trust
  ORDER BY c.trust_score DESC, c.level DESC, p.user_id
  LIMIT p_limit $$;

-- (c) Partial name search (GIN trigram index)
CREATE FUNCTION search_students_name(p_text text, p_limit int DEFAULT 24)
RETURNS TABLE (user_id bigint, full_name text, username text, headline text, university text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.user_id, u.full_name, p.username, p.headline, p.university
  FROM app_user u JOIN student_profile p ON p.user_id = u.user_id
  WHERE u.full_name ILIKE '%' || p_text || '%' AND p.is_public
  ORDER BY u.full_name, p.user_id LIMIT p_limit $$;

-- ---------------------------------------------------------------------
-- JOB MATCH: which skills does a job description ask for, and does the student have them?
-- ---------------------------------------------------------------------
CREATE FUNCTION job_match(p_user_id bigint, p_job_text text)
RETURNS TABLE (skill text, category text, has_skill boolean, level int, trust numeric)
LANGUAGE sql STABLE AS $$
  WITH toks AS (SELECT DISTINCT lower(m[1]) AS tok FROM regexp_matches(lower(p_job_text), '([a-z0-9#+.]+)', 'g') AS m),
       req AS (
         SELECT s.skill_id FROM skill s
          WHERE lower(p_job_text) ~ ('(^|[^a-z0-9])' || regexp_replace(lower(s.name), '([.+*?()\[\]{}|^$\\])', '\\\1', 'g') || '($|[^a-z0-9])')
         UNION
         SELECT a.skill_id FROM toks t JOIN skill_alias a ON a.alias = t.tok WHERE a.skill_id IS NOT NULL
       )
  SELECT s.name, sc.name, (c.claim_id IS NOT NULL), COALESCE(c.level, 0)::int, COALESCE(c.trust_score, 0)
  FROM req r
  JOIN skill s ON s.skill_id = r.skill_id
  JOIN skill_category sc ON sc.category_id = s.category_id
  LEFT JOIN skill_claim c ON c.skill_id = r.skill_id AND c.user_id = p_user_id
  ORDER BY (c.claim_id IS NOT NULL) DESC, s.name $$;

-- ---------------------------------------------------------------------
-- PROFILE AS JSON  (used for the CV, the portfolio page AND history snapshots)
-- SECURITY INVOKER: row-level security decides what the caller may see.
-- ---------------------------------------------------------------------
CREATE FUNCTION build_profile_json(p_user_id bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'user_id', p.user_id, 'username', p.username, 'full_name', u.full_name,
    'headline', p.headline, 'bio', p.bio, 'university', p.university,
    'location', to_jsonb(p.location), 'is_public', p.is_public, 'theme', p.theme,
    'settings', p.settings, 'updated_at', p.updated_at,
    'completeness', profile_completeness(p.user_id),
    'skills', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'claim_id', c.claim_id, 'skill', s.name, 'category', sc.name, 'category_id', sc.category_id,
          'level', c.level, 'trust', c.trust_score,
          'evidence', (SELECT COALESCE(jsonb_agg(jsonb_build_object('evidence_id', e.evidence_id, 'type', e.type, 'title', e.title, 'url', e.url) ORDER BY e.evidence_id), '[]'::jsonb)
                       FROM evidence e WHERE e.claim_id = c.claim_id),
          'endorsements', (SELECT COALESCE(jsonb_agg(jsonb_build_object('endorsement_id', n.endorsement_id, 'by', eu.full_name, 'by_id', n.endorser_id, 'comment', n.comment) ORDER BY n.endorsement_id), '[]'::jsonb)
                           FROM endorsement n JOIN app_user eu ON eu.user_id = n.endorser_id WHERE n.claim_id = c.claim_id)
        ) ORDER BY c.trust_score DESC, c.level DESC, s.name)
      FROM skill_claim c JOIN skill s ON s.skill_id = c.skill_id JOIN skill_category sc ON sc.category_id = s.category_id
      WHERE c.user_id = p.user_id), '[]'::jsonb),
    'projects', COALESCE((SELECT jsonb_agg(jsonb_build_object('project_id', j.project_id, 'title', j.title, 'description', j.description, 'url', j.url, 'tech', j.tech) ORDER BY j.project_id)
                          FROM project j WHERE j.user_id = p.user_id), '[]'::jsonb),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('item_id', i.item_id, 'kind', i.kind, 'title', i.title, 'organization', i.organization, 'start_date', i.start_date, 'end_date', i.end_date, 'details', i.details) ORDER BY i.start_date DESC NULLS LAST, i.item_id)
                       FROM profile_item i WHERE i.user_id = p.user_id), '[]'::jsonb)
  )
  FROM student_profile p JOIN app_user u ON u.user_id = p.user_id
  WHERE p.user_id = p_user_id $$;

-- ---------------------------------------------------------------------
-- TIME TRAVEL: keep one row per version, each with the period it was valid.
-- Several changes inside ONE transaction collapse into a single version.
-- ---------------------------------------------------------------------
CREATE FUNCTION snapshot_profile(p_user_id bigint, p_reason text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_snap jsonb := build_profile_json(p_user_id);
BEGIN
  IF v_snap IS NULL THEN RETURN; END IF;
  -- same transaction already created the current version -> just refresh it
  UPDATE profile_history SET snapshot = v_snap, reason = COALESCE(p_reason, reason)
   WHERE user_id = p_user_id AND upper_inf(valid_during) AND lower(valid_during) = now();
  IF NOT FOUND THEN
    UPDATE profile_history SET valid_during = tstzrange(lower(valid_during), now())      -- close the old version
     WHERE user_id = p_user_id AND upper_inf(valid_during);
    INSERT INTO profile_history (user_id, snapshot, valid_during, reason)
    VALUES (p_user_id, v_snap, tstzrange(now(), NULL), p_reason);                         -- open the new one
  END IF;
END $$;

-- RESTORE an old version (application-level recovery).  SECURITY INVOKER: RLS applies.
CREATE FUNCTION restore_profile(p_history_id bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE h profile_history%ROWTYPE; s jsonb; sk jsonb;
BEGIN
  SELECT * INTO h FROM profile_history WHERE history_id = p_history_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'version not found' USING ERRCODE = 'P0002'; END IF;
  IF h.user_id IS DISTINCT FROM app_uid() AND current_user <> 'sl_admin' THEN
    RAISE EXCEPTION 'you can only restore your own profile' USING ERRCODE = '42501';
  END IF;
  s := h.snapshot;
  UPDATE student_profile
     SET headline = s->>'headline', bio = s->>'bio', university = s->>'university',
         theme = COALESCE(s->>'theme', theme), settings = COALESCE(s->'settings', settings)
   WHERE user_id = h.user_id;
  FOR sk IN SELECT * FROM jsonb_array_elements(s->'skills') LOOP
    INSERT INTO skill_claim (user_id, skill_id, level)
    SELECT h.user_id, sl.skill_id, (sk->>'level')::smallint FROM skill sl WHERE sl.name = sk->>'skill'
    ON CONFLICT (user_id, skill_id) DO UPDATE SET level = EXCLUDED.level;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- TRIGGER FUNCTIONS
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE FUNCTION refresh_trust(p_claim_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user bigint;
BEGIN
  UPDATE skill_claim SET trust_score = calculate_trust_score(claim_id)
   WHERE claim_id = p_claim_id RETURNING user_id INTO v_user;
  IF v_user IS NOT NULL THEN PERFORM refresh_embeddings(v_user); END IF;
END $$;

CREATE FUNCTION trg_refresh_trust() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN PERFORM refresh_trust(OLD.claim_id); ELSE PERFORM refresh_trust(NEW.claim_id); END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION trg_refresh_embedding() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN PERFORM refresh_embeddings(OLD.user_id); ELSE PERFORM refresh_embeddings(NEW.user_id); END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION trg_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user bigint; v_claim bigint;
BEGIN
  IF TG_TABLE_NAME IN ('skill_claim', 'project', 'profile_item', 'student_profile') THEN
    IF TG_OP = 'DELETE' THEN v_user := OLD.user_id; ELSE v_user := NEW.user_id; END IF;
  ELSE   -- evidence / endorsement: go through the claim
    IF TG_OP = 'DELETE' THEN v_claim := OLD.claim_id; ELSE v_claim := NEW.claim_id; END IF;
    SELECT user_id INTO v_user FROM skill_claim WHERE claim_id = v_claim;
  END IF;
  IF v_user IS NOT NULL AND EXISTS (SELECT 1 FROM student_profile WHERE user_id = v_user) THEN
    PERFORM snapshot_profile(v_user, TG_TABLE_NAME || ' ' || lower(TG_OP));
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION trg_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; v_id bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN r := to_jsonb(OLD); ELSE r := to_jsonb(NEW); END IF;
  v_id := COALESCE((r->>'claim_id')::bigint, (r->>'endorsement_id')::bigint, (r->>'evidence_id')::bigint);
  INSERT INTO audit_log (actor_id, action, entity, entity_id, detail)
  VALUES (app_uid(), lower(TG_OP), TG_TABLE_NAME, v_id, r - 'embedding');
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------
-- API HELPERS: accounts and catalogue  (called by the login role before a role is chosen)
-- ---------------------------------------------------------------------
CREATE FUNCTION api_register(p_email text, p_hash text, p_name text, p_role user_role, p_username text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id bigint;
BEGIN
  IF p_role = 'admin' THEN RAISE EXCEPTION 'cannot self-register as admin' USING ERRCODE = '42501'; END IF;
  INSERT INTO app_user (email, password_hash, full_name, role) VALUES (lower(p_email), p_hash, p_name, p_role) RETURNING user_id INTO v_id;
  IF p_role = 'student' THEN
    INSERT INTO student_profile (user_id, username) VALUES (v_id, lower(p_username));
    PERFORM snapshot_profile(v_id, 'registered');
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION api_find_user(p_email text)
RETURNS TABLE (user_id bigint, password_hash text, full_name text, role user_role, username text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.user_id, u.password_hash, u.full_name, u.role, p.username
  FROM app_user u LEFT JOIN student_profile p ON p.user_id = u.user_id WHERE u.email = lower(p_email) $$;

CREATE FUNCTION ensure_skill(p_name text, p_category int) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id int;
BEGIN
  SELECT skill_id INTO v_id FROM skill WHERE lower(name) = lower(trim(p_name));
  IF v_id IS NULL THEN
    INSERT INTO skill (name, category_id) VALUES (trim(p_name), p_category) RETURNING skill_id INTO v_id;
    INSERT INTO skill_alias (alias, category_id, skill_id, weight) VALUES (lower(trim(p_name)), p_category, v_id, 2) ON CONFLICT DO NOTHING;
  END IF;
  RETURN v_id;
END $$;

-- ENDORSE: takes an EXCLUSIVE row lock on the claim, so two people endorsing at once are serialised
CREATE FUNCTION endorse_claim(p_claim_id bigint, p_comment text DEFAULT NULL) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me bigint := app_uid(); v_role user_role; v_owner bigint; v_trust numeric;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'login required' USING ERRCODE = '42501'; END IF;
  SELECT role INTO v_role FROM app_user WHERE user_id = v_me;
  IF v_role NOT IN ('student', 'endorser') THEN RAISE EXCEPTION 'only students and teachers can endorse' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_owner FROM skill_claim WHERE claim_id = p_claim_id FOR UPDATE;      -- X lock
  IF v_owner IS NULL THEN RAISE EXCEPTION 'skill claim not found' USING ERRCODE = 'P0002'; END IF;
  IF v_owner = v_me THEN RAISE EXCEPTION 'you cannot endorse your own skill' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM student_profile WHERE user_id = v_owner AND is_public) THEN
    RAISE EXCEPTION 'this profile is private' USING ERRCODE = '42501';
  END IF;
  INSERT INTO endorsement (claim_id, endorser_id, comment) VALUES (p_claim_id, v_me, NULLIF(trim(p_comment), ''));
  SELECT trust_score INTO v_trust FROM skill_claim WHERE claim_id = p_claim_id;
  RETURN v_trust;
END $$;

-- Landing-page numbers
CREATE FUNCTION public_stats() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'students',     (SELECT count(*) FROM student_profile),
    'skills',       (SELECT count(*) FROM skill_claim),
    'evidence',     (SELECT count(*) FROM evidence),
    'endorsements', (SELECT count(*) FROM endorsement),
    'teachers',     (SELECT count(*) FROM app_user WHERE role = 'endorser')) $$;
