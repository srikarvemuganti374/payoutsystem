const express = require('express');
const { HttpError } = require('../services/saleService');

function usersRouter({ userService, saleService, withdrawalService }) {
  const router = express.Router();

  router.post('/', (req, res, next) => {
    try {
      const user = userService.createUser(req.body || {});
      res.status(201).json(user);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:userId', (req, res, next) => {
    try {
      const user = userService.getUser(req.params.userId);
      if (!user) throw new HttpError(404, `User not found: ${req.params.userId}`);
      res.json(user);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:userId/wallet', (req, res, next) => {
    try {
      res.json(userService.getWallet(req.params.userId));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:userId/ledger', (req, res, next) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit, 10) : 100;
      res.json(userService.getLedger(req.params.userId, limit));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:userId/sales', (req, res, next) => {
    try {
      res.json(saleService.listSalesForUser(req.params.userId));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:userId/withdrawals', (req, res, next) => {
    try {
      res.json(withdrawalService.listForUser(req.params.userId));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = usersRouter;
