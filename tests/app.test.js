const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.PORT = '3001';
process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3306';
process.env.DB_USER = 'test-user';
process.env.DB_PASSWORD = 'test-password';
process.env.DB_NAME = 'test-db';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('secret-admin-password', 12);

const request = require('supertest');

jest.mock('../models/postModel', () => ({
  getAllTags: jest.fn(),
  getPosts: jest.fn(),
  getAllPosts: jest.fn(),
  getPostById: jest.fn(),
  createPost: jest.fn(),
  updatePost: jest.fn(),
  deletePost: jest.fn(),
  validateEditorToken: jest.fn(),
  searchPosts: jest.fn(),
  getFeaturedPost: jest.fn(),
  featurePost: jest.fn(),
}));

jest.mock('../models/contactModel', () => ({
  createContact: jest.fn(),
}));

jest.mock('../utils/fileManager', () => ({
  uploadImageIfProvided: jest.fn().mockResolvedValue(null),
  removeImageIfManagedUpload: jest.fn().mockResolvedValue(undefined),
}));

const app = require('../config/app');
const Post = require('../models/postModel');
const { uploadImageIfProvided, removeImageIfManagedUpload } = require('../utils/fileManager');

function buildPost(overrides = {}) {
  return {
    id: 1,
    title: 'Lake Malawi Escape',
    authorName: 'Traveler',
    location: 'Lake Malawi',
    imagePath: 'default.jpg',
    imagePublicId: null,
    content: 'Lake Malawi is beautiful and calm.',
    featured: false,
    featuredUntil: null,
    createdAt: new Date('2026-04-20T10:00:00Z'),
    updatedAt: new Date('2026-04-20T10:00:00Z'),
    tags: [{ id: 1, name: 'Beach', slug: 'beach' }],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  uploadImageIfProvided.mockResolvedValue(null);
  Post.getAllTags.mockResolvedValue([
    { id: 1, name: 'Beach', slug: 'beach' },
    { id: 2, name: 'Adventure', slug: 'adventure' },
  ]);
  Post.getFeaturedPost.mockResolvedValue(null);
});

