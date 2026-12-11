-- The PNG summary is now a set of phone-screen pages (1080x1920), so that messaging apps that shrink
-- photos (WhatsApp: about 1600 px on the long side) keep it readable. The page also builds a PDF from
-- the same pages for sharing as a document. The old single-image tables held no data worth keeping.
DROP TABLE IF EXISTS summary_png_chunks;
DROP TABLE IF EXISTS summary_png;
CREATE TABLE summary_png (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT NOT NULL,
  actor       TEXT NOT NULL,
  filter_key  TEXT NOT NULL,
  pages       INTEGER NOT NULL CHECK (pages BETWEEN 1 AND 20),
  bytes       INTEGER NOT NULL CHECK (bytes > 0 AND bytes <= 8000000)
);
CREATE TABLE summary_png_pages (
  summary_id  INTEGER NOT NULL REFERENCES summary_png (id) ON DELETE CASCADE,
  page        INTEGER NOT NULL,
  bytes       INTEGER NOT NULL,
  chunks      INTEGER NOT NULL,
  PRIMARY KEY (summary_id, page)
);
CREATE TABLE summary_png_chunks (
  summary_id  INTEGER NOT NULL,
  page        INTEGER NOT NULL,
  idx         INTEGER NOT NULL,
  data        BLOB NOT NULL,
  PRIMARY KEY (summary_id, page, idx)
);
