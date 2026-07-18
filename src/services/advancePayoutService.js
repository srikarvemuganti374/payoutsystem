const { v4: uuid } = require('uuid');
const { Ledger } = require('../models/Ledger');
const { toRupees } = require('../utils/money');

const ADVANCE_RATE = 0.10;

class AdvancePayoutService {
  constructor(db) {
    this.db = db;
    this.ledger = new Ledger(db);
  }

  run(userId) {
    const candidates = userId
      ? this.db
          .prepare(
            `SELECT id FROM sales WHERE status = 'pending' AND advance_status = 'none' AND user_id = ?`
          )
          .all(userId)
      : this.db
          .prepare(`SELECT id FROM sales WHERE status = 'pending' AND advance_status = 'none'`)
          .all();

    const results = [];
    for (const { id: saleId } of candidates) {
      const result = this._payAdvanceForSale(saleId);
      if (result) results.push(result);
    }
    return results;
  }

  _payAdvanceForSale(saleId) {
    const txn = this.db.transaction((saleId) => {
      const sale = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
      if (!sale) return null;
      if (sale.status !== 'pending' || sale.advance_status !== 'none') return null;

      const advanceAmount = Math.round(sale.earning * ADVANCE_RATE);

      const update = this.db
        .prepare(
          `UPDATE sales SET advance_status = 'paid', advance_amount = ?
           WHERE id = ? AND advance_status = 'none'`
        )
        .run(advanceAmount, saleId);
      if (update.changes === 0) return null;

      const advanceId = uuid();
      this.db
        .prepare(
          `INSERT INTO advance_payouts (id, sale_id, user_id, amount) VALUES (?, ?, ?, ?)`
        )
        .run(advanceId, saleId, sale.user_id, advanceAmount);

      const balanceAfter = this.ledger.record(
        sale.user_id,
        advanceAmount,
        'ADVANCE_CREDIT',
        'sale',
        saleId
      );

      return {
        saleId,
        userId: sale.user_id,
        advanceAmount: toRupees(advanceAmount),
        walletBalance: toRupees(balanceAfter),
      };
    });

    return txn(saleId);
  }
}

module.exports = { AdvancePayoutService, ADVANCE_RATE };
