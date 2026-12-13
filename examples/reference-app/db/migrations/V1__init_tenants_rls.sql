-- V1__init_tenants_rls.sql
-- Multi-tenant schema with strict non-superuser role (app_user) and fail-closed RLS.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN PASSWORD 'app_user_test_password'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    ALTER ROLE app_user WITH LOGIN PASSWORD 'app_user_test_password'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  document_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_tenant_created
  ON projects (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  payload_bytes INTEGER NOT NULL CHECK (payload_bytes >= 0),
  sanitized_document JSONB NOT NULL,
  imported_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_imports_tenant_project
  ON project_imports (tenant_id, project_id, created_at DESC);

-- Enable AND force Row-Level Security on every multi-tenant table
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;

ALTER TABLE project_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_imports FORCE ROW LEVEL SECURITY;

-- Fail-closed tenant isolation policies:
-- NULLIF(current_setting('app.current_tenant_id', true), '') returns NULL when unset or empty.
-- In SQL, comparing any value to NULL yields UNKNOWN, so SELECT returns 0 rows and INSERT/UPDATE fails with 42501.

DROP POLICY IF EXISTS tenants_tenant_isolation ON tenants;
CREATE POLICY tenants_tenant_isolation
  ON tenants
  FOR ALL
  TO app_user
  USING (id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
  WITH CHECK (id::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

DROP POLICY IF EXISTS projects_tenant_isolation ON projects;
CREATE POLICY projects_tenant_isolation
  ON projects
  FOR ALL
  TO app_user
  USING (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
  WITH CHECK (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

DROP POLICY IF EXISTS project_imports_tenant_isolation ON project_imports;
CREATE POLICY project_imports_tenant_isolation
  ON project_imports
  FOR ALL
  TO app_user
  USING (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
  WITH CHECK (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''));

-- Least-privilege grants for app_user
REVOKE ALL ON TABLE tenants, projects, project_imports FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tenants, projects, project_imports TO app_user;
