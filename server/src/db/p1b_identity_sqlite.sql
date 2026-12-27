-- P1-B1 身份/手机号/设备增量 SQLite 结构，仅用于本地验证。
-- 叠加顺序：已有 sqlite_schema.sql -> p1a_sqlite.sql -> 此脚本。
-- 生产 MySQL 8 需单独迁移/审查，勿将 SQLite 当线上配置。
PRAGMA foreign_keys=ON;
CREATE TABLE account_phone (
  account_id INTEGER PRIMARY KEY REFERENCES account(account_id),
  phone_lookup_hash TEXT NOT NULL UNIQUE,
  phone_ciphertext TEXT NOT NULL,
  phone_last4 TEXT NOT NULL,
  verified_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE sms_challenge (
  challenge_id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK(purpose IN ('bind','login','device_bind','password_reset')),
  phone_lookup_hash TEXT NOT NULL,
  target_account_id INTEGER NULL REFERENCES account(account_id),
  code_digest TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  consumed_at INTEGER NULL,
  delivery_status TEXT NOT NULL CHECK(delivery_status IN ('pending','sent','failed')),
  CHECK(expires_at > issued_at)
);
CREATE INDEX idx_sms_challenge_recent ON sms_challenge(phone_lookup_hash, purpose, issued_at DESC);
CREATE TABLE sms_send_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone_lookup_hash TEXT NOT NULL,
  ip_lookup_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sms_audit_phone_time ON sms_send_audit(phone_lookup_hash, created_at);
CREATE INDEX idx_sms_audit_ip_time ON sms_send_audit(ip_lookup_hash, created_at);
CREATE TABLE trusted_device (
  device_id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES account(account_id),
  fingerprint_hash TEXT NOT NULL,
  install_id_hash TEXT NOT NULL,
  signals_hash TEXT NOT NULL,
  trusted_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  last_geo_region TEXT NULL,
  revoked_at INTEGER NULL,
  UNIQUE(account_id, install_id_hash)
);
CREATE INDEX idx_trusted_device_account ON trusted_device(account_id, revoked_at);
CREATE TABLE auth_session (
  session_id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES account(account_id),
  device_id TEXT NULL REFERENCES trusted_device(device_id),
  access_token_hash TEXT NOT NULL UNIQUE,
  refresh_token_hash TEXT NULL UNIQUE,
  access_expires_at INTEGER NOT NULL,
  refresh_expires_at INTEGER NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER NULL
);
CREATE INDEX idx_session_account ON auth_session(account_id, revoked_at);
CREATE TABLE security_event (
  event_id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES account(account_id),
  kind TEXT NOT NULL,
  device_id TEXT NULL,
  risk_level TEXT NOT NULL,
  details_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE security_sms_outbox (
  event_id TEXT PRIMARY KEY REFERENCES security_event(event_id),
  account_id INTEGER NOT NULL REFERENCES account(account_id),
  kind TEXT NOT NULL,
  delivery_state TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
