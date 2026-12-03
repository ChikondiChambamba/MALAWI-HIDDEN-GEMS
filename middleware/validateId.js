const MAX_INT = 2147483647;

// Used with router.param('id', ...), so "/posts/abc" is a 404 instead of a database error.
function validateId(req, res, next, id) {
  if (/^[1-9]\d{0,9}$/.test(id) && Number(id) <= MAX_INT) {
    next();
    return;
  }

  const error = new Error('The page you requested could not be found.');
  error.statusCode = 404;
  next(error);
}

module.exports = {
  validateId,
};
