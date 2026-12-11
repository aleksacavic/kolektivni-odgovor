-- A run is recorded BEFORE the model is called ("pending"), so the daily limit counts every attempt
-- and two concurrent runs cannot both take the last slot. Only "done" rows are shown as proposals.
ALTER TABLE ai_runs ADD COLUMN state TEXT NOT NULL DEFAULT 'done' CHECK (state IN ('pending', 'done', 'failed'));
