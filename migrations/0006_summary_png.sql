-- "PNG sažetak": the latest shareable summary image (statistics + AI drafts), kept for all admins
-- until a new one is generated. D1 values are limited to about 2 MB, so the image is stored in
-- chunks. Only one summary is kept: a new one replaces the old (one batch).
CREATE TABLE summary_png (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT NOT NULL,
  actor       TEXT NOT NULL,
  filter_key  TEXT NOT NULL,
  bytes       INTEGER NOT NULL CHECK (bytes > 0 AND bytes <= 8000000),
  chunks      INTEGER NOT NULL CHECK (chunks BETWEEN 1 AND 32)
);
CREATE TABLE summary_png_chunks (
  summary_id  INTEGER NOT NULL REFERENCES summary_png (id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,
  data        BLOB NOT NULL,
  PRIMARY KEY (summary_id, idx)
);
