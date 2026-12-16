-- Multi-city Municipal Traffic Platform — PostgreSQL + PostGIS + Row-Level Security (RLS)
-- Matches frontend types in src/sim/{orgRbac,crashRegistry,anprWatch,permitPayments,tisAnalyzer}.ts

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Tenants (CityPacks: shiraz, isfahan, mashhad, ...)
CREATE TABLE tenants (
  id TEXT PRIMARY KEY, -- e.g. 'tenant_shiraz'
  city_name TEXT NOT NULL,
  province TEXT NOT NULL,
  city_pack_version TEXT NOT NULL DEFAULT '2026.1',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'draft', 'archived')),
  center_geom geometry(Point, 4326),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2) Municipal Org Users (8+1 Roles matching OrgRoleId)
CREATE TABLE org_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role_id TEXT NOT NULL CHECK (role_id IN (
    'deputy', 'rail_org', 'passenger_org', 'freight_org',
    'safety_dir', 'studies_dir', 'police', 'control_center', 'field_inspector'
  )),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3) Versioned City Networks (Baseline vs. Draft)
CREATE TABLE city_networks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  revision INT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('baseline', 'draft')),
  snapshot_json JSONB NOT NULL,
  edited_by UUID REFERENCES org_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, revision)
);

-- 4) Unified Multi-Source Crash Registry (Official Croquis + Non-Croquis Crowd/Expert)
CREATE TABLE crash_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  edge_id TEXT NOT NULL,
  geom geometry(Point, 4326) NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('police_official', 'expert_field', 'crowd_nav', 'insurance_anon')),
  source_weight NUMERIC(3,2) NOT NULL DEFAULT 1.00,
  severity TEXT NOT NULL CHECK (severity IN ('fatal', 'injury', 'pdo')),
  has_croquis BOOLEAN NOT NULL DEFAULT false,
  case_code TEXT,
  causes TEXT[] NOT NULL DEFAULT '{}',
  estimated_damage_million_toman NUMERIC(12,2) DEFAULT 0,
  linked_report_ids TEXT[] NOT NULL DEFAULT '{}',
  safety_ticket_status TEXT NOT NULL DEFAULT 'none' CHECK (safety_ticket_status IN ('none', 'referred', 'reviewed', 'fixed')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reported_by_role TEXT NOT NULL
);
CREATE INDEX idx_crash_records_geom ON crash_records USING GIST (geom);

-- 5) Isolated ANPR / Stolen Vehicle Watch (Strictly Restricted by RLS to control_center & police!)
CREATE TABLE anpr_watch_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  case_ref_code TEXT NOT NULL,
  plate_masked TEXT NOT NULL,
  plate_hash TEXT NOT NULL,
  vehicle_label TEXT NOT NULL,
  color TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dispatched_police', 'closed', 'false_alarm')),
  ttl_hours INT NOT NULL DEFAULT 72,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE anpr_hits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  case_id UUID NOT NULL REFERENCES anpr_watch_cases(id) ON DELETE CASCADE,
  camera_id TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  geom geometry(Point, 4326),
  ocr_confidence NUMERIC(4,2) NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending_human' CHECK (review_status IN ('pending_human', 'confirmed_match', 'ocr_false_positive')),
  hit_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutable Audit Log (Append-Only!)
