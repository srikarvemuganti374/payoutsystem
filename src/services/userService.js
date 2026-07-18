const { v4: uuid } = require('uuid');
const { Ledger } = require('../models/Ledger');
const { toRupees } = require('../utils/money');
const { HttpError } = require('./saleService');

class UserService {
  constructor(db) {
    this.db = db;
    this.ledger = new Ledger(db);
  }

  createUser({ name, email }) {
    if (!name || !email) throw new HttpError(400, 'name and email are required');
    const existing = this.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) throw new HttpError(409, `A user with email ${email} already exists`);

    const id = uuid();
    this.db.prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)').run(id, name, email);
    return this.getUser(id);
  }

  getUser(id) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      walletBalance: toRupees(row.wallet_balance),
      createdAt: row.created_at,
    };
  }

  getWallet(id) {
    const user = this.getUser(id);
    if (!user) throw new HttpError(404, `User not found: ${id}`);
    return { userId: id, walletBalance: user.walletBalance };
  }

  getLedger(id, limit) {
    const user = this.getUser(id);
    if (!user) throw new HttpError(404, `User not found: ${id}`);
    return this.ledger.history(id, limit).map((e) => ({
      id: e.id,
      type: e.type,
      amount: toRupees(e.amount),
      referenceType: e.reference_type,
      referenceId: e.reference_id,
      balanceAfter: toRupees(e.balance_after),
      createdAt: e.created_at,
    }));
  }
}

module.exports = { UserService };
