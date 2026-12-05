-- =====================================================================
-- SkillLedger  |  02  Schema: types, tables, constraints, indexes
-- =====================================================================

-- ---- Object-relational features (Lecture 2): enum + composite types ----
CREATE TYPE user_role     AS ENUM ('student', 'endorser', 'recruiter', 'admin');
CREATE TYPE evidence_type AS ENUM ('github', 'certificate', 'project', 'article', 'video', 'other');
CREATE TYPE item_kind     AS ENUM ('education', 'experience');
CREATE TYPE geo_location  AS (city text, country text);          -- user-defined composite (object) type

-- ---- Accounts ----
CREATE TABLE app_user (
  user_id       bigserial   PRIMARY KEY,
  email         text        NOT NULL UNIQUE,
  password_hash text        NOT NULL,
  full_name     text        NOT NULL,
  role          user_role   NOT NULL DEFAULT 'student',
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Only students have a profile (1:1 with app_user)
CREATE TABLE student_profile (
  user_id    bigint      PRIMARY KEY REFERENCES app_user ON DELETE CASCADE,
  username   text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,40}$'),
  headline   text,
  bio        text,
  university text,
  location   geo_location,
  is_public  boolean     NOT NULL DEFAULT true,
  theme      text        NOT NULL DEFAULT 'aurora',
  settings   jsonb       NOT NULL DEFAULT '{}'::jsonb,         -- semi-structured data (Lecture 1): portfolio theme, CV template, links
  embedding  real[],                                            -- 16-number "meaning fingerprint" used by AI search
  strength   real        NOT NULL DEFAULT 0,                    -- how strong / well-evidenced the skills are (norm before normalising)
  concepts   int[]       NOT NULL DEFAULT '{}',                 -- strongest concept dimensions (GIN-indexed shortlist)
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---- Skill catalogue ----
CREATE TABLE skill_category (
  category_id smallint PRIMARY KEY,                             -- also the dimension number in the embedding
  name        text     NOT NULL UNIQUE
);
CREATE TABLE skill (
  skill_id    serial   PRIMARY KEY,
  name        text     NOT NULL UNIQUE,
  category_id smallint NOT NULL REFERENCES skill_category
);
CREATE TABLE skill_alias (                                       -- words that map to a category (and optionally a skill)
  alias_id    serial   PRIMARY KEY,
  alias       text     NOT NULL,
  category_id smallint NOT NULL REFERENCES skill_category,
  skill_id    int      REFERENCES skill ON DELETE CASCADE,
  weight      real     NOT NULL DEFAULT 1,
  UNIQUE (alias, category_id)
);
CREATE INDEX idx_alias_alias ON skill_alias (alias);

-- ---- The heart of the app: a CLAIM is "I know skill X at level N" ----
CREATE TABLE skill_claim (
  claim_id    bigserial    PRIMARY KEY,
  user_id     bigint       NOT NULL REFERENCES app_user ON DELETE CASCADE,
  skill_id    int          NOT NULL REFERENCES skill,
  level       smallint     NOT NULL CHECK (level BETWEEN 1 AND 5),
  trust_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (trust_score BETWEEN 0 AND 100),   -- computed by the database only
  created_at  timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (user_id, skill_id)
);

CREATE TABLE evidence (
  evidence_id bigserial     PRIMARY KEY,
  claim_id    bigint        NOT NULL REFERENCES skill_claim ON DELETE CASCADE,
  type        evidence_type NOT NULL DEFAULT 'other',
  title       text          NOT NULL,
  url         text,
  created_at  timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE endorsement (
  endorsement_id bigserial   PRIMARY KEY,
  claim_id       bigint      NOT NULL REFERENCES skill_claim ON DELETE CASCADE,
  endorser_id    bigint      NOT NULL REFERENCES app_user,
  comment        text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, endorser_id)
);

CREATE TABLE project (
  project_id  bigserial   PRIMARY KEY,
  user_id     bigint      NOT NULL REFERENCES app_user ON DELETE CASCADE,
  title       text        NOT NULL,
  description text,
  url         text,
  tech        text[]      NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE profile_item (                                      -- education + work experience rows
  item_id      bigserial PRIMARY KEY,
  user_id      bigint    NOT NULL REFERENCES app_user ON DELETE CASCADE,
  kind         item_kind NOT NULL,
  title        text      NOT NULL,
  organization text,
  start_date   date,
  end_date     date,
  details      text
);

-- ---- Time travel: every version of a profile, with the period it was valid ----
CREATE TABLE profile_history (
  history_id   bigserial   PRIMARY KEY,
  user_id      bigint      NOT NULL REFERENCES app_user ON DELETE CASCADE,
  snapshot     jsonb       NOT NULL,
  valid_during tstzrange   NOT NULL,
  reason       text,
  -- a profile can never have two versions valid at the same moment
  CONSTRAINT history_no_overlap EXCLUDE USING gist (user_id WITH =, valid_during WITH &&)
);

CREATE TABLE shortlist (
  recruiter_id bigint      NOT NULL REFERENCES app_user ON DELETE CASCADE,
  student_id   bigint      NOT NULL REFERENCES app_user ON DELETE CASCADE,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recruiter_id, student_id)
);

CREATE TABLE audit_log (
  audit_id  bigserial   PRIMARY KEY,
  actor_id  bigint,
  action    text        NOT NULL,
  entity    text        NOT NULL,
  entity_id bigint,
  detail    jsonb,
  at        timestamptz NOT NULL DEFAULT now()
);

-- Scratch table for the ADBMS Lab page (transactions / locks / MVCC demos)
CREATE TABLE lab_ledger (
  id      serial        PRIMARY KEY,
  label   text          NOT NULL,
  balance numeric(12,2) NOT NULL CHECK (balance >= 0)
);

-- =====================================================================
-- INDEXES  (Lecture 3 + 6).  Each one exists for a specific query.
-- =====================================================================
-- Recruiter search "best students for skill X": equality on skill_id + sorted by trust (B-tree, covering)
CREATE INDEX idx_claim_skill_trust ON skill_claim (skill_id, trust_score DESC) INCLUDE (user_id, level);
-- "all claims of one student" (profile page)
CREATE INDEX idx_claim_user        ON skill_claim (user_id);
CREATE INDEX idx_evidence_claim    ON evidence (claim_id);
CREATE INDEX idx_endorse_claim     ON endorsement (claim_id);
CREATE INDEX idx_endorse_endorser  ON endorsement (endorser_id);
CREATE INDEX idx_project_user      ON project (user_id);
CREATE INDEX idx_item_user         ON profile_item (user_id);
-- Partial name search ("%ayesha%"): GIN trigram index
CREATE INDEX idx_user_name_trgm    ON app_user USING gin (full_name gin_trgm_ops);
-- AI search shortlist: array overlap on strongest concepts
CREATE INDEX idx_profile_concepts  ON student_profile USING gin (concepts);
CREATE INDEX idx_audit_at          ON audit_log (at DESC);
-- (history lookups use the GiST index created by the EXCLUDE constraint)

INSERT INTO lab_ledger (label, balance) VALUES ('Alice account', 1000), ('Bob account', 500);
