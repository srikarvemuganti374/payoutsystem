const express = require('express');

function adminRouter({ reconciliationService }) {
  const router = express.Router();

  router.post('/sales/:saleId/reconcile', (req, res, next) => {
    try {
      const { status } = req.body || {};
      const result = reconciliationService.reconcile(req.params.saleId, status);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = adminRouter;