CREATE TABLE anpr_audit_log (
  id BIGSERIAL PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  actor_user_id UUID REFERENCES org_users(id),
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  case_id UUID,
  note TEXT NOT NULL,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION deny_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'anpr_audit_log is append-only and cannot be modified or deleted';
END $$;
CREATE TRIGGER trg_anpr_audit_immutable BEFORE UPDATE OR DELETE ON anpr_audit_log
  FOR EACH ROW EXECUTE FUNCTION deny_audit_mutation();

-- 6) Freight Permits & Payment/Reconciliation Ledger
CREATE TABLE fleet_permits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  plate TEXT NOT NULL,
  fleet_category TEXT NOT NULL,
  weight_tons NUMERIC(6,2),
  axle_load_tons NUMERIC(6,2),
  permit_expiry TIMESTAMPTZ NOT NULL,
  inspection_expiry TIMESTAMPTZ NOT NULL,
  insurance_expiry TIMESTAMPTZ NOT NULL,
  suspended BOOLEAN NOT NULL DEFAULT false,
  renewal_pending BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE permit_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  permit_id UUID NOT NULL REFERENCES fleet_permits(id),
  kind TEXT NOT NULL CHECK (kind IN ('new', 'renewal', 'fine_settlement', 'refund')),
  amount_toman BIGINT NOT NULL,
  months_added INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'reconciled', 'failed', 'refunded')),
  tracking_code TEXT UNIQUE NOT NULL,
  gateway_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  reconciled_at TIMESTAMPTZ
);

-- 7) Road Change Cards (A/B Diff) & TIS Studies
CREATE TABLE road_change_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  edge_ids TEXT[] NOT NULL,
  proposer_role TEXT NOT NULL,
  reviewer_role TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected')),
  estimated_cost_million_toman NUMERIC(14,2) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Row-Level Security (RLS) Enforcement
ALTER TABLE city_networks ENABLE ROW LEVEL SECURITY;
ALTER TABLE crash_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE anpr_watch_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE anpr_hits ENABLE ROW LEVEL SECURITY;
ALTER TABLE anpr_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE permit_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE road_change_cards ENABLE ROW LEVEL SECURITY;

-- Standard Tenant Isolation Policy (JWT claims passed via SET LOCAL app.tenant_id / app.role_id)
CREATE POLICY p_tenant_city_networks ON city_networks
  USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_tenant_crash_records ON crash_records
  USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_tenant_fleet_permits ON fleet_permits
  USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_tenant_permit_payments ON permit_payments
  USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_tenant_change_cards ON road_change_cards
  USING (tenant_id = current_setting('app.tenant_id', true));

-- Strict Isolated Policy for ANPR Watch: ONLY control_center & police inside matching tenant!
CREATE POLICY p_anpr_cases_strict ON anpr_watch_cases
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    AND current_setting('app.role_id', true) IN ('control_center', 'police')
  );
CREATE POLICY p_anpr_hits_strict ON anpr_hits
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    AND current_setting('app.role_id', true) IN ('control_center', 'police')
  );
CREATE POLICY p_anpr_audit_strict ON anpr_audit_log
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    AND current_setting('app.role_id', true) IN ('control_center', 'police')
  );

-- ============================================================================
-- Phase AS: Multi-Tenant Licensing, Seat Quotas, Anti-Sharing Sessions,
--           Self-Service Password Recovery & Actionable System Audit Logs
-- ============================================================================

