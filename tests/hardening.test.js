const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.DB_HOST = 'localhost';
process.env.DB_USER = 'test-user';
process.env.DB_PASSWORD = 'test-password';
process.env.DB_NAME = 'test-db';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('secret-admin-password', 4);

jest.mock('../models/postModel', () => ({
  createPost: jest.fn(),
  getAllTags: jest.fn().mockResolvedValue([]),
  getPostById: jest.fn(),
  getPosts: jest.fn(),
  getSitemapEntries: jest.fn(),
  ping: jest.fn(),
  validateEditorToken: jest.fn(),
}));
jest.mock('../models/contactModel', () => ({
  createContact: jest.fn(),
  deleteContact: jest.fn(),
  getContacts: jest.fn(),
}));

const request = require('supertest');
const app = require('../config/app');
const Contact = require('../models/contactModel');
const Post = require('../models/postModel');
const { clientKey } = require('../middleware/rateLimit');
const { buildPostFormData, formatPostContent, validatePostPayload } = require('../utils/postFormatter');

const now = new Date('2026-04-20T10:00:00Z');
const post = (overrides) => ({
  id: 1, title: 'T', authorName: 'A', content: 'C', imagePath: 'default.jpg', tags: [], images: [], createdAt: now, updatedAt: now, ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

test('a story title cannot break out of the structured data script', async () => {
  const { title } = buildPostFormData({ title: '&lt;/script&gt;&lt;script src=https://evil.example&gt;' });
  Post.getPostById.mockResolvedValue(post({ title }));

  const response = await request(app).get('/posts/1');

  expect(title).toContain('</script>');
  expect(response.status).toBe(200);
  expect(response.text).not.toContain('</script><script src=https://evil');
  expect(response.text).toContain('\\u003c/script>');
});

test('scripts may only load from this site, and Leaflet is served here', async () => {
  const response = await request(app).get('/about');
  expect(response.headers['content-security-policy']).toContain("script-src 'self';");
  expect((await request(app).get('/vendor/leaflet/leaflet.js')).status).toBe(200);
  expect((await request(app).get('/vendor/leaflet/leaflet.css')).status).toBe(200);
});

test.each(['abc', '0', '-1', '1.5', '99999999999'])('/posts/%s is a 404, not a database error', async (id) => {
  expect((await request(app).get(`/posts/${id}`)).status).toBe(404);
  expect(Post.getPostById).not.toHaveBeenCalled();
});

test('malformed cookies and request bodies do not break pages', async () => {
  Post.getPostById.mockResolvedValue(post());
  expect((await request(app).get('/posts/1').set('Cookie', 'a=%E0%A4%A')).status).toBe(200);

  const response = await request(app).post('/contact').type('json').send('{bad');
  expect(response.status).toBe(400);
  expect(response.text).toContain('site-header');
});

test('a database failure on the homepage shows the error page', async () => {
  Post.getPosts.mockRejectedValue(new Error('database down'));
  const response = await request(app).get('/');
  expect(response.status).toBe(500);
  expect(response.text).not.toContain('database down');
});

test('forms submitted from another website are blocked', async () => {
  const send = (site) => request(app).post('/contact').set('Sec-Fetch-Site', site).type('form')
    .send({ name: 'N', email: 'a@example.com', message: 'M' });

  expect((await send('cross-site')).status).toBe(403);
  expect(Contact.createContact).not.toHaveBeenCalled();
  expect((await send('same-origin')).status).toBe(200);
  expect(Contact.createContact).toHaveBeenCalledTimes(1);
});

test('the spam trap stops bots from posting stories or messages', async () => {
  await request(app).post('/contact').type('form')
    .send({ name: 'N', email: 'a@example.com', message: 'M', homepage_url: 'x' });
  const response = await request(app).post('/posts').type('form')
    .send({ title: 'T', content: 'C', homepage_url: 'x' });

  expect(response.status).toBe(400);
  expect(Contact.createContact).not.toHaveBeenCalled();
  expect(Post.createPost).not.toHaveBeenCalled();
});

test('uploads are not read before the editor token is checked', async () => {
  const response = await request(app).put('/posts/1').attach('image', Buffer.from('x'), 'notes.txt');
  expect(response.status).toBe(403);
});

test('signing in replaces the session, and only admins can read messages', async () => {
  Contact.getContacts.mockResolvedValue({
    messages: [{ id: 5, name: 'Reader', email: 'r@example.com', message: '<b>Hi</b>', createdAt: now }], currentPage: 1, totalPages: 1,
  });
  Post.getPosts.mockResolvedValue({ posts: [post()], currentPage: 1, totalPages: 2 });
  const agent = request.agent(app);

  expect((await agent.get('/admin/messages')).headers.location).toBe('/admin/login');
  expect((await agent.post('/admin/messages/5/delete')).headers.location).toBe('/admin/login');
  expect(Contact.deleteContact).not.toHaveBeenCalled();

  const login = () => agent.post('/admin/login').type('form').send({ password: 'secret-admin-password' });
  const first = (await login()).headers['set-cookie'][0].split(';')[0];
  const second = (await login()).headers['set-cookie'][0].split(';')[0];
  expect(second).not.toBe(first);

  const inbox = await agent.get('/admin/messages');
  expect(inbox.text).toContain('&lt;b&gt;Hi&lt;/b&gt;');
  expect(inbox.headers['cache-control']).toBe('no-store');
  expect((await agent.get('/admin/dashboard')).text).toContain('/admin/dashboard?page=2');
  await agent.post('/admin/messages/5/delete');
  expect(Contact.deleteContact).toHaveBeenCalledWith('5');
});

test('health check, robots.txt and sitemap', async () => {
  Post.ping.mockResolvedValueOnce().mockRejectedValueOnce(new Error('down'));
  Post.getSitemapEntries.mockResolvedValue([{ id: 9, updatedAt: now }]);

  expect((await request(app).get('/healthz')).status).toBe(200);
  expect((await request(app).get('/healthz')).status).toBe(503);
  expect((await request(app).get('/robots.txt')).text).toContain('/sitemap.xml');
  expect((await request(app).get('/sitemap.xml')).text).toContain('/posts/9</loc>');
});

test('long stories are refused instead of failing in the database', () => {
  const form = buildPostFormData({ title: 'T', content: 'é'.repeat(40000) });
  expect(validatePostPayload(form)).toMatchObject({ isValid: false, message: expect.stringContaining('too long') });
});

test('paragraphs survive Windows line endings and inline formatting', () => {
  expect(formatPostContent('One <b>bold</b>\r\n\r\nTwo')).toBe('<p>One <b>bold</b></p><p>Two</p>');
});

test('rate limiting groups one IPv6 network together', () => {
  expect(clientKey('::ffff:1.2.3.4')).toBe('1.2.3.4');
  expect(clientKey('2001:db8:1:2::5')).toBe(clientKey('2001:db8:1:2:a:b:c:d'));
  expect(clientKey('2001:db8:1:3::5')).not.toBe(clientKey('2001:db8:1:2::5'));
});

describe('settings', () => {
  const original = { ...process.env };
  const loadEnv = (changes) => {
    process.env = { ...original, ...changes };
    let env;
    jest.isolateModules(() => { env = require('../config/env'); });
    return env;
  };

  afterEach(() => { process.env = original; });

  test('DATABASE_URL takes priority over the DB_ values', () => {
    expect(loadEnv({ DATABASE_URL: 'mysql://me:p%40ss@db.example:3307/live' })).toMatchObject({
      dbHost: 'db.example', dbPort: 3307, dbUser: 'me', dbPassword: 'p@ss', dbName: 'live',
    });
  });

  test('production refuses weak settings and accepts good ones', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => loadEnv({ NODE_ENV: 'production', ADMIN_PASSWORD_HASH: 'plain', SITE_URL: '' }))
      .toThrow(/SESSION_SECRET[\s\S]*ADMIN_PASSWORD_HASH[\s\S]*SITE_URL/);
    expect(loadEnv({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40), SITE_URL: 'https://a.example' }).siteUrl)
      .toBe('https://a.example');
  });
});
