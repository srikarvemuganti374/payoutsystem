const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'payout.db');

function initDb() {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      email         TEXT UNIQUE NOT NULL,
      wallet_balance INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS brands (
      id    TEXT PRIMARY KEY,
      name  TEXT UNIQUE NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id                      TEXT PRIMARY KEY,
      user_id                 TEXT NOT NULL REFERENCES users(id),
      brand_id                TEXT NOT NULL REFERENCES brands(id),
      earning                 INTEGER NOT NULL,
      status                  TEXT NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending','approved','rejected')),
      advance_status          TEXT NOT NULL DEFAULT 'none'
                                CHECK (advance_status IN ('none','paid')),
      advance_amount          INTEGER NOT NULL DEFAULT 0,
      reconciliation_status   TEXT NOT NULL DEFAULT 'pending'
                                CHECK (reconciliation_status IN ('pending','done')),
      final_payout            INTEGER,
      created_at              TEXT NOT NULL DEFAULT (datetime('now')),
      reconciled_at           TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sales_user ON sales(user_id);
    CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status);
    CREATE INDEX IF NOT EXISTS idx_sales_advance_status ON sales(advance_status);

    CREATE TABLE IF NOT EXISTS advance_payouts (
      id          TEXT PRIMARY KEY,
      sale_id     TEXT NOT NULL UNIQUE REFERENCES sales(id),
      user_id     TEXT NOT NULL REFERENCES users(id),
      amount      INTEGER NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id),
      amount      INTEGER NOT NULL,
      status      TEXT NOT NULL DEFAULT 'initiated'
                    CHECK (status IN ('initiated','success','failed','cancelled','rejected')),
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created ON withdrawals(user_id, created_at);

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL REFERENCES users(id),
      type            TEXT NOT NULL CHECK (type IN (
                        'ADVANCE_CREDIT',
                        'FINAL_ADJUSTMENT',
                        'WITHDRAWAL_DEBIT',
                        'WITHDRAWAL_REVERSAL_CREDIT'
                      )),
      amount          INTEGER NOT NULL,
      reference_type  TEXT NOT NULL,
      reference_id    TEXT NOT NULL,
      balance_after   INTEGER NOT NULL,
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_user_created ON ledger_entries(user_id, created_at);
  `);

  return db;
}

module.exports = { initDb, DB_PATH };
