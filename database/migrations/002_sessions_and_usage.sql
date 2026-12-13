CREATE TABLE auth_sessions (
  id_hash CHAR(64) PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX auth_sessions_expiry ON auth_sessions (expires_at);
CREATE INDEX auth_sessions_user ON auth_sessions (user_id);

CREATE TABLE usage_records (
  scope TEXT NOT NULL,
  subject_hash CHAR(64) NOT NULL,
  window_start BIGINT NOT NULL,
  hits INTEGER NOT NULL CHECK (hits > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (scope, subject_hash, window_start)
);
CREATE INDEX usage_records_expiry ON usage_records (expires_at);

CREATE TABLE review_leases (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  lease_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX review_leases_expiry ON review_leases (expires_at);

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_leases ENABLE ROW LEVEL SECURITY;
