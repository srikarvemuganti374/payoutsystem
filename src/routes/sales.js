const express = require('express');
const { toPaise } = require('../utils/money');

function salesRouter({ saleService }) {
  const router = express.Router();

  router.post('/', (req, res, next) => {
    try {
      const { userId, brandId, earning } = req.body || {};
      const sale = saleService.createSale({
        userId,
        brandId,
        earningPaise: typeof earning === 'number' ? toPaise(earning) : NaN,
      });
      res.status(201).json(sale);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:saleId', (req, res, next) => {
    try {
      const sale = saleService.getSale(req.params.saleId);
      if (!sale) return res.status(404).json({ error: `Sale not found: ${req.params.saleId}` });
      res.json(sale);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = salesRouter;