CREATE TABLE tenant_plans (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  plan_id TEXT NOT NULL CHECK (plan_id IN ('starter_city', 'municipal_pro', 'metropolitan_enterprise', 'consultant_project')),
  extra_features TEXT[] NOT NULL DEFAULT '{}',
  disabled_by_super_admin TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE org_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  org_label TEXT NOT NULL,
  seat_limit INT NOT NULL CHECK (seat_limit >= 1),
  enabled_features TEXT[] NOT NULL DEFAULT '{}',
  session_policy TEXT NOT NULL DEFAULT 'reject_new' CHECK (session_policy IN ('reject_new', 'kick_oldest')),
  max_concurrent_sessions INT NOT NULL DEFAULT 1 CHECK (max_concurrent_sessions >= 1),
  monthly_device_swap_limit INT NOT NULL DEFAULT 4 CHECK (monthly_device_swap_limit >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  org_id TEXT NOT NULL REFERENCES org_policies(id),
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  role_id TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  failed_login_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  feature_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  known_devices TEXT[] NOT NULL DEFAULT '{}',
  device_swap_count_month INT NOT NULL DEFAULT 0,
  sharing_risk_score INT NOT NULL DEFAULT 0 CHECK (sharing_risk_score BETWEEN 0 AND 100),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id UUID NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms_otp', 'email_link', 'admin_temp')),
  requested_ip INET,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pwd_reset_user ON password_reset_tokens (user_id, expires_at DESC);

CREATE TABLE active_sessions (
  session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id UUID NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
  device_fingerprint TEXT NOT NULL,
  device_label TEXT NOT NULL,
  ip_addr INET,
  user_agent TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked BOOLEAN NOT NULL DEFAULT false,
  revoked_reason TEXT CHECK (revoked_reason IN ('logout', 'kicked_by_new_login', 'admin_revoke', 'idle_timeout', 'password_reset'))
);
CREATE INDEX idx_sessions_user_active ON active_sessions (user_id, revoked, last_seen_at DESC);

CREATE TABLE system_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  correlation_id TEXT,
  actor_user_id UUID,
  actor_role TEXT NOT NULL,
  target_user_id UUID,
  target_entity TEXT,
  category TEXT NOT NULL CHECK (category IN ('auth', 'licensing', 'security', 'map_edit', 'finance', 'crash', 'anpr', 'admin')),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'security', 'critical')),
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  ip_addr INET,
  device_label TEXT,
  before_json JSONB,
  after_json JSONB,
  actionable_kind TEXT CHECK (actionable_kind IN ('kick_session', 'lock_user', 'unlock_user', 'reset_risk', 'approve_device_swap', 'revert_entity')),
  actionable_ref TEXT,
  remediation_status TEXT NOT NULL DEFAULT 'open' CHECK (remediation_status IN ('open', 'resolved', 'dismissed')),
  remediated_by TEXT,
  remediated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_tenant_time ON system_audit_log (tenant_id, created_at DESC);
CREATE INDEX idx_audit_severity ON system_audit_log (tenant_id, severity, remediation_status);

ALTER TABLE tenant_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE active_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY p_tenant_plans ON tenant_plans USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_org_policies ON org_policies USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_user_accounts ON user_accounts USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_pwd_reset ON password_reset_tokens USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_active_sessions ON active_sessions USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_system_audit ON system_audit_log USING (tenant_id = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------------
-- Phase BC: Urban Friction Cases & 137 / 110 / EMS Dispatch Tickets
-- ---------------------------------------------------------------------------
CREATE TABLE urban_friction_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('street_vendor_encroachment', 'shop_repair_sidewalk', 'clinic_parking_spillover', 'alley_gate_closure')),
  edge_id TEXT NOT NULL,
  title TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
  peak_start_hour SMALLINT NOT NULL CHECK (peak_start_hour BETWEEN 0 AND 23),
  peak_end_hour SMALLINT NOT NULL CHECK (peak_end_hour BETWEEN 0 AND 23),
  encroached_width_m REAL NOT NULL DEFAULT 2.5,
  sidewalk_clear_m REAL NOT NULL DEFAULT 1.0,
  parking_supply INT,
  parking_demand INT,
  gate_legality TEXT CHECK (gate_legality IN ('authorized_pass', 'unauthorized_illegal', 'emergency_risk')),
  has_emergency_pass BOOLEAN DEFAULT false,
  note TEXT,
  created_by_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_friction_tenant_edge ON urban_friction_cases (tenant_id, edge_id);

CREATE TABLE friction_dispatch_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('street_vendor', 'repair_sidewalk', 'clinic_double_park', 'alley_gate')),
  target_agency TEXT NOT NULL CHECK (target_agency IN ('137', '110', '115_125')),
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  report_count INT NOT NULL,
  unique_reporters INT NOT NULL,
  confidence_pct SMALLINT NOT NULL CHECK (confidence_pct BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'dispatched', 'resolved', 'dismissed')),
  idempotency_key TEXT UNIQUE,
  created_by_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_friction_tickets_tenant_status ON friction_dispatch_tickets (tenant_id, status, created_at DESC);

