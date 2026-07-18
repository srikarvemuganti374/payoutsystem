const express = require('express');
const { toPaise } = require('../utils/money');

function withdrawalsRouter({ withdrawalService }) {
  const router = express.Router();

  router.post('/users/:userId/withdrawals', (req, res, next) => {
    try {
      const { amount } = req.body || {};
      const result = withdrawalService.requestWithdrawal(
        req.params.userId,
        typeof amount === 'number' ? toPaise(amount) : NaN
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/withdrawals/:withdrawalId/callback', (req, res, next) => {
    try {
      const { status } = req.body || {};
      const result = withdrawalService.resolveWithdrawal(req.params.withdrawalId, status);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = withdrawalsRouter;
