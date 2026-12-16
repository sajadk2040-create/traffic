/**
 * Dual-mode Persistence & Rate-Limit Adapter for Municipal Traffic API.
 * Dynamically binds `pg` (PostgreSQL/PostGIS with tenant RLS transactions) and `redis`
 * (session revocation cache + sliding-hour rate limits) when installed & configured via env.
 * Falls back gracefully to in-memory mode when running standalone without external services.
 */
export async function createStorageAdapter() {
  const dbUrl = process.env.DATABASE_URL ?? '';
  const redisUrl = process.env.REDIS_URL ?? '';
  let pgPool = null;
  let redisClient = null;
  const memBuckets = new Map();

  if (dbUrl) {
    try {
      const pgMod = await import('pg');
      const Pool = pgMod.Pool ?? pgMod.default?.Pool;
      if (Pool) {
        pgPool = new Pool({ connectionString: dbUrl, max: 12 });
      }
    } catch {
      pgPool = null;
    }
  }

  if (redisUrl) {
    try {
      const redisMod = await import('redis');
      if (redisMod.createClient) {
        const client = redisMod.createClient({ url: redisUrl });
        await client.connect();
        redisClient = client;
      }
    } catch {
      redisClient = null;
    }
  }

  /** Executes a callback inside a PostgreSQL transaction bound to RLS session vars */
  async function withTenantTx(tenantId, roleId, fn) {
    if (!pgPool) {
      throw new Error('PostgreSQL pool not configured (install `pg` and set DATABASE_URL)');
    }
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', String(tenantId)]);
      await client.query('SELECT set_config($1, $2, true)', ['app.role_id', String(roleId)]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Sliding-hour rate limiter backed by Redis ZSET when available, otherwise in-memory */
  async function checkHourlyRateLimit(bucketKey, limitPerHour) {
    const nowMs = Date.now();
    const windowStart = nowMs - 3_600_000;
    if (redisClient) {
      const key = `rl:hr:${bucketKey}`;
      await redisClient.zRemRangeByScore(key, 0, windowStart);
      const count = await redisClient.zCard(key);
      if (count >= limitPerHour) {
        return { allowed: false, count, limitPerHour, store: 'redis' };
      }
      await redisClient.zAdd(key, { score: nowMs, value: `${nowMs}_${Math.random().toString(36).slice(2, 6)}` });
      await redisClient.expire(key, 3700);
      return { allowed: true, count: count + 1, limitPerHour, store: 'redis' };
    }
    const arr = (memBuckets.get(bucketKey) ?? []).filter((t) => t > windowStart);
    if (arr.length >= limitPerHour) {
      memBuckets.set(bucketKey, arr);
      return { allowed: false, count: arr.length, limitPerHour, store: 'memory' };
    }
    arr.push(nowMs);
    memBuckets.set(bucketKey, arr);
    return { allowed: true, count: arr.length, limitPerHour, store: 'memory' };
  }

  async function health() {
    return {
      postgres: pgPool ? 'connected' : 'memory_fallback',
      redis: redisClient ? 'connected' : 'memory_fallback',
    };
  }

  return { pgPool, redisClient, withTenantTx, checkHourlyRateLimit, health };
}
