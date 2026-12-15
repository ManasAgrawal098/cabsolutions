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
