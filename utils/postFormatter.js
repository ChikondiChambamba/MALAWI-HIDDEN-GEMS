const { sanitizePlainText, sanitizeRichText, stripMarkup } = require('./text');

// The posts.content column is MySQL TEXT, which holds 65,535 bytes.
const MAX_CONTENT_BYTES = 65535;

function normalizeTagSlugs(value) {
  const rawValues = Array.isArray(value)
    ? value
    : (typeof value === 'undefined' || value === null ? [] : [value]);

  return [...new Set(
    rawValues
      .map((entry) => sanitizePlainText(entry?.slug ?? entry, 120).toLowerCase())
      .filter(Boolean)
  )];
}

function chooseValue(primaryValue, fallbackValue = '') {
  return typeof primaryValue === 'string' ? primaryValue : fallbackValue;
}

function normalizeCoordinate(value, fallbackValue = null) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value !== 'string') {
    return fallbackValue;
  }

  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return null;
  }

  const parsedValue = Number.parseFloat(trimmedValue);
  return Number.isFinite(parsedValue) ? parsedValue : fallbackValue;
}

function buildPostFormData(source = {}, file = null, fallback = {}) {
  const title = chooseValue(source.title, fallback.title);
  const authorName = chooseValue(source.authorName, fallback.authorName);
  const location = chooseValue(source.location, fallback.location);
  const content = chooseValue(source.content, fallback.content);

  return {
    title: sanitizePlainText(title, 255),
    authorName: sanitizePlainText(authorName, 120) || 'Anonymous traveler',
    location: sanitizePlainText(location, 120),
    latitude: normalizeCoordinate(source.latitude, fallback.latitude ?? null),
    longitude: normalizeCoordinate(source.longitude, fallback.longitude ?? null),
    content: sanitizeRichText(content),
    imagePath: source.imagePath || fallback.imagePath || 'default.jpg',
    tagSlugs: normalizeTagSlugs(source.tagSlugs || source.tags || fallback.tagSlugs || []),
    imageFile: file || null,
  };
}

function validatePostPayload(post) {
  if (!post.title || !post.content) {
    return {
      isValid: false,
      message: 'Title and story content are required.',
    };
  }

  if (Buffer.byteLength(post.content) > MAX_CONTENT_BYTES) {
    return {
      isValid: false,
      message: 'Your story is too long. Please shorten it and try again.',
    };
  }

  const hasLatitude = typeof post.latitude === 'number';
  const hasLongitude = typeof post.longitude === 'number';

  if (hasLatitude !== hasLongitude) {
    return {
      isValid: false,
      message: 'Please provide both latitude and longitude for the map preview, or leave both blank.',
    };
  }

  if (hasLatitude && (post.latitude < -90 || post.latitude > 90 || post.longitude < -180 || post.longitude > 180)) {
    return {
      isValid: false,
      message: 'Latitude must be between -90 and 90, and longitude must be between -180 and 180.',
    };
  }

  return {
    isValid: true,
    message: '',
  };
}

function buildExcerpt(content = '', maxLength = 150) {
  const normalized = stripMarkup(content).replace(/\s+/g, ' ').trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trim()}...`;
}

function formatPostContent(content = '') {
  const sanitizedContent = sanitizeRichText(content);

  if (!sanitizedContent) {
    return '';
  }

  if (/<\/?(p|ul|li|br)\b/i.test(sanitizedContent)) {
    return sanitizedContent;
  }

  return sanitizedContent
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function calculateReadTime(content = '') {
  const plainText = stripMarkup(content).replace(/\s+/g, ' ').trim();
  const words = plainText ? plainText.split(' ').length : 0;
  const minutes = Math.max(1, Math.ceil(words / 200));

  return `${minutes} min read`;
}

function resolveImageUrl(imagePath = '') {
  if (!imagePath || imagePath === 'default.jpg') {
    return '/images/default.jpg';
  }

  if (/^https?:\/\//i.test(imagePath)) {
    return imagePath;
  }

  return imagePath.startsWith('/images/')
    ? imagePath
    : `/images/${imagePath.replace(/^\/+/, '')}`;
}

module.exports = {
  buildPostFormData,
  validatePostPayload,
  buildExcerpt,
  formatPostContent,
  calculateReadTime,
  resolveImageUrl,
};
