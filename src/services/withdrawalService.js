const { v4: uuid } = require('uuid');
const { Ledger } = require('../models/Ledger');
const { toRupees } = require('../utils/money');
const { HttpError } = require('./saleService');

const COOLDOWN_MS = 24 * 60 * 60 * 1000;

const BLOCKING_STATUSES = ['initiated', 'success'];
const TERMINAL_FAILURE_STATUSES = ['failed', 'cancelled', 'rejected'];

class WithdrawalService {
  constructor(db) {
    this.db = db;
    this.ledger = new Ledger(db);
  }

  requestWithdrawal(userId, amountPaise) {
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new HttpError(400, 'amount must be a positive value');
    }

    const txn = this.db.transaction((userId, amountPaise) => {
      const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      if (!user) throw new HttpError(404, `User not found: ${userId}`);

      const lastBlocking = this.db
        .prepare(
          `SELECT * FROM withdrawals
           WHERE user_id = ? AND status IN (${BLOCKING_STATUSES.map(() => '?').join(',')})
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(userId, ...BLOCKING_STATUSES);

      if (lastBlocking) {
        const elapsed = Date.now() - new Date(lastBlocking.created_at + 'Z').getTime();
        if (elapsed < COOLDOWN_MS) {
          const retryAfterMs = COOLDOWN_MS - elapsed;
          throw new HttpError(
            429,
            `Only one withdrawal is allowed every 24 hours. Try again in ${Math.ceil(
              retryAfterMs / (60 * 1000)
            )} minute(s).`
          );
        }
      }

      if (amountPaise > user.wallet_balance) {
        throw new HttpError(
          400,
          `Insufficient withdrawable balance. Available: ${toRupees(user.wallet_balance)}`
        );
      }

      const withdrawalId = uuid();
      this.db
        .prepare(
          `INSERT INTO withdrawals (id, user_id, amount, status) VALUES (?, ?, ?, 'initiated')`
        )
        .run(withdrawalId, userId, amountPaise);

      const balanceAfter = this.ledger.record(
        userId,
        -amountPaise,
        'WITHDRAWAL_DEBIT',
        'withdrawal',
        withdrawalId
      );

      return {
        withdrawalId,
        userId,
        amount: toRupees(amountPaise),
        status: 'initiated',
        walletBalance: toRupees(balanceAfter),
      };
    });

    return txn(userId, amountPaise);
  }

  resolveWithdrawal(withdrawalId, newStatus) {
    const allowed = ['success', ...TERMINAL_FAILURE_STATUSES];
    if (!allowed.includes(newStatus)) {
      throw new HttpError(400, `status must be one of: ${allowed.join(', ')}`);
    }

    const txn = this.db.transaction((withdrawalId, newStatus) => {
      const wd = this.db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(withdrawalId);
      if (!wd) throw new HttpError(404, `Withdrawal not found: ${withdrawalId}`);
      if (wd.status !== 'initiated') {
        throw new HttpError(409, `Withdrawal ${withdrawalId} is already resolved (${wd.status})`);
      }

      const update = this.db
        .prepare(
          `UPDATE withdrawals SET status = ?, updated_at = datetime('now')
           WHERE id = ? AND status = 'initiated'`
        )
        .run(newStatus, withdrawalId);
      if (update.changes === 0) {
        throw new HttpError(409, `Withdrawal ${withdrawalId} is already resolved`);
      }

      let balanceAfter = this.ledger.getBalance(wd.user_id);
      if (TERMINAL_FAILURE_STATUSES.includes(newStatus)) {
        balanceAfter = this.ledger.record(
          wd.user_id,
          wd.amount,
          'WITHDRAWAL_REVERSAL_CREDIT',
          'withdrawal',
          withdrawalId
        );
      }

      return {
        withdrawalId,
        userId: wd.user_id,
        amount: toRupees(wd.amount),
        status: newStatus,
        walletBalance: toRupees(balanceAfter),
      };
    });

    return txn(withdrawalId, newStatus);
  }

  listForUser(userId) {
    return this.db
      .prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId)
      .map((w) => ({
        id: w.id,
        userId: w.user_id,
        amount: toRupees(w.amount),
        status: w.status,
        createdAt: w.created_at,
        updatedAt: w.updated_at,
      }));
  }
}

module.exports = { WithdrawalService, COOLDOWN_MS };
