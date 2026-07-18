const { Ledger } = require('../models/Ledger');
const { toRupees } = require('../utils/money');
const { HttpError } = require('./saleService');

class ReconciliationService {
  constructor(db) {
    this.db = db;
    this.ledger = new Ledger(db);
  }

  reconcile(saleId, newStatus) {
    if (!['approved', 'rejected'].includes(newStatus)) {
      throw new HttpError(400, "status must be 'approved' or 'rejected'");
    }

    const txn = this.db.transaction((saleId, newStatus) => {
      const sale = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
      if (!sale) throw new HttpError(404, `Sale not found: ${saleId}`);
      if (sale.reconciliation_status === 'done') {
        throw new HttpError(409, `Sale ${saleId} has already been reconciled`);
      }
      if (sale.status !== 'pending') {
        throw new HttpError(409, `Sale ${saleId} is not in a reconcilable (pending) state`);
      }

      const finalAdjustment =
        newStatus === 'approved' ? sale.earning - sale.advance_amount : -sale.advance_amount;

      const update = this.db
        .prepare(
          `UPDATE sales
           SET status = ?, reconciliation_status = 'done', final_payout = ?, reconciled_at = datetime('now')
           WHERE id = ? AND reconciliation_status = 'pending'`
        )
        .run(newStatus, finalAdjustment, saleId);
      if (update.changes === 0) {
        throw new HttpError(409, `Sale ${saleId} has already been reconciled`);
      }

      const balanceAfter = this.ledger.record(
        sale.user_id,
        finalAdjustment,
        'FINAL_ADJUSTMENT',
        'sale',
        saleId
      );

      return {
        saleId,
        userId: sale.user_id,
        status: newStatus,
        earning: toRupees(sale.earning),
        advancePaid: toRupees(sale.advance_amount),
        finalAdjustment: toRupees(finalAdjustment),
        walletBalance: toRupees(balanceAfter),
      };
    });

    return txn(saleId, newStatus);
  }
}

module.exports = { ReconciliationService };
