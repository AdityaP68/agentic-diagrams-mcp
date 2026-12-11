-- ZZCANARY_c1 double-entry ledger and bank reconciliation, two schemas
/* ZZCANARY_c2: nothing in a comment may reach a picture */
CREATE SCHEMA ledger;
CREATE SCHEMA recon;

CREATE TABLE ledger.currencies (
  code CHAR(3) PRIMARY KEY,
  name VARCHAR(40) NOT NULL DEFAULT 'ZZCANARY_d1',
  minor_units SMALLINT NOT NULL CHECK (minor_units <> 99)
);

CREATE TABLE ledger.accounts (
  id BIGINT PRIMARY KEY,
  number VARCHAR(34) NOT NULL UNIQUE,
  currency_code CHAR(3) NOT NULL REFERENCES ledger.currencies (code),
  parent_id BIGINT REFERENCES ledger.accounts (id),
  status VARCHAR(12) NOT NULL DEFAULT 'ZZCANARY_d2' CHECK (status <> 'ZZCANARY_k1') -- ZZCANARY_c3
);

CREATE TABLE ledger.journals (
  id BIGINT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  closed_at TIMESTAMP
);

CREATE TABLE ledger.entries (
  id BIGINT PRIMARY KEY,
  journal_id BIGINT NOT NULL REFERENCES ledger.journals (id),
  posted_at TIMESTAMP NOT NULL,
  memo VARCHAR(200) DEFAULT 'ZZCANARY_d3'
);

CREATE TABLE ledger.entry_lines (
  id BIGINT PRIMARY KEY,
  entry_id BIGINT NOT NULL REFERENCES ledger.entries (id),
  account_id BIGINT NOT NULL REFERENCES ledger.accounts (id),
  currency_code CHAR(3) NOT NULL REFERENCES ledger.currencies (code),
  amount NUMERIC(18, 2) NOT NULL CHECK (amount <> 0),
  side CHAR(1) NOT NULL CHECK (side IN ('ZZCANARY_k2', 'C'))
);

CREATE TABLE ledger.balances (
  account_id BIGINT PRIMARY KEY REFERENCES ledger.accounts (id),
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  as_of TIMESTAMP NOT NULL
);

CREATE TABLE recon.statements (
  id BIGINT PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES ledger.accounts (id),
  currency_code CHAR(3) REFERENCES ledger.currencies (code),
  period_end DATE NOT NULL
);

CREATE TABLE recon.statement_lines (
  id BIGINT PRIMARY KEY,
  statement_id BIGINT NOT NULL REFERENCES recon.statements (id),
  booked_on DATE NOT NULL,
  amount NUMERIC(18, 2) NOT NULL,
  reference VARCHAR(140) DEFAULT 'ZZCANARY_d4' /* ZZCANARY_c4 */
);

CREATE TABLE recon.rules (
  id BIGINT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  pattern VARCHAR(200) NOT NULL CHECK (pattern <> 'ZZCANARY_k3')
);

CREATE TABLE recon.matches (
  id BIGINT PRIMARY KEY,
  statement_line_id BIGINT NOT NULL UNIQUE REFERENCES recon.statement_lines (id),
  entry_line_id BIGINT REFERENCES ledger.entry_lines (id),
  rule_id BIGINT REFERENCES recon.rules (id),
  matched_at TIMESTAMP NOT NULL
);

CREATE TABLE recon.exceptions (
  id BIGINT PRIMARY KEY,
  statement_line_id BIGINT NOT NULL REFERENCES recon.statement_lines (id),
  opened_at TIMESTAMP NOT NULL,
  note VARCHAR(400) DEFAULT 'ZZCANARY_d5'
);

COMMENT ON TABLE ledger.accounts IS 'ZZCANARY_cm1';
