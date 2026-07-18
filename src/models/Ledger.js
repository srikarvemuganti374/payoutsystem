const { v4: uuid } = require('uuid');

class Ledger {
  constructor(db) {
    this.db = db;
  }

  getBalance(userId) {
    const row = this.db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(userId);
    if (!row) throw new Error(`User not found: ${userId}`);
    return row.wallet_balance;
  }

  record(userId, signedAmount, type, referenceType, referenceId) {
    const updateResult = this.db
      .prepare('UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?')
      .run(signedAmount, userId);
    if (updateResult.changes === 0) throw new Error(`User not found: ${userId}`);

    const balanceAfter = this.getBalance(userId);

    this.db
      .prepare(
        `INSERT INTO ledger_entries (id, user_id, type, amount, reference_type, reference_id, balance_after)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(uuid(), userId, type, signedAmount, referenceType, referenceId, balanceAfter);

    return balanceAfter;
  }

  history(userId, limit = 100) {
    return this.db
      .prepare(
        `SELECT * FROM ledger_entries WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(userId, limit);
  }
}

module.exports = { Ledger };
