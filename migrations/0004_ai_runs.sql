-- AI proposals ("AI predlog"): one row per Workers AI run. It is the record of who ran what (so no
-- audit line), the base for the daily limit, and the saved proposal shown again without a new run.
CREATE TABLE ai_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  at           TEXT NOT NULL,
  actor        TEXT NOT NULL,
  question_id  TEXT NOT NULL,
  filter_key   TEXT NOT NULL,        -- e.g. "included|" or "included_new|Dubai"
  responses    INTEGER NOT NULL,     -- how many responses were taken into account
  output       TEXT NOT NULL CHECK (length(output) <= 20000),
  model        TEXT NOT NULL,
  tokens       INTEGER
);
CREATE INDEX ai_runs_at ON ai_runs (at);
CREATE INDEX ai_runs_lookup ON ai_runs (filter_key, question_id, id);
