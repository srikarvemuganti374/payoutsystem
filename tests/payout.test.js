const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');

process.env.DB_PATH = path.join(os.tmpdir(), `payout-test-${Date.now()}-${Math.random()}.db`);

const { initDb } = require('../src/db');
const { UserService } = require('../src/services/userService');
const { BrandService } = require('../src/services/brandService');
const { SaleService } = require('../src/services/saleService');
const { AdvancePayoutService } = require('../src/services/advancePayoutService');
const { ReconciliationService } = require('../src/services/reconciliationService');
const { WithdrawalService } = require('../src/services/withdrawalService');
const { toPaise } = require('../src/utils/money');

function freshServices() {
  process.env.DB_PATH = path.join(os.tmpdir(), `payout-test-${Date.now()}-${Math.random()}.db`);
  const db = initDb();
  return {
    db,
    userService: new UserService(db),
    brandService: new BrandService(db),
    saleService: new SaleService(db),
    advancePayoutService: new AdvancePayoutService(db),
    reconciliationService: new ReconciliationService(db),
    withdrawalService: new WithdrawalService(db),
  };
}

test('Assignment example: 3 pending sales of ₹40 -> advance -> reconcile -> final payout ₹68', () => {
  const { userService, brandService, saleService, advancePayoutService, reconciliationService } =
    freshServices();

  const brand = brandService.createBrand({ name: 'brand_1' });
  const user = userService.createUser({ name: 'John Doe', email: `john${Date.now()}@ex.com` });

  const sales = [1, 2, 3].map(() =>
    saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(40) })
  );

  const advanceResults = advancePayoutService.run(user.id);
  assert.equal(advanceResults.length, 3);
  advanceResults.forEach((r) => assert.equal(r.advanceAmount, 4));

  let wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 12);

  const secondRun = advancePayoutService.run(user.id);
  assert.equal(secondRun.length, 0);
  wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 12);

  const r1 = reconciliationService.reconcile(sales[0].id, 'rejected');
  assert.equal(r1.finalAdjustment, -4);

  const r2 = reconciliationService.reconcile(sales[1].id, 'approved');
  assert.equal(r2.finalAdjustment, 36);

  const r3 = reconciliationService.reconcile(sales[2].id, 'approved');
  assert.equal(r3.finalAdjustment, 36);

  wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 80);

  const adjustmentsSum = r1.finalAdjustment + r2.finalAdjustment + r3.finalAdjustment;
  assert.equal(adjustmentsSum, 68);
});

test('Advance payout is never paid twice for the same sale, even if job races/reruns', () => {
  const { userService, brandService, saleService, advancePayoutService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_x' });
  const user = userService.createUser({ name: 'A', email: `a${Date.now()}@ex.com` });
  const sale = saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(100) });

  advancePayoutService.run(user.id);
  advancePayoutService.run(user.id);
  advancePayoutService.run(user.id);

  const wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 10);

  const updatedSale = saleService.getSale(sale.id);
  assert.equal(updatedSale.advanceStatus, 'paid');
});

test('Reconciling the same sale twice throws a conflict and does not double-adjust balance', () => {
  const { userService, brandService, saleService, reconciliationService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_y' });
  const user = userService.createUser({ name: 'B', email: `b${Date.now()}@ex.com` });
  const sale = saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(50) });

  reconciliationService.reconcile(sale.id, 'approved');
  assert.throws(() => reconciliationService.reconcile(sale.id, 'approved'), /already been reconciled/);

  const wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 50);
});

test('Reconciliation before advance payout: full earning on approve, zero clawback on reject', () => {
  const { userService, brandService, saleService, reconciliationService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_z' });
  const user = userService.createUser({ name: 'C', email: `c${Date.now()}@ex.com` });
  const saleApproved = saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(20) });
  const saleRejected = saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(30) });

  const r1 = reconciliationService.reconcile(saleApproved.id, 'approved');
  assert.equal(r1.finalAdjustment, 20);

  const r2 = reconciliationService.reconcile(saleRejected.id, 'rejected');
  assert.equal(r2.finalAdjustment, 0);

  const wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 20);
});

test('Withdrawal: 24h cooldown blocks a second withdrawal', () => {
  const { userService, brandService, saleService, advancePayoutService, withdrawalService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_w' });
  const user = userService.createUser({ name: 'D', email: `d${Date.now()}@ex.com` });
  saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(1000) });
  advancePayoutService.run(user.id);

  const first = withdrawalService.requestWithdrawal(user.id, toPaise(50));
  assert.equal(first.status, 'initiated');

  assert.throws(
    () => withdrawalService.requestWithdrawal(user.id, toPaise(10)),
    /Only one withdrawal is allowed every 24 hours/
  );
});

test('Withdrawal: insufficient balance is rejected', () => {
  const { userService, brandService, saleService, advancePayoutService, withdrawalService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_v' });
  const user = userService.createUser({ name: 'E', email: `e${Date.now()}@ex.com` });
  saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(100) });
  advancePayoutService.run(user.id);

  assert.throws(
    () => withdrawalService.requestWithdrawal(user.id, toPaise(50)),
    /Insufficient withdrawable balance/
  );
});

test('Failed payout recovery: reversed amount is credited back and withdrawal can be retried immediately', () => {
  const { userService, brandService, saleService, advancePayoutService, withdrawalService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_u' });
  const user = userService.createUser({ name: 'F', email: `f${Date.now()}@ex.com` });
  saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(1000) });
  advancePayoutService.run(user.id);

  const wd = withdrawalService.requestWithdrawal(user.id, toPaise(100));
  assert.equal(wd.walletBalance, 0);

  const resolved = withdrawalService.resolveWithdrawal(wd.withdrawalId, 'failed');
  assert.equal(resolved.status, 'failed');
  assert.equal(resolved.walletBalance, 100);

  const retry = withdrawalService.requestWithdrawal(user.id, toPaise(100));
  assert.equal(retry.status, 'initiated');
  assert.equal(retry.walletBalance, 0);
});

test('Resolving a withdrawal twice is idempotent (throws, no double credit)', () => {
  const { userService, brandService, saleService, advancePayoutService, withdrawalService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_t' });
  const user = userService.createUser({ name: 'G', email: `g${Date.now()}@ex.com` });
  saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(1000) });
  advancePayoutService.run(user.id);

  const wd = withdrawalService.requestWithdrawal(user.id, toPaise(100));
  withdrawalService.resolveWithdrawal(wd.withdrawalId, 'failed');
  assert.throws(() => withdrawalService.resolveWithdrawal(wd.withdrawalId, 'failed'), /already resolved/);

  const wallet = userService.getWallet(user.id);
  assert.equal(wallet.walletBalance, 100);
});

test('Ledger history reconstructs wallet balance exactly', () => {
  const { userService, brandService, saleService, advancePayoutService, reconciliationService } = freshServices();
  const brand = brandService.createBrand({ name: 'brand_s' });
  const user = userService.createUser({ name: 'H', email: `h${Date.now()}@ex.com` });
  const sale = saleService.createSale({ userId: user.id, brandId: brand.id, earningPaise: toPaise(40) });
  advancePayoutService.run(user.id);
  reconciliationService.reconcile(sale.id, 'approved');

  const ledger = userService.getLedger(user.id);
  const sum = ledger.reduce((acc, e) => acc + e.amount, 0);
  const wallet = userService.getWallet(user.id);
  assert.equal(sum, wallet.walletBalance);
});
