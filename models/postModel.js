const crypto = require('crypto');

const { prisma } = require('../config/prisma');
const { decodeEntities } = require('../utils/text');

const POSTS_INCLUDE = {
  postTags: {
    include: {
      tag: true,
    },
  },
};

// Only the single-story view needs the photo gallery; listings use the cover.
const POST_DETAIL_INCLUDE = {
  ...POSTS_INCLUDE,
  images: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  },
};

function mapImage(image) {
  return {
    id: image.id,
    imagePath: image.imagePath,
    imagePublicId: image.imagePublicId,
    position: image.position,
  };
}

function buildImageWrites(images = [], startPosition = 0) {
  return images.map((image, index) => ({
    imagePath: image.url,
    imagePublicId: image.publicId || null,
    position: startPosition + index,
  }));
}

function mapTag(tag) {
  return {
    id: tag.id,
    name: decodeEntities(tag.name),
    slug: tag.slug,
  };
}

function mapPost(post) {
  if (!post) {
    return null;
  }

  const tags = (post.postTags || [])
    .map((postTag) => mapTag(postTag.tag))
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    id: post.id,
    title: decodeEntities(post.title),
    authorName: decodeEntities(post.authorName),
    location: post.location ? decodeEntities(post.location) : post.location,
    latitude: post.latitude,
    longitude: post.longitude,
    imagePath: post.imagePath,
    imagePublicId: post.imagePublicId,
    content: post.content,
    featured: post.featured,
    featuredUntil: post.featuredUntil,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    tags,
    images: (post.images || []).map(mapImage),
  };
}

function buildWhereClause(filters = {}) {
  const conditions = [];

  if (filters.searchQuery) {
    conditions.push({
      OR: [
        {
          title: {
            contains: filters.searchQuery,
          },
        },
        {
          content: {
            contains: filters.searchQuery,
          },
        },
        {
          location: {
            contains: filters.searchQuery,
          },
        },
      ],
    });
  }

  if (filters.tagSlug) {
    conditions.push({
      postTags: {
        some: {
          tag: {
            slug: filters.tagSlug,
          },
        },
      },
    });
  }

  if (filters.onlyFeatured) {
    conditions.push({
      featured: true,
    });
    conditions.push({
      OR: [
        {
          featuredUntil: null,
        },
        {
          featuredUntil: {
            gte: new Date(),
          },
        },
      ],
    });
  }

  if (!conditions.length) {
    return {};
  }

  if (conditions.length === 1) {
    return conditions[0];
  }

  return {
    AND: conditions,
  };
}

async function getTagsBySlugs(tagSlugs = []) {
  if (!tagSlugs.length) {
    return [];
  }

  return prisma.tag.findMany({
    where: {
      slug: {
        in: tagSlugs,
      },
    },
    orderBy: {
      name: 'asc',
    },
  });
}

function buildTagWrites(tags) {
  return tags.map((tag) => ({
    tag: {
      connect: {
        id: tag.id,
      },
    },
  }));
}

async function getPostById(id) {
  const post = await prisma.post.findUnique({
    where: {
      id: Number(id),
    },
    include: POST_DETAIL_INCLUDE,
  });

  return mapPost(post);
}

async function getPosts(options = {}) {
  const pageSize = Math.max(1, Number.parseInt(options.pageSize, 10) || 10);
  const where = buildWhereClause(options);
  const totalPosts = await prisma.post.count({ where });
  const totalPages = Math.max(1, Math.ceil(totalPosts / pageSize));
  // A page past the end shows the last one, not an empty list.
  const page = Math.min(Math.max(1, Number.parseInt(options.page, 10) || 1), totalPages);
  const posts = await prisma.post.findMany({
    where,
    include: POSTS_INCLUDE,
    // The id breaks ties so a story never shows on two pages.
    orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });

  return {
    posts: posts.map(mapPost),
    totalPosts,
    currentPage: page,
    pageSize,
    totalPages,
  };
}

async function ping() {
  await prisma.$queryRaw`SELECT 1`;
}

async function getSitemapEntries() {
  return prisma.post.findMany({
    select: { id: true, updatedAt: true },
    orderBy: { id: 'desc' },
    take: 45000,
  });
}

async function getAllTags() {
  const tags = await prisma.tag.findMany({
    orderBy: {
      name: 'asc',
    },
  });

  return tags.map(mapTag);
}

