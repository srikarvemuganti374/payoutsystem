const { v4: uuid } = require('uuid');
const { toRupees } = require('../utils/money');

class SaleService {
  constructor(db) {
    this.db = db;
  }

  createSale({ userId, brandId, earningPaise }) {
    const user = this.db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!user) throw new HttpError(404, `User not found: ${userId}`);
    const brand = this.db.prepare('SELECT id FROM brands WHERE id = ?').get(brandId);
    if (!brand) throw new HttpError(404, `Brand not found: ${brandId}`);
    if (!Number.isInteger(earningPaise) || earningPaise <= 0) {
      throw new HttpError(400, 'earning must be a positive amount');
    }

    const id = uuid();
    this.db
      .prepare(
        `INSERT INTO sales (id, user_id, brand_id, earning, status, advance_status, reconciliation_status)
         VALUES (?, ?, ?, ?, 'pending', 'none', 'pending')`
      )
      .run(id, userId, brandId, earningPaise);

    return this.getSale(id);
  }

  getSale(id) {
    const row = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
    return row ? serializeSale(row) : null;
  }

  listSalesForUser(userId) {
    return this.db
      .prepare('SELECT * FROM sales WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId)
      .map(serializeSale);
  }
}

function serializeSale(row) {
  return {
    id: row.id,
    userId: row.user_id,
    brandId: row.brand_id,
    earning: toRupees(row.earning),
    status: row.status,
    advanceStatus: row.advance_status,
    advanceAmount: toRupees(row.advance_amount),
    reconciliationStatus: row.reconciliation_status,
    finalPayout: row.final_payout === null ? null : toRupees(row.final_payout),
    createdAt: row.created_at,
    reconciledAt: row.reconciled_at,
  };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { SaleService, serializeSale, HttpError };