ALTER TABLE urban_friction_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE friction_dispatch_tickets ENABLE ROW LEVEL SECURITY;

CREATE POLICY p_urban_friction_cases ON urban_friction_cases USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_friction_dispatch_tickets ON friction_dispatch_tickets USING (tenant_id = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------------
-- Phase BF: Smart Parking Lots & Atomic Online Reservations (Quota + Anti-Hoarding)
-- ---------------------------------------------------------------------------
CREATE TABLE smart_parking_lots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('multistory', 'underground', 'surface_lot', 'park_and_ride', 'on_street_metered')),
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  edge_id TEXT,
  total_spaces INT NOT NULL CHECK (total_spaces > 0),
  base_hourly_rate_toman INT NOT NULL CHECK (base_hourly_rate_toman >= 0),
  dynamic_pricing_enabled BOOLEAN NOT NULL DEFAULT true,
  reservation_enabled BOOLEAN NOT NULL DEFAULT true,
  max_reservation_share_pct SMALLINT NOT NULL DEFAULT 35 CHECK (max_reservation_share_pct BETWEEN 0 AND 100),
  ev_chargers SMALLINT NOT NULL DEFAULT 0,
  disabled_spots SMALLINT NOT NULL DEFAULT 0,
  linked_clinic_title TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_parking_lots_tenant ON smart_parking_lots (tenant_id);

CREATE TABLE parking_reservations (
  code TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  lot_id TEXT NOT NULL REFERENCES smart_parking_lots(id) ON DELETE CASCADE,
  plate TEXT NOT NULL,
  duration_min INT NOT NULL CHECK (duration_min BETWEEN 30 AND 1440),
  quoted_price_toman INT NOT NULL CHECK (quoted_price_toman >= 0),
  status TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'checked_in', 'cancelled', 'expired')),
  hold_expires_at TIMESTAMPTZ NOT NULL,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_parking_res_tenant_lot_status ON parking_reservations (tenant_id, lot_id, status);
CREATE UNIQUE INDEX idx_parking_one_active_hold_per_plate
  ON parking_reservations (tenant_id, plate)
  WHERE status = 'held';

ALTER TABLE smart_parking_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE parking_reservations ENABLE ROW LEVEL SECURITY;

CREATE POLICY p_smart_parking_lots ON smart_parking_lots USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_parking_reservations ON parking_reservations USING (tenant_id = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------------
-- Phase BJ: Mobility Credit Wallet & Ledger (Zero Bank-Refund Overhead)
-- ---------------------------------------------------------------------------
CREATE TABLE wallet_accounts (
  account_key TEXT PRIMARY KEY, -- tenant_id:user_id or tenant_id:plate_owner
  tenant_id TEXT NOT NULL,
  owner_ref TEXT NOT NULL,
  balance_toman BIGINT NOT NULL DEFAULT 0 CHECK (balance_toman >= 0),
  operator_retained_toman BIGINT NOT NULL DEFAULT 0 CHECK (operator_retained_toman >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_wallet_tenant ON wallet_accounts (tenant_id);

CREATE TABLE wallet_ledger (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  account_key TEXT NOT NULL REFERENCES wallet_accounts(account_key) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('topup', 'deposit_hold', 'wallet_refund', 'operator_fee', 'reschedule', 'transfer')),
  amount_toman BIGINT NOT NULL,
  ref_code TEXT,
  idempotency_key TEXT UNIQUE,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_wallet_ledger_acct_time ON wallet_ledger (account_key, created_at DESC);

ALTER TABLE wallet_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY p_wallet_accounts ON wallet_accounts USING (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY p_wallet_ledger ON wallet_ledger USING (tenant_id = current_setting('app.tenant_id', true));




