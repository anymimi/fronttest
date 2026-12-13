import { Pool, type PoolClient, type PoolConfig } from "pg";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidTenantId(tenantId: string): string {
  if (!UUID_REGEX.test(tenantId)) {
    throw new Error(`Invalid tenantId format: "${tenantId}". Expected UUID.`);
  }
  return tenantId;
}

export function createTenantPool(
  connectionString: string,
  extraConfig: Omit<PoolConfig, "connectionString"> = {},
): Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    ...extraConfig,
  });
}

/**
 * Executes `fn` inside a PostgreSQL transaction scoped to `tenantId`.
 * Uses `set_config('app.current_tenant_id', $1, true)` (equivalent to `SET LOCAL app.current_tenant_id = ...`)
 * so the tenant context is strictly transaction-local and NEVER leaks when the client returns to the pool.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  tenantId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const validTenantId = assertValidTenantId(tenantId);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    // is_local = true is identical to `SET LOCAL app.current_tenant_id = ...`
    await client.query(
      "SELECT set_config('app.current_tenant_id', $1, true)",
      [validTenantId],
    );
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Runs a callback against the pool without setting `app.current_tenant_id`.
 * Used primarily in RLS integration tests to verify fail-closed behavior and zero pool leakage.
 */
export async function withNoTenantContext<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}
