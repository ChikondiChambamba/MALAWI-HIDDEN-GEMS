const session = require('express-session');

const env = require('./env');

const DEFAULT_TTL_MS = 8 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

function expiryOf(sessionData) {
  const expires = sessionData.cookie?.expires;
  return expires ? new Date(expires) : new Date(Date.now() + DEFAULT_TTL_MS);
}

// Keeps sessions in MySQL through the same Prisma client as everything else.
class PrismaSessionStore extends session.Store {
  constructor(prisma) {
    super();
    this.sessions = prisma.session;

    setInterval(() => {
      this.sessions.deleteMany({ where: { expiresAt: { lt: new Date() } } })
        .catch((error) => console.warn('Could not clear old sessions:', error.message));
    }, CLEANUP_INTERVAL_MS).unref();
  }

  get(id, callback) {
    this.sessions.findFirst({ where: { id, expiresAt: { gt: new Date() } } })
      .then((row) => (row ? JSON.parse(row.data) : null))
      .then((data) => callback(null, data), callback);
  }

  set(id, sessionData, callback = () => {}) {
    const values = { data: JSON.stringify(sessionData), expiresAt: expiryOf(sessionData) };

    this.sessions.upsert({ where: { id }, create: { id, ...values }, update: values })
      .then(() => callback(null), callback);
  }

  touch(id, sessionData, callback = () => {}) {
    this.sessions.updateMany({ where: { id }, data: { expiresAt: expiryOf(sessionData) } })
      .then(() => callback(null), callback);
  }

  destroy(id, callback = () => {}) {
    this.sessions.deleteMany({ where: { id } })
      .then(() => callback(null), callback);
  }
}

// Development and tests use express-session's in-memory store.
function createSessionStore() {
  if (env.nodeEnv !== 'production') {
    return undefined;
  }

  return new PrismaSessionStore(require('./prisma').prisma);
}

module.exports = {
  createSessionStore,
};
