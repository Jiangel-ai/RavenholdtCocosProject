-- P1-B1 MySQL 8 additive DDL PROPOSAL. Deploy only after P1-A tables exist.
-- No production migration has been executed. Test migration and rollback on staging.
CREATE TABLE account_phone (
  account_id BIGINT UNSIGNED NOT NULL,
  phone_lookup_hash CHAR(64) NOT NULL,
  phone_ciphertext VARCHAR(512) NOT NULL,
  phone_last4 CHAR(4) NOT NULL,
  verified_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY(account_id), UNIQUE KEY uk_account_phone_lookup(phone_lookup_hash),
  CONSTRAINT fk_phone_account FOREIGN KEY(account_id) REFERENCES account(account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE sms_challenge (
  challenge_id CHAR(36) NOT NULL,
  purpose VARCHAR(32) NOT NULL,
  phone_lookup_hash CHAR(64) NOT NULL,
  target_account_id BIGINT UNSIGNED NULL,
  code_digest CHAR(64) NOT NULL,
  issued_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  consumed_at BIGINT NULL,
  delivery_status VARCHAR(16) NOT NULL,
  PRIMARY KEY(challenge_id), KEY idx_sms_challenge_recent(phone_lookup_hash,purpose,issued_at),
  CONSTRAINT fk_sms_target_account FOREIGN KEY(target_account_id) REFERENCES account(account_id),
  CONSTRAINT chk_sms_attempts CHECK(attempts <= 5),
  CONSTRAINT chk_sms_time CHECK(expires_at > issued_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE sms_send_audit (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  phone_lookup_hash CHAR(64) NOT NULL,
  ip_lookup_hash CHAR(64) NOT NULL,
  purpose VARCHAR(32) NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY(id), KEY idx_sms_audit_phone_time(phone_lookup_hash,created_at),
  KEY idx_sms_audit_ip_time(ip_lookup_hash,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE trusted_device (
  device_id CHAR(36) NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  fingerprint_hash CHAR(64) NOT NULL,
  install_id_hash CHAR(64) NOT NULL,
  signals_hash CHAR(64) NOT NULL,
  trusted_at BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  last_geo_region VARCHAR(64) NULL,
  revoked_at BIGINT NULL,
  PRIMARY KEY(device_id), UNIQUE KEY uk_trusted_device_install(account_id,install_id_hash),
  KEY idx_trusted_device_account(account_id,revoked_at),
  CONSTRAINT fk_device_account FOREIGN KEY(account_id) REFERENCES account(account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE auth_session (
  session_id CHAR(36) NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  device_id CHAR(36) NULL,
  access_token_hash CHAR(64) NOT NULL,
  refresh_token_hash CHAR(64) NULL,
  access_expires_at BIGINT NOT NULL,
  refresh_expires_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  revoked_at BIGINT NULL,
  PRIMARY KEY(session_id), UNIQUE KEY uk_auth_access(access_token_hash),
  UNIQUE KEY uk_auth_refresh(refresh_token_hash), KEY idx_auth_session_account(account_id,revoked_at),
  CONSTRAINT fk_session_account FOREIGN KEY(account_id) REFERENCES account(account_id),
  CONSTRAINT fk_session_device FOREIGN KEY(device_id) REFERENCES trusted_device(device_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE security_event (
  event_id CHAR(36) NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(48) NOT NULL,
  device_id CHAR(36) NULL,
  risk_level VARCHAR(16) NOT NULL,
  details_json JSON NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY(event_id), KEY idx_security_event_account(account_id,created_at),
  CONSTRAINT fk_security_event_account FOREIGN KEY(account_id) REFERENCES account(account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE security_sms_outbox (
  event_id CHAR(36) NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(48) NOT NULL,
  delivery_state VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY(event_id), KEY idx_alert_pending(delivery_state,updated_at),
  CONSTRAINT fk_alert_event FOREIGN KEY(event_id) REFERENCES security_event(event_id),
  CONSTRAINT fk_alert_account FOREIGN KEY(account_id) REFERENCES account(account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
