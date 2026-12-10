-- Administrators added from the owners' panel. The founding administrators stay in the ADMIN_EMAILS
-- secret and cannot be removed from the panel; everyone here can be added and removed by any admin.
CREATE TABLE admins (
  email     TEXT PRIMARY KEY CHECK (length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  added_at  TEXT NOT NULL,
  added_by  TEXT NOT NULL
);

-- The audit log gains the action 'admin' (an administrator added or removed). SQLite cannot change a
-- CHECK constraint in place, so the table is rebuilt with its rows kept.
CREATE TABLE audit_log_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL CHECK (action IN ('view', 'review', 'delete', 'export', 'admin')),
  target_id  INTEGER,
  detail     TEXT
);
INSERT INTO audit_log_new (id, at, actor, action, target_id, detail)
  SELECT id, at, actor, action, target_id, detail FROM audit_log;
DROP TABLE audit_log;
ALTER TABLE audit_log_new RENAME TO audit_log;
CREATE INDEX audit_log_at ON audit_log (at);