async function createPost(post) {
  const editorToken = crypto.randomBytes(32).toString('hex');
  const tags = await getTagsBySlugs(post.tagSlugs);
  const createdPost = await prisma.post.create({
    data: {
      title: post.title,
      authorName: post.authorName,
      location: post.location || null,
      latitude: typeof post.latitude === 'number' ? post.latitude : null,
      longitude: typeof post.longitude === 'number' ? post.longitude : null,
      imagePath: post.imagePath,
      imagePublicId: post.imagePublicId || null,
      editorToken,
      content: post.content,
      postTags: tags.length
        ? {
            create: buildTagWrites(tags),
          }
        : undefined,
      images: post.photos?.length
        ? {
            create: buildImageWrites(post.photos),
          }
        : undefined,
    },
  });

  return {
    id: createdPost.id,
    editorToken,
  };
}

async function updatePost(id, post) {
  const tags = await getTagsBySlugs(post.tagSlugs);

  await prisma.post.update({
    where: {
      id: Number(id),
    },
    data: {
      title: post.title,
      authorName: post.authorName,
      location: post.location || null,
      latitude: typeof post.latitude === 'number' ? post.latitude : null,
      longitude: typeof post.longitude === 'number' ? post.longitude : null,
      imagePath: post.imagePath,
      imagePublicId: post.imagePublicId || null,
      content: post.content,
      postTags: {
        deleteMany: {},
        ...(tags.length
          ? {
              create: buildTagWrites(tags),
            }
          : {}),
      },
      images: {
        // Nested deleteMany only ever touches photos belonging to this post.
        deleteMany: { id: { in: post.removePhotoIds || [] } },
        create: buildImageWrites(post.photos, post.nextPhotoPosition || 0),
      },
    },
  });
}

async function deletePost(id) {
  await prisma.post.delete({
    where: {
      id: Number(id),
    },
  });
}

async function validateEditorToken(id, editorToken) {
  const post = await prisma.post.findFirst({
    where: {
      id: Number(id),
      editorToken,
    },
    select: {
      id: true,
    },
  });

  return Boolean(post);
}

async function searchPosts(searchQuery, options = {}) {
  return getPosts({
    ...options,
    searchQuery,
  });
}

async function getFeaturedPost() {
  await prisma.post.updateMany({
    where: {
      featured: true,
      featuredUntil: {
        lt: new Date(),
      },
    },
    data: {
      featured: false,
      featuredUntil: null,
    },
  });

  const post = await prisma.post.findFirst({
    where: {
      featured: true,
      OR: [
        {
          featuredUntil: null,
        },
        {
          featuredUntil: {
            gte: new Date(),
          },
        },
      ],
    },
    include: POSTS_INCLUDE,
    orderBy: [
      {
        featuredUntil: 'desc',
      },
      {
        updatedAt: 'desc',
      },
    ],
  });

  return mapPost(post);
}

async function featurePost(id) {
  await prisma.$transaction([
    prisma.post.updateMany({
      where: {
        featured: true,
      },
      data: {
        featured: false,
        featuredUntil: null,
      },
    }),
    prisma.post.update({
      where: {
        id: Number(id),
      },
      data: {
        featured: true,
        featuredUntil: new Date(Date.now() + (7 * 24 * 60 * 60 * 1000)),
      },
    }),
  ]);
}

async function getMapDestinations() {
  const posts = await prisma.post.findMany({
    where: {
      latitude: {
        not: null,
      },
      longitude: {
        not: null,
      },
    },
    include: POSTS_INCLUDE,
    orderBy: [
      {
        featured: 'desc',
      },
      {
        createdAt: 'desc',
      },
    ],
    take: 40,
  });

  return posts.map((post) => {
    const mappedPost = mapPost(post);

    return {
      id: mappedPost.id,
      title: mappedPost.title,
      location: mappedPost.location,
      latitude: mappedPost.latitude,
      longitude: mappedPost.longitude,
      imagePath: mappedPost.imagePath,
      tags: mappedPost.tags,
      featured: mappedPost.featured,
    };
  });
}

module.exports = {
  getSitemapEntries,
  ping,
  getAllTags,
  getPostById,
  getPosts,
  createPost,
  updatePost,
  deletePost,
  validateEditorToken,
  searchPosts,
  getFeaturedPost,
  featurePost,
  getMapDestinations,
};
