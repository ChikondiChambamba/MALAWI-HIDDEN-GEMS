const { loadLocalEnvFile } = require('./loadEnv');

loadLocalEnvFile();

function buildEnvHelpMessage(name) {
  return [
    `Missing required environment variable: ${name}.`,
    'Create a local .env file in the project root or update the existing one.',
    'You can start from .env.example.',
  ].join(' ');
}

function required(name, options = {}) {
  const { allowEmpty = false } = options;
  const value = process.env[name];

  if (typeof value === 'undefined' || value === null || (!allowEmpty && value === '')) {
    throw new Error(buildEnvHelpMessage(name));
  }

  return value;
}

function optionalNumber(name, fallback) {
  const value = process.env[name];

  if (!value) {
    return fallback;
  }

  const parsedValue = Number(value);

  if (Number.isNaN(parsedValue)) {
    throw new Error(`Environment variable ${name} must be a valid number.`);
  }

  return parsedValue;
}

// Hosts such as Railway and Render sit behind one reverse proxy. Trusting it lets
// Express see the real client IP (rate limiting) and HTTPS (secure cookies).
// Set TRUST_PROXY to a hop count, "true"/"false", or an Express trust value.
function parseTrustProxy(value, nodeEnv) {
  if (typeof value === 'undefined' || value === '') {
    return nodeEnv === 'production' ? 1 : false;
  }

  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);

  return value;
}

// DATABASE_URL wins when set (hosts usually provide it), matching prisma.config.ts.
function readDatabaseConfig() {
  if (process.env.DATABASE_URL) {
    let url;

    try {
      url = new URL(process.env.DATABASE_URL);
    } catch (error) {
      throw new Error('DATABASE_URL must look like mysql://user:password@host:3306/database.');
    }

    return {
      dbHost: url.hostname,
      dbPort: Number(url.port) || 3306,
      dbUser: decodeURIComponent(url.username),
      dbPassword: decodeURIComponent(url.password),
      dbName: decodeURIComponent(url.pathname.slice(1)),
    };
  }

  return {
    dbHost: required('DB_HOST'),
    dbPort: optionalNumber('DB_PORT', 3306),
    dbUser: required('DB_USER'),
    dbPassword: required('DB_PASSWORD', { allowEmpty: true }),
    dbName: required('DB_NAME'),
  };
}

// Railway and Render publish the site's own address, so SITE_URL is only needed
// there for a custom domain.
function readSiteUrl() {
  const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
  const url = process.env.SITE_URL
    || (railwayDomain && `https://${railwayDomain}`)
    || process.env.RENDER_EXTERNAL_URL
    || 'http://localhost:3000';

  return url.replace(/\/+$/, '');
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: optionalNumber('PORT', 3000),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY, process.env.NODE_ENV || 'development'),
  ...readDatabaseConfig(),
  dbSsl: process.env.DB_SSL === 'true',
  maxUploadSizeBytes: optionalNumber('MAX_UPLOAD_SIZE_BYTES', 5 * 1024 * 1024),
  sessionSecret: required('SESSION_SECRET'),
  adminPasswordHash: required('ADMIN_PASSWORD_HASH'),
  siteUrl: readSiteUrl(),
  geocoderUserAgent: process.env.GEOCODER_USER_AGENT || 'travel-story-place-search/1.0',
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',
  cloudinaryFolder: process.env.CLOUDINARY_FOLDER || 'malawi-hidden-gems',
};

env.hasCloudinaryConfig = Boolean(
  env.cloudinaryCloudName
  && env.cloudinaryApiKey
  && env.cloudinaryApiSecret
);

// Refuse to start a live site with settings that would leave it insecure or broken.
function checkProductionSettings() {
  const problems = [];

  if (env.sessionSecret.length < 32 || env.sessionSecret.startsWith('replace_with')) {
    problems.push('SESSION_SECRET must be a random value of at least 32 characters.');
  }

  if (!/^\$2[aby]\$\d{2}\$.{53}$/.test(env.adminPasswordHash)) {
    problems.push('ADMIN_PASSWORD_HASH must be a bcrypt hash, not a plain password.');
  }

  if (!env.siteUrl.startsWith('https://')) {
    problems.push('SITE_URL must be the public https:// address of the site.');
  }

  if (problems.length) {
    throw new Error(`Production settings need attention:\n- ${problems.join('\n- ')}`);
  }

  if (!env.hasCloudinaryConfig) {
    console.warn('Warning: Cloudinary is not configured, so stories with photos will be rejected.');
  }

  if (!process.env.GEOCODER_USER_AGENT) {
    console.warn('Warning: GEOCODER_USER_AGENT is not set. OpenStreetMap may block place search.');
  }
}

if (env.nodeEnv === 'production') {
  checkProductionSettings();
}

module.exports = env;
