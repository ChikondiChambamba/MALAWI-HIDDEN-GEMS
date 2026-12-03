const bcrypt = require('bcryptjs');
const env = require('../config/env');
const Contact = require('../models/contactModel');
const Post = require('../models/postModel');
const {
  buildExcerpt,
  calculateReadTime,
  resolveImageUrl,
} = require('../utils/postFormatter');
const { removeImageIfManagedUpload } = require('../utils/fileManager');
const { buildSeoMeta } = require('../utils/seo');
const { clearEditorTokenCookie } = require('../utils/editorTokenCookie');

const ADMIN_PAGE_SIZE = 20;

function buildPagination(path, { currentPage, totalPages }) {
  return {
    currentPage,
    totalPages,
    hasPreviousPage: currentPage > 1,
    hasNextPage: currentPage < totalPages,
    previousPageUrl: `${path}?page=${currentPage - 1}`,
    nextPageUrl: `${path}?page=${currentPage + 1}`,
  };
}

function renderLogin(req, res) {
  if (req.session && req.session.isAdmin) {
    return res.redirect('/admin/dashboard');
  }

  return res.render('admin-login', {
    title: 'Admin Login | Malawi Hidden Gems',
    pageDescription: 'Administrator login for Malawi Hidden Gems.',
    seo: buildSeoMeta({
      title: 'Admin Login | Malawi Hidden Gems',
      description: 'Administrative access for Malawi Hidden Gems.',
      pathname: req.originalUrl,
      image: '/images/logo.png',
      noIndex: true,
    }),
  });
}

async function login(req, res) {
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const passwordMatches = await bcrypt.compare(password, env.adminPasswordHash);

  if (!passwordMatches) {
    return res.status(401).render('admin-login', {
      title: 'Admin Login | Malawi Hidden Gems',
      pageDescription: 'Administrator login for Malawi Hidden Gems.',
      seo: buildSeoMeta({
        title: 'Admin Login | Malawi Hidden Gems',
        description: 'Administrative access for Malawi Hidden Gems.',
        pathname: req.originalUrl,
        image: '/images/logo.png',
        noIndex: true,
      }),
      error: 'Invalid admin password.',
    });
  }

  // A fresh session id on sign-in, so an id planted beforehand is worthless.
  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
  req.session.isAdmin = true;
  return res.redirect('/admin/dashboard');
}

function redirectDashboard(req, res) {
  res.redirect('/admin/dashboard');
}

async function dashboard(req, res) {
  const listing = await Post.getPosts({ page: req.query.page, pageSize: ADMIN_PAGE_SIZE });
  const now = Date.now();

  res.render('admin-dashboard', {
    title: 'Admin Dashboard | Malawi Hidden Gems',
    pageDescription: 'Administrator dashboard for managing published Malawi Hidden Gems posts.',
    seo: buildSeoMeta({
      title: 'Admin Dashboard | Malawi Hidden Gems',
      description: 'Administrative dashboard for managing featured gems and moderation.',
      pathname: req.originalUrl,
      image: '/images/logo.png',
      noIndex: true,
    }),
    pagination: buildPagination('/admin/dashboard', listing),
    posts: listing.posts.map((post) => ({
      ...post,
      imageUrl: resolveImageUrl(post.imagePath),
      excerpt: buildExcerpt(post.content, 110),
      readTime: calculateReadTime(post.content),
      isCurrentlyFeatured: Boolean(post.featured && post.featuredUntil && new Date(post.featuredUntil).getTime() > now),
    })),
  });
}

async function deletePost(req, res) {
  const post = await Post.getPostById(req.params.id);

  if (!post) {
    const error = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  await Post.deletePost(req.params.id);
  clearEditorTokenCookie(req, res, req.params.id);

  await Promise.all([post, ...(post.images || [])]
    .map((image) => removeImageIfManagedUpload(image.imagePublicId)));

  res.redirect('/admin/dashboard');
}

async function featurePost(req, res) {
  const post = await Post.getPostById(req.params.id);

  if (!post) {
    const error = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  await Post.featurePost(req.params.id);
  res.redirect('/admin/dashboard');
}

async function messages(req, res) {
  const inbox = await Contact.getContacts({
    page: Number.parseInt(req.query.page, 10) || 1,
    pageSize: ADMIN_PAGE_SIZE,
  });

  res.render('admin-messages', {
    title: 'Messages | Malawi Hidden Gems',
    pageDescription: 'Messages sent through the contact form.',
    seo: buildSeoMeta({
      title: 'Messages | Malawi Hidden Gems',
      description: 'Messages sent through the contact form.',
      pathname: req.originalUrl,
      noIndex: true,
    }),
    messages: inbox.messages,
    pagination: buildPagination('/admin/messages', inbox),
  });
}

async function deleteMessage(req, res) {
  await Contact.deleteContact(req.params.id);
  res.redirect('/admin/messages');
}

function logout(req, res, next) {
  req.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }

    res.clearCookie('connect.sid');
    res.redirect('/admin/login');
  });
}

module.exports = {
  renderLogin,
  login,
  redirectDashboard,
  dashboard,
  deletePost,
  featurePost,
  messages,
  deleteMessage,
  logout,
};
