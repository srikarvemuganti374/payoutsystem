const { initDb } = require('../src/db');
const { UserService } = require('../src/services/userService');
const { BrandService } = require('../src/services/brandService');
const { SaleService } = require('../src/services/saleService');
const { toPaise } = require('../src/utils/money');

const db = initDb();
const userService = new UserService(db);
const brandService = new BrandService(db);
const saleService = new SaleService(db);

const brand1 = brandService.createBrand({ name: 'brand_1' });
brandService.createBrand({ name: 'brand_2' });
brandService.createBrand({ name: 'brand_3' });

let john = db.prepare('SELECT * FROM users WHERE email = ?').get('john_doe@example.com');
if (!john) {
  john = userService.createUser({ name: 'John Doe', email: 'john_doe@example.com' });
} else {
  john = userService.getUser(john.id);
}

for (let i = 0; i < 3; i++) {
  saleService.createSale({ userId: john.id, brandId: brand1.id, earningPaise: toPaise(40) });
}

console.log('Seeded user:', john);
console.log('Seeded 3 pending sales of ₹40 each for brand_1.');
console.log('Next steps:');
console.log(`  POST /api/jobs/advance-payout`);
console.log(`  POST /api/admin/sales/<saleId>/reconcile { "status": "rejected" | "approved" }`);
