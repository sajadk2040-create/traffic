-- Migration 0002 (Expand-Only, Zero-Data-Loss): Tamper-evident Audit Log Hash Chain columns
-- Uses ADD COLUMN IF NOT EXISTS so existing rows & older running API instances keep working seamlessly!
ALTER TABLE system_audit_log
  ADD COLUMN IF NOT EXISTS prev_hash TEXT,
  ADD COLUMN IF NOT EXISTS entry_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_entry_hash ON system_audit_log (entry_hash);
