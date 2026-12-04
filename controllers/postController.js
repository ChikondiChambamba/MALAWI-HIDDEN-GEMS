const Post = require('../models/postModel');
const {
  buildPostFormData,
  validatePostPayload,
  buildExcerpt,
  formatPostContent,
  calculateReadTime,
  resolveImageUrl,
} = require('../utils/postFormatter');
const env = require('../config/env');
const { MAX_EXTRA_PHOTOS } = require('../config/upload');
const { sanitizePlainText } = require('../utils/text');
const { uploadImageIfProvided, removeImageIfManagedUpload } = require('../utils/fileManager');
const {
  hasEditorTokenCookie,
  setEditorTokenCookie,
  clearEditorTokenCookie,
} = require('../utils/editorTokenCookie');
const {
  buildSeoMeta,
  buildWebsiteStructuredData,
  buildPostStructuredData,
} = require('../utils/seo');

const { looksLikeBot } = require('../utils/honeypot');
const { findPlaces } = require('../utils/geocoder');

// 12 fills complete rows in both the two- and three-column grid.
const POSTS_PER_PAGE = 12;

const POST_FORM_LOCALS = {
  needsLeaflet: true,
  maxPhotos: MAX_EXTRA_PHOTOS,
  maxUploadSizeBytes: env.maxUploadSizeBytes,
};

function removeUploads(publicIds) {
  return Promise.all(publicIds.filter(Boolean).map((id) => removeImageIfManagedUpload(id)));
}

// Uploads the cover and extra photos together. If any fails, the ones that
// succeeded are removed again so nothing is orphaned on Cloudinary.
async function uploadStoryImages(req) {
  const coverFile = req.files?.image?.[0];
  const photoFiles = req.files?.photos || [];
  const results = await Promise.allSettled(
    [coverFile, ...photoFiles].map((file) => uploadImageIfProvided(file))
  );
  const failure = results.find((result) => result.status === 'rejected');

  if (failure) {
    await removeUploads(results.map((result) => result.value?.publicId));
    throw failure.reason;
  }

  const [cover, ...photos] = results.map((result) => result.value);
  return { cover, photos: photos.filter(Boolean) };
}

function parseRemovePhotoIds(value, existingImages) {
  const requestedIds = [].concat(value ?? []).map(Number);
  return existingImages.map((image) => image.id).filter((id) => requestedIds.includes(id));
}

function requestExpectsJson(req) {
  const acceptHeader = req.get('accept') || '';
  return req.is('application/json') || acceptHeader.includes('application/json');
}

function buildPostCard(post) {
  return {
    ...post,
    imageUrl: resolveImageUrl(post.imagePath),
    excerpt: buildExcerpt(post.content),
    readTime: calculateReadTime(post.content),
  };
}

function buildPostDetail(post) {
  return {
    ...post,
    imageUrl: resolveImageUrl(post.imagePath),
    images: (post.images || []).map((image) => ({
      ...image,
      imageUrl: resolveImageUrl(image.imagePath),
    })),
    formattedContent: formatPostContent(post.content),
    readTime: calculateReadTime(post.content),
  };
}

function addEditorAccess(post, req) {
  return {
    ...post,
    canEdit: hasEditorTokenCookie(req, post.id),
  };
}

function getListingFilters(req) {
  const page = Number.parseInt(req.query.page, 10) || 1;
  const searchQuery = sanitizePlainText(req.query.q, 120);
  const tagSlug = sanitizePlainText(req.query.tag, 140).toLowerCase();

  return {
    page: page < 1 ? 1 : page,
    pageSize: POSTS_PER_PAGE,
    searchQuery,
    tagSlug,
  };
}

function buildListQueryString({ page, searchQuery, tagSlug }) {
  const params = new URLSearchParams();

  if (page > 1) {
    params.set('page', String(page));
  }

  if (searchQuery) {
    params.set('q', searchQuery);
  }

  if (tagSlug) {
    params.set('tag', tagSlug);
  }

  const queryString = params.toString();
  return queryString ? `?${queryString}` : '';
}

