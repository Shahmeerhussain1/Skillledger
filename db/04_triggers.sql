-- =====================================================================
-- SkillLedger  |  04  Triggers
-- Trigger NAMES decide the firing order (alphabetical): a_* first, z_* last.
-- =====================================================================

-- Evidence / endorsements change a claim's trust score
CREATE TRIGGER a_refresh_trust AFTER INSERT OR DELETE ON evidence
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_trust();
CREATE TRIGGER a_refresh_trust AFTER INSERT OR DELETE ON endorsement
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_trust();

-- Claims changing => the student's AI "fingerprint" changes
CREATE TRIGGER a_refresh_embedding AFTER INSERT OR DELETE OR UPDATE OF level ON skill_claim
  FOR EACH ROW EXECUTE FUNCTION trg_refresh_embedding();

-- Keep updated_at honest
CREATE TRIGGER a_touch BEFORE UPDATE ON student_profile
  FOR EACH ROW EXECUTE FUNCTION trg_touch();

-- Audit trail for the things that matter for trust
CREATE TRIGGER m_audit AFTER INSERT OR DELETE ON skill_claim  FOR EACH ROW EXECUTE FUNCTION trg_audit();
CREATE TRIGGER m_audit AFTER INSERT OR DELETE ON evidence     FOR EACH ROW EXECUTE FUNCTION trg_audit();
CREATE TRIGGER m_audit AFTER INSERT OR DELETE ON endorsement  FOR EACH ROW EXECUTE FUNCTION trg_audit();

-- Time travel: every change creates / refreshes a profile version
CREATE TRIGGER z_snapshot AFTER INSERT OR UPDATE OR DELETE ON skill_claim   FOR EACH ROW EXECUTE FUNCTION trg_snapshot();
CREATE TRIGGER z_snapshot AFTER INSERT OR UPDATE OR DELETE ON evidence      FOR EACH ROW EXECUTE FUNCTION trg_snapshot();
CREATE TRIGGER z_snapshot AFTER INSERT OR UPDATE OR DELETE ON endorsement   FOR EACH ROW EXECUTE FUNCTION trg_snapshot();
CREATE TRIGGER z_snapshot AFTER INSERT OR UPDATE OR DELETE ON project       FOR EACH ROW EXECUTE FUNCTION trg_snapshot();
CREATE TRIGGER z_snapshot AFTER INSERT OR UPDATE OR DELETE ON profile_item  FOR EACH ROW EXECUTE FUNCTION trg_snapshot();
-- (only user-editable columns: embedding refreshes must NOT create a new version)
CREATE TRIGGER z_snapshot AFTER UPDATE OF headline, bio, university, location, is_public, theme, settings ON student_profile
  FOR EACH ROW EXECUTE FUNCTION trg_snapshot();
