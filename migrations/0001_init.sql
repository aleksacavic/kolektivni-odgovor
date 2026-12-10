-- Individual responses to the questionnaire. One row per submission; the answers are both kept as
-- JSON (for display and export) and one row per answer in `answers` (for statistics in SQL).
CREATE TABLE responses (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT NOT NULL,
  form_version  TEXT NOT NULL,
  email         TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  group_key     TEXT NOT NULL DEFAULT '',   -- the country, as normalised by src/form.ts
  answers_json  TEXT NOT NULL,
  consent_at    TEXT NOT NULL,
  -- The administrators' review: 'new' (not yet looked at), 'included' (part of the country's
  -- collective answer), 'excluded' (duplicate, spam or out of scope).
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'included', 'excluded')),
  reviewed_at   TEXT,
  reviewed_by   TEXT,
  admin_note    TEXT CHECK (admin_note IS NULL OR length(admin_note) <= 2000)
);
CREATE INDEX responses_group ON responses (group_key);
CREATE INDEX responses_email ON responses (email);

CREATE TABLE answers (
  response_id  INTEGER NOT NULL REFERENCES responses (id) ON DELETE CASCADE,
  question_id  TEXT NOT NULL,
  value        TEXT NOT NULL,
  is_other     INTEGER NOT NULL DEFAULT 0 CHECK (is_other IN (0, 1))
);
CREATE INDEX answers_question ON answers (question_id, value);
CREATE INDEX answers_response ON answers (response_id);

-- What administrators did, and when: the admin's login email, the action and the response id only.
CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL CHECK (action IN ('view', 'review', 'delete', 'export')),
  target_id  INTEGER,
  detail     TEXT
);
CREATE INDEX audit_log_at ON audit_log (at);
