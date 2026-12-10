-- Requests for access to the owners' panel. A person proves their email with the Cloudflare Access
-- one-time PIN, then asks for access; an administrator approves (the email moves to `admins`) or
-- rejects it. Nobody gets in without an administrator's approval.
CREATE TABLE access_requests (
  email         TEXT PRIMARY KEY CHECK (length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  requested_at  TEXT NOT NULL,
  note          TEXT CHECK (note IS NULL OR length(note) <= 300),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rejected')),
  decided_at    TEXT,
  decided_by    TEXT
);
