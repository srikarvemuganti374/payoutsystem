const express = require('express');

function brandsRouter({ brandService }) {
  const router = express.Router();

  router.post('/', (req, res, next) => {
    try {
      res.status(201).json(brandService.createBrand(req.body || {}));
    } catch (err) {
      next(err);
    }
  });

  router.get('/', (req, res, next) => {
    try {
      res.json(brandService.listBrands());
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = brandsRouter;
