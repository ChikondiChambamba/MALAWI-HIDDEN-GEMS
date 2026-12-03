const express = require('express');

const systemController = require('../controllers/systemController');
const { asyncHandler } = require('../middleware/asyncHandler');

const router = express.Router();

router.get('/healthz', asyncHandler(systemController.healthCheck));
router.get('/robots.txt', systemController.robots);
router.get('/sitemap.xml', asyncHandler(systemController.sitemap));

module.exports = router;
