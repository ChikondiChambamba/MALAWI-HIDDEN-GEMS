const net = require('net');

// One IPv6 customer usually controls a whole /64, so count that as one visitor.
function clientKey(ip = 'unknown') {
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, '');

  if (!net.isIPv6(address)) {
    return address;
  }

  const [head, tail = ''] = address.split('::');
  const start = head.split(':').filter(Boolean);
  const end = tail.split(':').filter(Boolean);
  const missing = Math.max(0, 8 - start.length - end.length);

  return [...start, ...Array(missing).fill('0'), ...end].slice(0, 4).join(':');
}

function rateLimit({ windowMs, maxRequests }) {
  // One set of counters per limiter, so posting stories never locks out admin login.
  const buckets = new Map();

  // Without this the map would keep every address that ever visited.
  setInterval(() => {
    const oldest = Date.now() - windowMs;

    buckets.forEach((bucket, key) => {
      if (bucket.windowStart < oldest) {
        buckets.delete(key);
      }
    });
  }, windowMs).unref();

  return function rateLimitMiddleware(req, res, next) {
    const key = clientKey(req.ip);
    const now = Date.now();
    const currentBucket = buckets.get(key);

    if (!currentBucket || now - currentBucket.windowStart > windowMs) {
      buckets.set(key, { count: 1, windowStart: now });
      next();
      return;
    }

    if (currentBucket.count >= maxRequests) {
      const error = new Error('Too many requests. Please wait a few minutes and try again.');
      error.statusCode = 429;
      res.setHeader('Retry-After', Math.ceil((currentBucket.windowStart + windowMs - now) / 1000));
      next(error);
      return;
    }

    currentBucket.count += 1;
    next();
  };
}

module.exports = {
  clientKey,
  rateLimit,
};