async function renderListingPage(req, res, options = {}) {
  const { isHomePage = false } = options;
  const filters = getListingFilters(req);
  const tags = await Post.getAllTags();
  const activeTag = tags.find((tag) => tag.slug === filters.tagSlug) || null;
  const listing = filters.searchQuery
    ? await Post.searchPosts(filters.searchQuery, filters)
    : await Post.getPosts(filters);
  const featuredPost = isHomePage ? await Post.getFeaturedPost() : null;
  const basePath = req.path === '/posts/search' ? '/posts/search' : req.path;
  const totalMatchesLabel = filters.searchQuery
    ? `${listing.totalPosts} result${listing.totalPosts === 1 ? '' : 's'} found for "${filters.searchQuery}"`
    : activeTag
      ? `${listing.totalPosts} post${listing.totalPosts === 1 ? '' : 's'} tagged "${activeTag.name}"`
      : `${listing.totalPosts} hidden gem${listing.totalPosts === 1 ? '' : 's'} shared so far`;

  res.render('index', {
    title: isHomePage ? 'Malawi Hidden Gems' : 'Explore Hidden Gems | Malawi Hidden Gems',
    pageDescription: 'Discover Malawi travel stories, destination tips, and local hidden gems from fellow explorers.',
    seo: buildSeoMeta({
      title: isHomePage ? 'Malawi Hidden Gems | Discover Malawi Beautifully' : 'Explore Malawi Hidden Gems',
      description: 'Browse Malawi destinations, travel stories, curated local gems, and offline-friendly inspiration built for mobile-first discovery.',
      pathname: req.originalUrl,
      image: featuredPost ? resolveImageUrl(featuredPost.imagePath) : '/images/hero-bg.jpg',
      imageAlt: featuredPost ? featuredPost.title : 'Malawi Hidden Gems homepage',
    }),
    structuredData: [buildWebsiteStructuredData()],
    isHomePage,
    featuredPost: featuredPost ? addEditorAccess(buildPostCard(featuredPost), req) : null,
    posts: listing.posts.map((post) => addEditorAccess(buildPostCard(post), req)),
    tags,
    activeTag,
    searchQuery: filters.searchQuery,
    pagination: {
      currentPage: listing.currentPage,
      pageSize: listing.pageSize,
      totalPosts: listing.totalPosts,
      totalPages: listing.totalPages,
      hasPreviousPage: listing.currentPage > 1,
      hasNextPage: listing.currentPage < listing.totalPages,
      previousPageUrl: `${basePath}${buildListQueryString({ ...filters, page: listing.currentPage - 1 })}`,
      nextPageUrl: `${basePath}${buildListQueryString({ ...filters, page: listing.currentPage + 1 })}`,
    },
    totalMatchesLabel,
    noResultsMessage: filters.searchQuery || activeTag
      ? 'No gems found. Try a different keyword or explore another tag.'
      : 'No posts yet. Be the first to share your Malawi experience.',
    mapEndpoint: '/api/destinations',
    needsLeaflet: true,
    buildTagUrl(tagSlug) {
      return `/posts${buildListQueryString({ page: 1, searchQuery: filters.searchQuery, tagSlug })}`;
    },
    clearFiltersUrl: isHomePage ? '/' : '/posts',
  });
}

async function renderPostForm(req, res) {
  const tags = await Post.getAllTags();

  res.render('create', {
    ...POST_FORM_LOCALS,
    title: 'Share a Hidden Gem | Malawi Hidden Gems',
    pageDescription: 'Create a new Malawi Hidden Gems travel story.',
    seo: buildSeoMeta({
      title: 'Share a Hidden Gem | Malawi Hidden Gems',
      description: 'Publish a new destination story for Malawi Hidden Gems.',
      pathname: req.originalUrl,
      image: '/images/logo.png',
      noIndex: true,
    }),
    form: buildPostFormData(),
    tags,
  });
}

async function listPosts(req, res) {
  await renderListingPage(req, res);
}

async function searchPosts(req, res) {
  await renderListingPage(req, res);
}

