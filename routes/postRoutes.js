const express = require('express');

const postController = require('../controllers/postController');
const { uploadPostImages } = require('../config/upload');
const { asyncHandler } = require('../middleware/asyncHandler');
const { rateLimit } = require('../middleware/rateLimit');
const { requireEditorToken } = require('../middleware/requireEditorToken');
const { validateId } = require('../middleware/validateId');

const router = express.Router();
router.param('id', validateId);

const writeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, maxRequests: 30 });
const geocodeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, maxRequests: 40 });

router.get('/posts', asyncHandler(postController.listPosts));
router.get('/posts/search', asyncHandler(postController.searchPosts));
router.get('/api/destinations', asyncHandler(postController.listDestinationsApi));
router.get('/api/geocode', geocodeLimiter, asyncHandler(postController.geocodeApi));
router.get('/create', asyncHandler(postController.renderPostForm));
router.get('/posts/new', asyncHandler(postController.renderPostForm));
router.get('/posts/:id', asyncHandler(postController.showPost));
router.get('/posts/:id/edit', asyncHandler(requireEditorToken), asyncHandler(postController.renderEditForm));
router.post('/posts', writeLimiter, uploadPostImages, asyncHandler(postController.createPost));
router.put('/posts/:id', writeLimiter, asyncHandler(requireEditorToken), uploadPostImages, asyncHandler(postController.updatePost));
router.delete('/posts/:id', writeLimiter, asyncHandler(requireEditorToken), asyncHandler(postController.deletePost));

module.exports = router;
