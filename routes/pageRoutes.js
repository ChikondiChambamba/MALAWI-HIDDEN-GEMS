const express = require('express');
const { asyncHandler } = require('../middleware/asyncHandler');
const { renderHome, renderAbout } = require('../controllers/pageController');

const router = express.Router();

router.get('/', asyncHandler(renderHome));
router.get('/about', renderAbout);

module.exports = router;