describe('Malawi Hidden Gems routes', () => {
  test('POST /posts creates a post and sets an editor cookie', async () => {
    Post.createPost.mockResolvedValue({
      id: 42,
      editorToken: 'editor-token-42',
    });

    const response = await request(app)
      .post('/posts')
      .set('Accept', 'application/json')
      .type('form')
      .send({
        title: 'Cape Maclear',
        authorName: 'Alice',
        location: 'Cape Maclear',
        content: 'A calm beach town with crystal-clear water.',
        tagSlugs: ['beach'],
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 42,
      redirectTo: '/posts/42',
    });
    expect(response.headers['set-cookie']).toEqual(expect.arrayContaining([
      expect.stringContaining('mhg_editor_42=editor-token-42'),
    ]));
    expect(Post.createPost).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Cape Maclear',
      authorName: 'Alice',
      location: 'Cape Maclear',
      tagSlugs: ['beach'],
    }));
  });

  test('GET /posts returns paginated posts', async () => {
    Post.getPosts.mockResolvedValue({
      posts: [buildPost()],
      totalPosts: 25,
      currentPage: 2,
      pageSize: 10,
      totalPages: 3,
    });

    const response = await request(app).get('/posts?page=2');

    expect(response.status).toBe(200);
    expect(Post.getPosts).toHaveBeenCalledWith(expect.objectContaining({
      page: 2,
      pageSize: 10,
      searchQuery: '',
      tagSlug: '',
    }));
    expect(response.text).toContain('Page 2 of 3');
    expect(response.text).toContain('Lake Malawi Escape');
  });

  test('GET /posts/search?q=lake returns matching posts', async () => {
    Post.searchPosts.mockResolvedValue({
      posts: [buildPost()],
      totalPosts: 1,
      currentPage: 1,
      pageSize: 10,
      totalPages: 1,
    });

    const response = await request(app).get('/posts/search?q=lake');

    expect(response.status).toBe(200);
    expect(Post.searchPosts).toHaveBeenCalledWith('lake', expect.objectContaining({
      page: 1,
      pageSize: 10,
      searchQuery: 'lake',
      tagSlug: '',
    }));
    expect(response.text).toContain('1 result found for &#34;lake&#34;');
  });

  test('GET /posts/:id shows OpenStreetMap directions when coordinates exist', async () => {
    Post.getPostById.mockResolvedValue(buildPost({
      latitude: -13.9626,
      longitude: 34.8389,
    }));

    const response = await request(app).get('/posts/1');

    expect(response.status).toBe(200);
    expect(response.text).toContain('Map and directions');
    expect(response.text).toContain('Open in OpenStreetMap');
    expect(response.text).toContain('Directions from my location');
    expect(response.text).toContain('https://www.openstreetmap.org/?mlat=-13.9626');
  });

  test('PUT /posts/:id fails without token and succeeds with the correct token', async () => {
    Post.validateEditorToken.mockResolvedValue(false);

    const failureResponse = await request(app)
      .put('/posts/1')
      .set('Accept', 'application/json')
      .send({
        title: 'Updated title',
        content: 'Updated content',
      });

    expect(failureResponse.status).toBe(403);
    expect(Post.updatePost).not.toHaveBeenCalled();

    Post.validateEditorToken.mockResolvedValue(true);
    Post.getPostById.mockResolvedValue(buildPost());
    Post.updatePost.mockResolvedValue(undefined);

    const successResponse = await request(app)
      .put('/posts/1')
      .set('Accept', 'application/json')
      .set('Cookie', 'mhg_editor_1=correct-token')
      .send({
        title: 'Updated title',
        authorName: 'Traveler',
        location: 'Lake Malawi',
        content: 'Updated content',
        tagSlugs: ['beach'],
      });

    expect(successResponse.status).toBe(200);
    expect(Post.validateEditorToken).toHaveBeenCalledWith('1', 'correct-token');
    expect(Post.updatePost).toHaveBeenCalledWith('1', expect.objectContaining({
      title: 'Updated title',
      tagSlugs: ['beach'],
    }));
  });

  test('DELETE /posts/:id fails without token and succeeds with the correct token', async () => {
    Post.validateEditorToken.mockResolvedValue(false);

    const failureResponse = await request(app)
      .delete('/posts/1')
      .set('Accept', 'application/json');

    expect(failureResponse.status).toBe(403);
    expect(Post.deletePost).not.toHaveBeenCalled();

    Post.validateEditorToken.mockResolvedValue(true);
    Post.getPostById.mockResolvedValue(buildPost());
    Post.deletePost.mockResolvedValue(undefined);

    const successResponse = await request(app)
      .delete('/posts/1')
      .set('Accept', 'application/json')
      .set('Cookie', 'mhg_editor_1=correct-token');

    expect(successResponse.status).toBe(200);
    expect(Post.validateEditorToken).toHaveBeenCalledWith('1', 'correct-token');
    expect(Post.deletePost).toHaveBeenCalledWith('1');
    expect(successResponse.body).toEqual({
      id: 1,
      success: true,
    });
  });

  test('POST /posts stores plain text without HTML entities so it is escaped only once on render', async () => {
    Post.createPost.mockResolvedValue({ id: 7, editorToken: 'token-7' });

    await request(app)
      .post('/posts')
      .set('Accept', 'application/json')
      .type('form')
      .send({
        title: 'Fish & Chips <b>by</b> the Lake',
        content: 'Great food.',
      });

    expect(Post.createPost).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Fish & Chips by the Lake',
    }));

    Post.getPostById.mockResolvedValue(buildPost({ title: 'Fish & Chips by the Lake' }));
    const response = await request(app).get('/posts/1');

    expect(response.text).toContain('Fish &amp; Chips by the Lake');
    expect(response.text).not.toContain('&amp;amp;');
  });

  test('GET /posts/:id skips the map and Leaflet when the post has no coordinates', async () => {
    Post.getPostById.mockResolvedValue(buildPost({ latitude: null, longitude: null }));

    const response = await request(app).get('/posts/1');

    expect(response.status).toBe(200);
    expect(response.text).not.toContain('Map and directions');
    expect(response.text).not.toContain('leaflet.js');
  });

  test('the story form offers a map picker and extra photos', async () => {
    const response = await request(app).get('/posts/new');

    expect(response.status).toBe(200);
    expect(response.text).toContain('data-location-picker');
    expect(response.text).toContain('leaflet.js');
    expect(response.text).toMatch(/name="photos" multiple/);
  });

  test('POST /posts saves the cover, extra photos and location', async () => {
    uploadImageIfProvided.mockImplementation(async (file) => (file
      ? { url: `https://res.cloudinary.com/${file.originalname}`, publicId: file.originalname }
      : null));
    Post.createPost.mockResolvedValue({ id: 8, editorToken: 'token-8' });

    const response = await request(app)
      .post('/posts')
      .field('title', 'Cape Maclear')
      .field('content', 'Lovely.')
      .field('latitude', '-14.02')
      .field('longitude', '34.84')
      .attach('image', Buffer.from('x'), 'cover.jpg')
      .attach('photos', Buffer.from('x'), 'one.jpg')
      .attach('photos', Buffer.from('x'), 'two.jpg');

    expect(response.status).toBe(302);
    expect(Post.createPost).toHaveBeenCalledWith(expect.objectContaining({
      latitude: -14.02,
      longitude: 34.84,
      imagePublicId: 'cover.jpg',
      photos: [
        expect.objectContaining({ publicId: 'one.jpg' }),
        expect.objectContaining({ publicId: 'two.jpg' }),
      ],
    }));
  });

  test('POST /posts cleans up finished uploads when one photo fails', async () => {
    uploadImageIfProvided.mockImplementation(async (file) => {
      if (!file) return null;
      if (file.originalname === 'bad.jpg') throw Object.assign(new Error('Bad photo'), { statusCode: 400 });
      return { url: 'https://res.cloudinary.com/x', publicId: file.originalname };
    });

    const response = await request(app)
      .post('/posts')
      .field('title', 'Cape Maclear')
      .field('content', 'Lovely.')
      .attach('photos', Buffer.from('x'), 'good.jpg')
      .attach('photos', Buffer.from('x'), 'bad.jpg');

    expect(response.status).toBe(400);
    expect(Post.createPost).not.toHaveBeenCalled();
    expect(removeImageIfManagedUpload).toHaveBeenCalledWith('good.jpg');
  });

  test('POST /posts rejects more than five extra photos with a clear message', async () => {
    const pending = request(app).post('/posts').field('title', 'T').field('content', 'C');
    for (let i = 0; i < 6; i += 1) pending.attach('photos', Buffer.from('x'), `${i}.jpg`);
    const response = await pending;

    expect(response.status).toBe(400);
    expect(response.text).toContain('up to 5 extra photos');
  });

  test('editing removes only photos that belong to the story and enforces the limit', async () => {
    const images = [1, 2, 3, 4, 5].map((id) => ({
      id, imagePath: `https://res.cloudinary.com/${id}`, imagePublicId: `photo-${id}`, position: id - 1,
    }));
    Post.validateEditorToken.mockResolvedValue(true);
    Post.getPostById.mockResolvedValue(buildPost({ images }));
    uploadImageIfProvided.mockImplementation(async (file) => (file
      ? { url: 'https://res.cloudinary.com/new', publicId: 'new' }
      : null));
    const edit = () => request(app)
      .put('/posts/1')
      .set('Cookie', 'mhg_editor_1=correct-token')
      .field('title', 'T')
      .field('content', 'C')
      .attach('photos', Buffer.from('x'), 'new.jpg');

    const tooMany = await edit();
    expect(tooMany.status).toBe(400);
    expect(Post.updatePost).not.toHaveBeenCalled();

    const response = await edit().field('removePhotoIds', '2').field('removePhotoIds', '999');
    expect(response.status).toBe(302);
    expect(Post.updatePost).toHaveBeenCalledWith('1', expect.objectContaining({
      removePhotoIds: [2],
      nextPhotoPosition: 5,
    }));
    expect(removeImageIfManagedUpload.mock.calls).toEqual([['photo-2']]);
  });

  test('the edit form keeps the current tags ticked', async () => {
    Post.validateEditorToken.mockResolvedValue(true);
    Post.getPostById.mockResolvedValue(buildPost());

    const response = await request(app).get('/posts/1/edit').set('Cookie', 'mhg_editor_1=correct-token');

    expect(response.text).toMatch(/value="beach" checked/);
    expect(response.text).not.toMatch(/value="adventure" checked/);
  });

  test('GET /admin/dashboard redirects anonymous visitors to the login page', async () => {
    const response = await request(app).get('/admin/dashboard');

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('/admin/login');
  });

  test('POST /admin/login fails with wrong password and succeeds with the correct password', async () => {
    const failureResponse = await request(app)
      .post('/admin/login')
      .type('form')
      .send({ password: 'wrong-password' });

    expect(failureResponse.status).toBe(401);
    expect(failureResponse.text).toContain('Invalid admin password.');

    const successResponse = await request(app)
      .post('/admin/login')
      .type('form')
      .send({ password: 'secret-admin-password' });

    expect(successResponse.status).toBe(302);
    expect(successResponse.headers.location).toBe('/admin/dashboard');
    expect(successResponse.headers['set-cookie']).toBeDefined();
  });
});
