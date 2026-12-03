const express = require('express');
const helmet = require('helmet');
const path = require('path');
const compression = require('compression');
const methodOverride = require('method-override');
const session = require('express-session');
const env = require('./env');
const { createSessionStore } = require('./sessionStore');

const pageRoutes = require('../routes/pageRoutes');
const postRoutes = require('../routes/postRoutes');
const contactRoutes = require('../routes/contactRoutes');
const adminRoutes = require('../routes/adminRoutes');
const systemRoutes = require('../routes/systemRoutes');
const { rejectCrossSite } = require('../middleware/rejectCrossSite');
const { requestLogger } = require('../middleware/requestLogger');
const { securityHeaders } = require('../middleware/securityHeaders');
const { notFoundHandler } = require('../middleware/notFoundHandler');
const { errorHandler } = require('../middleware/errorHandler');

const app = express();

app.set('trust proxy', env.trustProxy);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.locals.siteName = 'Malawi Hidden Gems';
app.locals.siteUrl = env.siteUrl;

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // No third-party scripts: Leaflet is served from this site under /vendor.
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", 'fonts.googleapis.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com', 'https://tile.openstreetmap.org'],
      fontSrc: ["'self'", 'fonts.gstatic.com'],
      // The service worker re-fetches these, and its fetches are governed by connect-src.
      connectSrc: [
        "'self'",
        'https://fonts.googleapis.com',
        'https://fonts.gstatic.com',
        'https://res.cloudinary.com',
        'https://tile.openstreetmap.org',
      ],
      workerSrc: ["'self'"],
      manifestSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      upgradeInsecureRequests: env.nodeEnv === 'production' ? [] : null,
    },
  },
}));
app.use(securityHeaders);
app.use(requestLogger);
app.use(compression());
app.use('/vendor/leaflet', express.static(
  path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist'),
  { maxAge: '7d' }
));
app.use('/images', express.static(path.join(__dirname, '..', 'public', 'images'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Set before anything that can fail, because the error page needs these too.
app.use((req, res, next) => {
  res.locals.currentPath = req.path;
  res.locals.currentYear = new Date().getFullYear();
  res.locals.isAdmin = false;
  res.locals.currentUrl = `${env.siteUrl}${req.originalUrl}`;
  res.locals.navSearchQuery = typeof req.query.q === 'string' ? req.query.q : '';
  res.locals.seo = null;
  res.locals.structuredData = [];
  res.locals.needsLeaflet = false;
  next();
});

app.use(systemRoutes);
app.use(rejectCrossSite);
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride('_method'));
app.use(session({
  store: createSessionStore(),
  secret: env.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: 1000 * 60 * 60 * 8,
  },
}));

app.use((req, res, next) => {
  res.locals.isAdmin = Boolean(req.session && req.session.isAdmin);
  next();
});

app.use('/', pageRoutes);
app.use('/', postRoutes);
app.use('/', contactRoutes);
app.use('/', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
