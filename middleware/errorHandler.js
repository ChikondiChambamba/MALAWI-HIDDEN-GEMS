const multer = require('multer');
const env = require('../config/env');
const { MAX_EXTRA_PHOTOS } = require('../config/upload');

const ERROR_TITLES = {
  403: 'Not allowed',
  404: 'Page not found',
  429: 'Too many requests',
};

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  // Prisma's "record not found", e.g. the story was deleted a moment earlier.
  const isMissingRecord = error.code === 'P2025';
  const statusCode = error.statusCode
    || (isMissingRecord && 404)
    || (error instanceof multer.MulterError ? 400 : 500);
  const uploadLimitMb = Math.round(env.maxUploadSizeBytes / (1024 * 1024));

  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).render('error', {
      title: 'Upload error',
      pageDescription: 'There was a problem with the uploaded image.',
      message: `Image uploads must be ${uploadLimitMb} MB or smaller.`,
    });
  }

  if (error instanceof multer.MulterError && error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).render('error', {
      title: 'Upload error',
      pageDescription: 'There was a problem with the uploaded images.',
      message: `You can add one cover photo and up to ${MAX_EXTRA_PHOTOS} extra photos. Please go back and choose fewer.`,
    });
  }

  const safeMessage = statusCode >= 500
    ? 'Something went wrong while processing your request.'
    : (isMissingRecord ? 'That item no longer exists.' : error.message);

  if (statusCode >= 500) {
    console.error(error);
  }

  if (req.originalUrl.startsWith('/api/')) {
    res.status(statusCode).json({ error: safeMessage });
    return;
  }

  res.status(statusCode).render('error', {
    title: ERROR_TITLES[statusCode] || (statusCode >= 500 ? 'Application error' : 'Request not accepted'),
    pageDescription: safeMessage,
    message: safeMessage,
  });
}

module.exports = {
  errorHandler,
};
