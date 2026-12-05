-- =====================================================================
-- SkillLedger  |  05  Role-based access control
--   1. GRANTs            : which role may touch which table / column
--   2. Row-level security: which ROWS each role may see or change
-- Roles: sl_public (anonymous visitor), sl_student, sl_endorser, sl_recruiter, sl_admin
-- =====================================================================

-- ---------- 1. GRANTS (column-level where it matters) ----------
GRANT USAGE ON SCHEMA public TO sl_public, sl_student, sl_endorser, sl_recruiter, sl_admin, sl_app;

-- public catalogue
GRANT SELECT ON skill_category, skill, skill_alias TO sl_public, sl_student, sl_endorser, sl_recruiter, sl_admin;

-- accounts: nobody but admin may read e-mail or password hash
GRANT SELECT (user_id, full_name, role, created_at) ON app_user TO sl_public, sl_student, sl_endorser, sl_recruiter;

-- read access to profile data (rows are limited by RLS below)
GRANT SELECT ON student_profile, skill_claim, evidence, endorsement, project, profile_item
  TO sl_public, sl_student, sl_endorser, sl_recruiter;
GRANT SELECT ON profile_history TO sl_student, sl_recruiter;

-- students edit only their own profile, and only these columns
GRANT UPDATE (headline, bio, university, location, is_public, theme, settings) ON student_profile TO sl_student;
-- ...and may NOT write trust_score: the database computes it
GRANT INSERT (user_id, skill_id, level) ON skill_claim TO sl_student;
GRANT UPDATE (level)                    ON skill_claim TO sl_student;
GRANT DELETE                            ON skill_claim TO sl_student;
GRANT INSERT, UPDATE, DELETE ON evidence, project, profile_item TO sl_student;
GRANT INSERT, DELETE ON endorsement TO sl_student, sl_endorser;

GRANT SELECT, INSERT, UPDATE, DELETE ON shortlist TO sl_recruiter;

-- admin: everything
GRANT ALL ON ALL TABLES IN SCHEMA public TO sl_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sl_student, sl_endorser, sl_recruiter, sl_admin;

-- functions: internal ones are not callable by ordinary roles
REVOKE ALL ON FUNCTION snapshot_profile(bigint, text), refresh_trust(bigint), refresh_embeddings(bigint),
                       api_register(text, text, text, user_role, text), api_find_user(text), ensure_skill(text, int),
                       endorse_claim(bigint, text), restore_profile(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_register(text, text, text, user_role, text), api_find_user(text) TO sl_app;
GRANT EXECUTE ON FUNCTION ensure_skill(text, int)       TO sl_student;
GRANT EXECUTE ON FUNCTION endorse_claim(bigint, text)   TO sl_student, sl_endorser;
GRANT EXECUTE ON FUNCTION restore_profile(bigint)       TO sl_student, sl_admin;

-- ---------- 2. ROW-LEVEL SECURITY ----------
ALTER TABLE student_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE skill_claim     ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence        ENABLE ROW LEVEL SECURITY;
ALTER TABLE endorsement     ENABLE ROW LEVEL SECURITY;
ALTER TABLE project         ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_item    ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE shortlist       ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log       ENABLE ROW LEVEL SECURITY;

-- admin sees and changes everything
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_profile','skill_claim','evidence','endorsement','project','profile_item','profile_history','shortlist','audit_log'] LOOP
    EXECUTE format('CREATE POLICY admin_all ON %I FOR ALL TO sl_admin USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- profiles: public ones are visible to everybody, private ones only to their owner
CREATE POLICY see_public ON student_profile FOR SELECT
  TO sl_public, sl_student, sl_endorser, sl_recruiter USING (is_public OR user_id = app_uid());
CREATE POLICY edit_own   ON student_profile FOR UPDATE
  TO sl_student USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());

-- everything attached to a profile is visible exactly when the profile is visible
-- (the sub-select is itself filtered by the policy above)
CREATE POLICY see_claim ON skill_claim FOR SELECT TO sl_public, sl_student, sl_endorser, sl_recruiter
  USING (EXISTS (SELECT 1 FROM student_profile p WHERE p.user_id = skill_claim.user_id));
CREATE POLICY own_claim ON skill_claim FOR ALL TO sl_student
  USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());

CREATE POLICY see_evidence ON evidence FOR SELECT TO sl_public, sl_student, sl_endorser, sl_recruiter
  USING (EXISTS (SELECT 1 FROM skill_claim c WHERE c.claim_id = evidence.claim_id));
CREATE POLICY own_evidence ON evidence FOR ALL TO sl_student
  USING (claim_owner(claim_id) = app_uid()) WITH CHECK (claim_owner(claim_id) = app_uid());

CREATE POLICY see_endorsement ON endorsement FOR SELECT TO sl_public, sl_student, sl_endorser, sl_recruiter
  USING (EXISTS (SELECT 1 FROM skill_claim c WHERE c.claim_id = endorsement.claim_id));
CREATE POLICY give_endorsement ON endorsement FOR INSERT TO sl_student, sl_endorser
  WITH CHECK (endorser_id = app_uid() AND claim_owner(claim_id) <> app_uid());
CREATE POLICY withdraw_endorsement ON endorsement FOR DELETE TO sl_student, sl_endorser
  USING (endorser_id = app_uid());

CREATE POLICY see_project ON project FOR SELECT TO sl_public, sl_student, sl_endorser, sl_recruiter
  USING (EXISTS (SELECT 1 FROM student_profile p WHERE p.user_id = project.user_id));
CREATE POLICY own_project ON project FOR ALL TO sl_student
  USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());

CREATE POLICY see_item ON profile_item FOR SELECT TO sl_public, sl_student, sl_endorser, sl_recruiter
  USING (EXISTS (SELECT 1 FROM student_profile p WHERE p.user_id = profile_item.user_id));
CREATE POLICY own_item ON profile_item FOR ALL TO sl_student
  USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());

-- time travel: owner sees own versions, recruiters see versions of public profiles
CREATE POLICY own_history ON profile_history FOR SELECT TO sl_student USING (user_id = app_uid());
CREATE POLICY recruiter_history ON profile_history FOR SELECT TO sl_recruiter
  USING (EXISTS (SELECT 1 FROM student_profile p WHERE p.user_id = profile_history.user_id));

-- a recruiter's shortlist is private to that recruiter
CREATE POLICY own_shortlist ON shortlist FOR ALL TO sl_recruiter
  USING (recruiter_id = app_uid()) WITH CHECK (recruiter_id = app_uid());
