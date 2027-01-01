import pg from 'pg';

const { Pool } = pg;
// Return DATE columns as plain 'YYYY-MM-DD' strings (no timezone shifts)
pg.types.setTypeParser(1082, (v) => v);
let pool;
let schemaReady;

export class ConfigError extends Error {}

function getPool() {
  if (pool) return pool;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    throw new ConfigError(
      'No database connected. In Vercel, open Storage → Create Database → Neon, connect it to this project, then redeploy.'
    );
  }
  const isLocal = /localhost|127\.0\.0\.1|@db:/.test(url);
  pool = new Pool({
    connectionString: url,
    max: 3,
    idleTimeoutMillis: 10_000,
    ssl: isLocal ? false : url.includes('sslmode=') ? undefined : true,
  });
  return pool;
}

async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = getPool()
      .query(
        `CREATE TABLE IF NOT EXISTS bookings (
          id            TEXT PRIMARY KEY,
          created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          name          TEXT NOT NULL,
          bits_id       TEXT,
          phone         TEXT NOT NULL,
          email         TEXT,
          route_id      TEXT NOT NULL,
          route_label   TEXT NOT NULL,
          vehicle       TEXT NOT NULL,
          travel_date   DATE NOT NULL,
          travel_time   TEXT NOT NULL,
          pickup        TEXT,
          dropoff       TEXT,
          distance_km   INTEGER,
          passengers    INTEGER NOT NULL DEFAULT 1,
          carpool       BOOLEAN NOT NULL DEFAULT false,
          carpool_with  TEXT,
          notes         TEXT,
          est_fare      INTEGER,
          fare_basis    TEXT,
          final_fare    INTEGER,
          status        TEXT NOT NULL DEFAULT 'pending',
          driver_name   TEXT,
          driver_phone  TEXT,
          vehicle_number TEXT,
          admin_note    TEXT,
          cancelled_by  TEXT
        );
        CREATE INDEX IF NOT EXISTS bookings_date_idx ON bookings (travel_date);
        CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);
        ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cleared BOOLEAN NOT NULL DEFAULT false;
        CREATE TABLE IF NOT EXISTS blocked_dates (
          travel_date DATE PRIMARY KEY,
          reason      TEXT,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        -- Carpool + forum
        CREATE TABLE IF NOT EXISTS members (
          id          TEXT PRIMARY KEY,           -- random
          key_hash    TEXT,                       -- hash of the key in this student's browser
          email       TEXT,                       -- only if they want alerts by email
          name        TEXT NOT NULL,
          phone       TEXT,
          woman       BOOLEAN NOT NULL DEFAULT false, -- told us themselves; needed for women-only cabs
          alert_email    BOOLEAN NOT NULL DEFAULT true,
          alert_whatsapp BOOLEAN NOT NULL DEFAULT true,
          banned      BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Databases made when the site still had Google sign-in
        ALTER TABLE members ADD COLUMN IF NOT EXISTS key_hash TEXT;
        ALTER TABLE members ALTER COLUMN email DROP NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS members_key_idx ON members (key_hash);
        CREATE INDEX IF NOT EXISTS members_phone_idx ON members (phone);
        CREATE TABLE IF NOT EXISTS carpools (
          id          TEXT PRIMARY KEY,
          host_id     TEXT NOT NULL REFERENCES members(id),
          dir         TEXT NOT NULL,              -- 'in' = to Pilani, 'out' = from Pilani
          vehicle     TEXT NOT NULL,
          depart_at   TIMESTAMPTZ NOT NULL,       -- when the cab is at the host's stop
          women_only  BOOLEAN NOT NULL DEFAULT false,
          note        TEXT,
          wa_link     TEXT,
          state       TEXT NOT NULL DEFAULT 'open', -- open, locked, cancelled
          booking_id  TEXT,
          extras      JSONB NOT NULL DEFAULT '{}',
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS carpools_when_idx ON carpools (depart_at);
        CREATE TABLE IF NOT EXISTS carpool_riders (
          id          BIGSERIAL PRIMARY KEY,
          carpool_id  TEXT NOT NULL REFERENCES carpools(id),
          member_id   TEXT NOT NULL REFERENCES members(id),
          hub         TEXT NOT NULL,
          spot        TEXT,
          seats       INTEGER NOT NULL DEFAULT 1,
          bags        INTEGER NOT NULL DEFAULT 1,
          limit_at    TIMESTAMPTZ,
          note        TEXT,
          state       TEXT NOT NULL DEFAULT 'asked', -- asked, in, declined, withdrawn, left, removed
          leaving     BOOLEAN NOT NULL DEFAULT false, -- left after the cab was requested: still owes the share
          paid        BOOLEAN NOT NULL DEFAULT false,
          asked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          joined_at   TIMESTAMPTZ
        );
        CREATE UNIQUE INDEX IF NOT EXISTS carpool_riders_live_idx ON carpool_riders (carpool_id, member_id) WHERE state IN ('asked','in');
        CREATE INDEX IF NOT EXISTS carpool_riders_member_idx ON carpool_riders (member_id);
        CREATE TABLE IF NOT EXISTS flights (
          id          BIGSERIAL PRIMARY KEY,
          member_id   TEXT NOT NULL REFERENCES members(id),
          dir         TEXT NOT NULL,              -- 'in' = landing, then to Pilani. 'out' = taking off
          hub         TEXT NOT NULL,              -- airport or jaipurairport
          flight_no   TEXT NOT NULL,
          at          TIMESTAMPTZ NOT NULL,
          women_only  BOOLEAN NOT NULL DEFAULT false,
          removed     BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS flights_at_idx ON flights (at) WHERE NOT removed;
        CREATE TABLE IF NOT EXISTS alerts (
          id          BIGSERIAL PRIMARY KEY,
          member_id   TEXT NOT NULL REFERENCES members(id),
          title       TEXT NOT NULL,
          body        TEXT NOT NULL,
          open        TEXT NOT NULL,              -- carpool id, or 'flights'
          email       TEXT,                       -- sent, off, or failed: why
          whatsapp    TEXT,
          seen        BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS alerts_member_idx ON alerts (member_id, id DESC);
        CREATE TABLE IF NOT EXISTS carpool_messages (
          id          BIGSERIAL PRIMARY KEY,
          carpool_id  TEXT NOT NULL REFERENCES carpools(id),
          member_id   TEXT REFERENCES members(id), -- NULL = automatic update
          body        TEXT NOT NULL,
          hidden      BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS carpool_messages_idx ON carpool_messages (carpool_id, id);
        CREATE TABLE IF NOT EXISTS posts (
          id          BIGSERIAL PRIMARY KEY,
          member_id   TEXT NOT NULL REFERENCES members(id),
          topic       TEXT NOT NULL,
          title       TEXT NOT NULL,
          body        TEXT NOT NULL,
          pinned      BOOLEAN NOT NULL DEFAULT false,
          solved      BOOLEAN NOT NULL DEFAULT false,
          hidden      BOOLEAN NOT NULL DEFAULT false,
          deleted     BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          active_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS posts_active_idx ON posts (active_at DESC);
        CREATE TABLE IF NOT EXISTS replies (
          id          BIGSERIAL PRIMARY KEY,
          post_id     BIGINT NOT NULL REFERENCES posts(id),
          member_id   TEXT NOT NULL REFERENCES members(id),
          body        TEXT NOT NULL,
          hidden      BOOLEAN NOT NULL DEFAULT false,
          deleted     BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS replies_post_idx ON replies (post_id, id);
        CREATE TABLE IF NOT EXISTS votes (
          post_id     BIGINT NOT NULL REFERENCES posts(id),
          member_id   TEXT NOT NULL REFERENCES members(id),
          PRIMARY KEY (post_id, member_id)
        );
        CREATE TABLE IF NOT EXISTS reports (
          id          BIGSERIAL PRIMARY KEY,
          kind        TEXT NOT NULL,              -- post, reply, message, carpool
          target_id   TEXT NOT NULL,
          member_id   TEXT NOT NULL REFERENCES members(id),
          reason      TEXT,
          resolved    BOOLEAN NOT NULL DEFAULT false,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (kind, target_id, member_id)
        );`
      )
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

export async function query(text, params = []) {
  await ensureSchema();
  const res = await getPool().query(text, params);
  return res.rows;
}

/**
 * Run several statements as one all-or-nothing change.
 * fn gets a query function with the same shape as query() above.
 */
export async function transaction(fn) {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(async (text, params = []) => (await client.query(text, params)).rows);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
