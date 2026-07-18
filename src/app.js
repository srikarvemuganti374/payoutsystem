const express = require('express');

const { initDb } = require('./db');
const { SaleService } = require('./services/saleService');
const { UserService } = require('./services/userService');
const { BrandService } = require('./services/brandService');
const { AdvancePayoutService } = require('./services/advancePayoutService');
const { ReconciliationService } = require('./services/reconciliationService');
const { WithdrawalService } = require('./services/withdrawalService');

const usersRouter = require('./routes/users');
const brandsRouter = require('./routes/brands');
const salesRouter = require('./routes/sales');
const adminRouter = require('./routes/admin');
const jobsRouter = require('./routes/jobs');
const withdrawalsRouter = require('./routes/withdrawals');

function createApp(db = initDb()) {
  const app = express();
  app.use(express.json());

  const userService = new UserService(db);
  const brandService = new BrandService(db);
  const saleService = new SaleService(db);
  const advancePayoutService = new AdvancePayoutService(db);
  const reconciliationService = new ReconciliationService(db);
  const withdrawalService = new WithdrawalService(db);

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.use('/api/users', usersRouter({ userService, saleService, withdrawalService }));
  app.use('/api/brands', brandsRouter({ brandService }));
  app.use('/api/sales', salesRouter({ saleService }));
  app.use('/api/admin', adminRouter({ reconciliationService }));
  app.use('/api/jobs', jobsRouter({ advancePayoutService }));
  app.use('/api', withdrawalsRouter({ withdrawalService }));

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err.message || 'Internal server error' });
  });

  app._deps = {
    db,
    userService,
    brandService,
    saleService,
    advancePayoutService,
    reconciliationService,
    withdrawalService,
  };

  return app;
}

module.exports = { createApp };
