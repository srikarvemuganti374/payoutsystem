const { v4: uuid } = require('uuid');
const { HttpError } = require('./saleService');

class BrandService {
  constructor(db) {
    this.db = db;
  }

  createBrand({ name }) {
    if (!name) throw new HttpError(400, 'name is required');
    const existing = this.db.prepare('SELECT id FROM brands WHERE name = ?').get(name);
    if (existing) return this.getBrand(existing.id);
    const id = uuid();
    this.db.prepare('INSERT INTO brands (id, name) VALUES (?, ?)').run(id, name);
    return this.getBrand(id);
  }

  getBrand(id) {
    return this.db.prepare('SELECT * FROM brands WHERE id = ?').get(id) || null;
  }

  listBrands() {
    return this.db.prepare('SELECT * FROM brands ORDER BY name').all();
  }
}

module.exports = { BrandService };
