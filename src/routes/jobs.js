const express = require('express');

function jobsRouter({ advancePayoutService }) {
  const router = express.Router();

  router.post('/advance-payout', (req, res, next) => {
    try {
      const { userId } = req.body || {};
      const results = advancePayoutService.run(userId);
      res.json({ processedCount: results.length, results });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = jobsRouter;
