// Marketplace database connection (spec 0005, "Behaviour when the database is down").
//
// The marketplace lives in PostgreSQL; the Sera Interview does not, and must keep working whatever
// happens to the database. So this module never stops the backend:
//   - It imports nothing database related at load time. `pg`, the Prisma adapter and the generated
//     client are loaded with `await import()` on first use, so a missing `server/db/generated/` folder
//     or a broken install only makes marketplace routes answer 503.
//   - The Prisma client is created on the first marketplace request, not at startup.
//   - Health never waits on the database: a background `SELECT 1` every 5 s (1 s timeout) updates a
//     cached value that starts at `down`, and health() returns it at once. With
//     MARKETPLACE_DATABASE_URL unset there is no background check and health() is `off`.
//   - Logs carry the error code and model name only, never query text or bind parameters (AC-13).

const UNAVAILABLE_CODES = new Set([
  // Node and pg socket errors (ENOENT: the unix socket file is gone because Postgres is stopped)
  'ECONNREFUSED',
  'ENOENT',
  'ECONNRESET',
  'ETIMEDOUT',
  // Postgres SQLSTATE: admin shutdown, cannot connect now (the 08xxx class is matched below)
  '57P01',
  '57P03',
  // Prisma: cannot reach the database server, server closed the connection
  'P1001',
  'P1017',
])

// The Prisma pg adapter turns ECONNREFUSED, ECONNRESET and ETIMEDOUT into these kinds and drops the
// original code (`@prisma/adapter-pg`, convertDriverError), so they are the same failures by another name.
const UNAVAILABLE_KINDS = new Set(['DatabaseNotReachable', 'ConnectionClosed', 'SocketTimeout'])

// pg.Pool gives up waiting for a connection with a plain Error and no code.
const POOL_TIMEOUT = /timeout exceeded when trying to connect|connection terminated due to connection timeout/i

export class MarketplaceUnavailableError extends Error {
  constructor(reason, options) {
    super('marketplace_unavailable', options)
    this.name = 'MarketplaceUnavailableError'
    this.code = 'MARKETPLACE_UNAVAILABLE'
    this.reason = reason
  }
}

/** True when an error means "the database cannot be reached", checked on the error and its cause chain. */
export function isDatabaseUnavailable(err) {
  const seen = new Set()
  let current = err
  while (current && typeof current === 'object' && !seen.has(current) && seen.size < 10) {
    seen.add(current)
    if (current instanceof MarketplaceUnavailableError) return true
    for (const code of [current.code, current.originalCode]) {
      if (typeof code !== 'string') continue
      if (UNAVAILABLE_CODES.has(code) || /^08[0-9A-Z]{3}$/.test(code)) return true
    }
    if (typeof current.kind === 'string' && UNAVAILABLE_KINDS.has(current.kind)) return true
    if (typeof current.message === 'string' && POOL_TIMEOUT.test(current.message)) return true
    current = current.cause
  }
  return false
}

/**
 * What may be logged about a database error: its code and the model it touched. Never the message,
 * which can quote a value (a unique violation names the key, a type error quotes the input).
 */
export function describeDbError(err) {
  const cause = err?.cause && typeof err.cause === 'object' ? err.cause : undefined
  const code = err?.code ?? cause?.originalCode ?? cause?.code ?? cause?.kind ?? err?.name ?? 'unknown'
  const model = err?.meta?.modelName ?? null
  return model ? { code: String(code), model: String(model) } : { code: String(code) }
}

export function logDbError(context, err, log = console.error) {
  const { code, model } = describeDbError(err)
  log(`[marketplace] ${context}: code=${code}${model ? ` model=${model}` : ''}`)
}

/**
 * One marketplace database per process. Options exist for tests; production calls it with none.
 * Returns { getClient, health, start, stop }.
 */
export function createMarketplaceDb({
  url = process.env.MARKETPLACE_DATABASE_URL,
  poolMax = 10,
  // Test only: the spawned server tests shorten the 5 s health interval.
  healthIntervalMs = Number(process.env.MARKETPLACE_HEALTH_INTERVAL_MS) || 5000,
  healthTimeoutMs = 1000,
  loadGeneratedClient = () => import('./generated/client.ts'),
  log = console.error,
} = {}) {
  const configured = Boolean(url && url.trim())
  let state = configured ? 'down' : 'off'
  let poolPromise = null
  let clientPromise = null
  let timer = null
  let checking = false

  function getPool() {
    if (!poolPromise) {
      poolPromise = import('pg').then(({ default: pg }) => {
        const pool = new pg.Pool({
          connectionString: url,
          max: poolMax,
          connectionTimeoutMillis: 2000,
          idleTimeoutMillis: 30_000,
        })
        // An idle connection dropped by a Postgres restart is reported here. Without a listener Node
        // would treat it as an unhandled error and stop the whole backend.
        pool.on('error', (err) => logDbError('idle connection lost', err, log))
        return pool
      })
      poolPromise.catch(() => {
        poolPromise = null
      })
    }
    return poolPromise
  }

  /** The Prisma client, created on first use. Throws MarketplaceUnavailableError when it cannot be. */
  async function getClient() {
    if (!configured) throw new MarketplaceUnavailableError('not_configured')
    if (!clientPromise) {
      clientPromise = (async () => {
        const pool = await getPool()
        const [{ PrismaClient }, { PrismaPg }] = await Promise.all([loadGeneratedClient(), import('@prisma/adapter-pg')])
        // warn and error only: query logging would write bind parameters (AC-13).
        return new PrismaClient({ adapter: new PrismaPg(pool), log: ['warn', 'error'] })
      })()
      clientPromise.catch(() => {
        clientPromise = null // try again on the next request (a later deploy may fix the install)
      })
    }
    try {
      return await clientPromise
    } catch (err) {
      logDbError('client could not load', err, log)
      throw new MarketplaceUnavailableError('client_load_failed', { cause: err })
    }
  }

  async function checkOnce() {
    if (checking) return
    checking = true
    let timeout
    try {
      const pool = await getPool()
      const ping = pool.query('SELECT 1')
      ping.catch(() => {}) // a late failure after the timeout already decided must not go unhandled
      await Promise.race([
        ping,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('health check timed out')), healthTimeoutMs)
        }),
      ])
      if (state !== 'up') log('[marketplace] database is up')
      state = 'up'
    } catch (err) {
      if (state !== 'down') logDbError('database is down', err, log)
      state = 'down'
    } finally {
      clearTimeout(timeout)
      checking = false
    }
  }

  /** Starts the background health check. A no op when MARKETPLACE_DATABASE_URL is unset. */
  function start() {
    if (!configured || timer) return
    void checkOnce()
    timer = setInterval(() => void checkOnce(), healthIntervalMs)
    timer.unref() // never keeps the process alive on its own
  }

  async function stop() {
    if (timer) clearInterval(timer)
    timer = null
    const client = await clientPromise?.catch(() => null)
    await client?.$disconnect().catch(() => {})
    const pool = await poolPromise?.catch(() => null)
    await pool?.end().catch(() => {})
    clientPromise = null
    poolPromise = null
  }

  return {
    getClient,
    /** 'up' | 'down' | 'off', synchronous, from the cached background check. */
    health: () => state,
    start,
    stop,
    checkOnce,
  }
}
