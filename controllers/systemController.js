const Post = require('../models/postModel');
const { absoluteUrl } = require('../utils/seo');
const { escapeHtml } = require('../utils/text');

// For the hosting platform: healthy only when the database answers too.
async function healthCheck(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  try {
    await Post.ping();
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Health check failed:', error.message);
    res.status(503).json({ status: 'unavailable' });
  }
}

function robots(req, res) {
  res.type('text/plain').send([
    'User-agent: *',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /create',
    'Disallow: /posts/new',
    'Disallow: /posts/search',
    '',
    `Sitemap: ${absoluteUrl('/sitemap.xml')}`,
    '',
  ].join('\n'));
}

async function sitemap(req, res) {
  const posts = await Post.getSitemapEntries();
  const entries = [
    ...['/', '/posts', '/about', '/contact'].map((path) => ({ path })),
    ...posts.map((post) => ({ path: `/posts/${post.id}`, updatedAt: post.updatedAt })),
  ].map(({ path, updatedAt }) => {
    const modified = updatedAt ? `<lastmod>${new Date(updatedAt).toISOString()}</lastmod>` : '';
    return `  <url><loc>${escapeHtml(absoluteUrl(path))}</loc>${modified}</url>`;
  });

  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`);
}

module.exports = {
  healthCheck,
  robots,
  sitemap,
};