async function showPost(req, res) {
  const post = await Post.getPostById(req.params.id);

  if (!post) {
    const error = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  const pendingEditorPostId = req.session?.pendingEditorPostId;
  const editorAccessGranted = pendingEditorPostId && Number(pendingEditorPostId) === Number(post.id);

  if (editorAccessGranted && req.session) {
    delete req.session.pendingEditorPostId;
  }

  const detailedPost = addEditorAccess(buildPostDetail(post), req);
  const excerpt = buildExcerpt(post.content, 155);

  res.render('post', {
    title: `${post.title} | Malawi Hidden Gems`,
    pageDescription: excerpt,
    seo: buildSeoMeta({
      title: `${post.title} | Malawi Hidden Gems`,
      description: excerpt,
      pathname: req.originalUrl,
      image: resolveImageUrl(post.imagePath),
      imageAlt: post.title,
      type: 'article',
    }),
    structuredData: [buildPostStructuredData({
      ...detailedPost,
      excerpt,
    })],
    post: detailedPost,
    editorAccessGranted,
    needsLeaflet: typeof post.latitude === 'number' && typeof post.longitude === 'number',
  });
}

async function createPost(req, res) {
  if (looksLikeBot(req.body)) {
    const error = new Error('Your story could not be published. Please go back and try again.');
    error.statusCode = 400;
    throw error;
  }

  const form = buildPostFormData(req.body);
  const validation = validatePostPayload(form);
  const tags = await Post.getAllTags();

  if (!validation.isValid) {
    return res.status(400).render('create', {
      ...POST_FORM_LOCALS,
      title: 'Share a Hidden Gem | Malawi Hidden Gems',
      pageDescription: 'Create a new Malawi Hidden Gems travel story.',
      seo: buildSeoMeta({
        title: 'Share a Hidden Gem | Malawi Hidden Gems',
        description: 'Publish a new destination story for Malawi Hidden Gems.',
        pathname: req.originalUrl,
        image: '/images/logo.png',
        noIndex: true,
      }),
      error: validation.message,
      form,
      tags,
    });
  }

  let uploads = { cover: null, photos: [] };

  try {
    uploads = await uploadStoryImages(req);

    const newPost = await Post.createPost({
      title: form.title,
      authorName: form.authorName,
      location: form.location,
      latitude: form.latitude,
      longitude: form.longitude,
      content: form.content,
      imagePath: uploads.cover ? uploads.cover.url : 'default.jpg',
      imagePublicId: uploads.cover ? uploads.cover.publicId : null,
      photos: uploads.photos,
      tagSlugs: form.tagSlugs,
    });

    if (requestExpectsJson(req)) {
      setEditorTokenCookie(req, res, newPost.id, newPost.editorToken);
      return res.status(201).json({
        id: newPost.id,
        redirectTo: `/posts/${newPost.id}`,
      });
    }

    setEditorTokenCookie(req, res, newPost.id, newPost.editorToken);

    if (req.session) {
      req.session.pendingEditorPostId = newPost.id;
    }

    return res.redirect(`/posts/${newPost.id}`);
  } catch (error) {
    await removeUploads([uploads.cover, ...uploads.photos].map((image) => image?.publicId));

    throw error;
  }
}

async function renderEditForm(req, res) {
  const post = await Post.getPostById(req.params.id);

  if (!post) {
    const error = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  const tags = await Post.getAllTags();

  res.render('edit', {
    ...POST_FORM_LOCALS,
    title: `Edit ${post.title} | Malawi Hidden Gems`,
    pageDescription: `Update the travel story "${post.title}" on Malawi Hidden Gems.`,
    seo: buildSeoMeta({
      title: `Edit ${post.title} | Malawi Hidden Gems`,
      description: `Update the story "${post.title}" on Malawi Hidden Gems.`,
      pathname: req.originalUrl,
      image: resolveImageUrl(post.imagePath),
      noIndex: true,
    }),
    form: {
      ...buildPostFormData(post, null, post),
      // Show "&" rather than the stored "&amp;", but leave escaped entities alone.
      content: post.content.replace(/&amp;(?![#a-z0-9]+;)/gi, '&'),
    },
    post: addEditorAccess(buildPostDetail(post), req),
    tags,
  });
}

async function updatePost(req, res) {
  const existingPost = await Post.getPostById(req.params.id);

  if (!existingPost) {
    const error = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  const form = buildPostFormData(req.body, null, existingPost);
  const existingImages = existingPost.images || [];
  const removePhotoIds = parseRemovePhotoIds(req.body.removePhotoIds, existingImages);
  const photoTotal = existingImages.length - removePhotoIds.length + (req.files?.photos?.length || 0);
  let validation = validatePostPayload(form);

  form.removePhotoIds = removePhotoIds;

  if (validation.isValid && photoTotal > MAX_EXTRA_PHOTOS) {
    validation = {
      isValid: false,
      message: `A story can have up to ${MAX_EXTRA_PHOTOS} extra photos. Remove some or add fewer.`,
    };
  }

  const tags = await Post.getAllTags();

  if (!validation.isValid) {
    return res.status(400).render('edit', {
      ...POST_FORM_LOCALS,
      title: `Edit ${existingPost.title} | Malawi Hidden Gems`,
      pageDescription: `Update the travel story "${existingPost.title}" on Malawi Hidden Gems.`,
      seo: buildSeoMeta({
        title: `Edit ${existingPost.title} | Malawi Hidden Gems`,
        description: `Update the story "${existingPost.title}" on Malawi Hidden Gems.`,
        pathname: req.originalUrl,
        image: resolveImageUrl(existingPost.imagePath),
        noIndex: true,
      }),
      error: validation.message,
      form,
      post: addEditorAccess(buildPostDetail({
        ...existingPost,
        ...form,
      }), req),
      tags,
    });
  }

  let uploads = { cover: null, photos: [] };

  try {
    uploads = await uploadStoryImages(req);

    await Post.updatePost(req.params.id, {
      title: form.title,
      authorName: form.authorName,
      location: form.location,
      latitude: form.latitude,
      longitude: form.longitude,
      content: form.content,
      imagePath: uploads.cover ? uploads.cover.url : existingPost.imagePath,
      imagePublicId: uploads.cover ? uploads.cover.publicId : existingPost.imagePublicId,
      photos: uploads.photos,
      removePhotoIds,
      nextPhotoPosition: Math.max(-1, ...existingImages.map((image) => image.position)) + 1,
      tagSlugs: form.tagSlugs,
    });

    await removeUploads([
      uploads.cover ? existingPost.imagePublicId : null,
      ...existingImages
        .filter((image) => removePhotoIds.includes(image.id))
        .map((image) => image.imagePublicId),
    ]);

    if (requestExpectsJson(req)) {
      return res.status(200).json({
        id: Number(req.params.id),
        success: true,
      });
    }

    return res.redirect(`/posts/${req.params.id}`);
  } catch (error) {
    await removeUploads([uploads.cover, ...uploads.photos].map((image) => image?.publicId));

    throw error;
  }
}

async function deletePost(req, res) {
  const existingPost = await Post.getPostById(req.params.id);

  if (!existingPost) {
    const error = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  await Post.deletePost(req.params.id);
  clearEditorTokenCookie(req, res, req.params.id);

  await removeUploads([existingPost, ...(existingPost.images || [])]
    .map((image) => image.imagePublicId));

  if (requestExpectsJson(req)) {
    return res.status(200).json({
      id: Number(req.params.id),
      success: true,
    });
  }

  return res.redirect('/posts');
}

async function listDestinationsApi(req, res) {
  const destinations = await Post.getMapDestinations();

  res.json({
    destinations: destinations.map((destination) => ({
      ...destination,
      imageUrl: resolveImageUrl(destination.imagePath),
      url: `/posts/${destination.id}`,
    })),
  });
}

async function geocodeApi(req, res) {
  const name = sanitizePlainText(req.query.q, 120);

  if (name.length < 2) {
    return res.status(400).json({ error: 'Enter a place name to search for.' });
  }

  try {
    return res.json({ places: await findPlaces(name) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message });
  }
}

module.exports = {
  geocodeApi,
  renderListingPage,
  renderPostForm,
  listPosts,
  searchPosts,
  showPost,
  createPost,
  renderEditForm,
  updatePost,
  deletePost,
  listDestinationsApi,
};
