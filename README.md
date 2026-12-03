# Malawi Hidden Gems

Malawi Hidden Gems is a production-oriented tourism discovery platform built with Express.js, EJS, Prisma ORM, MySQL, hand-written CSS (no CSS framework), and Cloudinary. The app is optimized for low-bandwidth environments with offline-ready caching, lightweight mapping, responsive media delivery, dynamic SEO metadata, and a custom interface inspired by the Malawi flag.

## Features

- Place-name lookup (OpenStreetMap Nominatim) that drops the pin after the writer confirms; set `GEOCODER_USER_AGENT` in production
- Tap-to-pin location picker when writing a story, with directions for readers
- Cover photo plus up to 5 extra photos per story, shrunk in the browser before upload
- Anonymous post publishing with private editor-token cookies stored as `HttpOnly`
- Prisma ORM data layer with schema-based relationships, seeding, and cleaner model access
- Token-protected edit and delete routes for post owners
- Sanitized user input with a safe HTML whitelist to reduce XSS risk
- Cloudinary-based image hosting with Sharp optimization before upload
- Responsive image delivery and lazy loading for better bandwidth efficiency
- Search by title and content with a friendly empty state
- Region and experience tags with tag-based filtering
- Pagination that works with search queries and tag filters
- Post excerpts and estimated read time on listing pages
- Progressive Web App manifest and service worker (network-first pages with offline fallback, stale-while-revalidate for images and assets)
- Leaflet.js destination map with OpenStreetMap tiles, database-driven markers, and directions from the visitor's location
- Dynamic SEO tags, Open Graph previews, canonical URLs, and JSON-LD structured data
- Mobile-first interface with premium minimal design
- Helmet-powered security headers with a tailored Content Security Policy
- Password-protected admin dashboard with session-based authentication
- Hidden Gem of the Week featuring with automatic expiry after 7 days
- Contact messages readable in the admin area
- Spam trap, cross-site form blocking and rate limiting
- `/healthz`, `/robots.txt` and `/sitemap.xml`
- Jest and Supertest coverage for core post and admin flows

## Tech Stack

### Backend

- Node.js 22.12+
- Express.js
- MySQL 8+
- Prisma ORM
- EJS
- compression
- express-session
- method-override
- multer
- sanitize-html
- helmet
- cloudinary
- sharp

### Frontend

- Hand-written CSS, no framework. `public/css/style.css` is the entry point and imports partials from `base/` (tokens, reset, type), `components/`, `layout/` (header, footer) and `pages/`
- Vanilla JavaScript
- Leaflet.js
- Google Fonts

### Tooling and Testing

- Jest
- Supertest
- Nodemon
- Prisma CLI

## Project Structure

- `config/`: app, Prisma, uploads, Cloudinary, and environment configuration
- `controllers/`: route handlers for pages, posts, contact, and admin flows
- `middleware/`: reusable request middleware
- `models/`: Prisma-backed domain data access
- `prisma/`: schema, migrations, and seed script
- `routes/`: route definitions
- `tests/`: Jest and Supertest route coverage
- `utils/`: formatting and helper utilities
- `views/`: EJS templates
- `public/`: static CSS, JavaScript, images, manifest, service worker, and offline page

## Environment Variables

Copy `.env.example` into `.env` and fill in your values.

```env
NODE_ENV=development
PORT=3000
TRUST_PROXY=
SITE_URL=http://localhost:3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=your_mysql_user
DB_PASSWORD=your_mysql_password
DB_NAME=malawi_hidden_gems
DB_SSL=false
MAX_UPLOAD_SIZE_BYTES=5242880
SESSION_SECRET=replace_with_a_long_random_secret
ADMIN_PASSWORD_HASH=your_bcrypt_hash_here
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
CLOUDINARY_FOLDER=malawi-hidden-gems
```

## Local Setup

1. Install dependencies with `npm install`.
2. Create the MySQL database named in `DB_NAME`.
3. Copy `.env.example` to `.env` and add your credentials.
4. Run `npm run init-db` to generate Prisma Client, push the schema, and seed default tags.
5. Start the app with `npm run dev` or `npm start`.
6. Run `npm test` to execute the Jest suite.

## Deploying

Run **one instance** of the app behind HTTPS with a MySQL 8 database. Rate limits are kept in memory, so several instances would each count separately.

| Setting | Value |
| --- | --- |
| Build command | `npm ci && npm run build` |
| Start command | `npm run start:prod` (applies database migrations, then starts) |
| Health check path | `/healthz` |

Set these variables on the host, never in the repository:

- `NODE_ENV=production`
- `DATABASE_URL`, or the `DB_` values
- `SESSION_SECRET`: random, at least 32 characters
- `ADMIN_PASSWORD_HASH`: a bcrypt hash, see `.env.example`
- `SITE_URL`: the public `https://` address (Railway and Render addresses are detected automatically)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: without them, stories with photos are rejected
- `GEOCODER_USER_AGENT`: identifies the site to OpenStreetMap place search

The app refuses to start in production when the session secret, admin hash or site address is missing or unsafe, and says which one.

Migrations expect an empty database. One created earlier with `npm run init-db` has no migration history and must be baselined first with `npx prisma migrate resolve`.

Turn on automatic database backups with your host.

## Contributor Guide

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup expectations, code style, testing guidance, and pull request steps.
