const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Browsers say where a request came from. Forms on other sites must not be able to
// post, edit, delete or sign in on a visitor's behalf.
function rejectCrossSite(req, res, next) {
  const source = req.get('sec-fetch-site');

  if (!SAFE_METHODS.has(req.method) && (source === 'cross-site' || source === 'same-site')) {
    const error = new Error('This request came from another website, so it was blocked.');
    error.statusCode = 403;
    next(error);
    return;
  }

  next();
}

module.exports = {
  rejectCrossSite,
};
