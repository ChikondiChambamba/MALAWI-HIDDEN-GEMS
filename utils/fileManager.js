const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');

const env = require('../config/env');
const { cloudinary } = require('../config/cloudinary');

const LOCAL_UPLOAD_DIR = path.join(__dirname, '..', 'public', 'images', 'uploads');
const LOCAL_PREFIX = 'local:';
// Stops a tiny file that unpacks into a gigantic image from exhausting memory.
const MAX_INPUT_PIXELS = 100 * 1000 * 1000;

// Development fallback so stories with photos work without a Cloudinary account.
// Not used in production: most hosts wipe the local disk on every deploy.
async function saveLocally(buffer) {
  const fileName = `local-${crypto.randomUUID()}.jpg`;

  await fs.mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(LOCAL_UPLOAD_DIR, fileName), buffer);

  return {
    url: `/images/uploads/${fileName}`,
    publicId: `${LOCAL_PREFIX}${fileName}`,
  };
}

async function uploadImageIfProvided(file) {
  if (!file) {
    return null;
  }

  if (!env.hasCloudinaryConfig && env.nodeEnv === 'production') {
    const error = new Error('Cloudinary environment variables are missing. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to continue.');
    error.statusCode = 500;
    throw error;
  }

  const transformedBuffer = await sharp(file.buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({
      width: 1200,
      withoutEnlargement: true,
    })
    .jpeg({ quality: 80 })
    .toBuffer()
    .catch(() => {
      const error = new Error('One of the photos could not be read. Please choose a different image.');
      error.statusCode = 400;
      throw error;
    });

  if (!env.hasCloudinaryConfig) {
    return saveLocally(transformedBuffer);
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      folder: env.cloudinaryFolder,
      resource_type: 'image',
      format: 'jpg',
    }, (error, result) => {
      if (error) {
        reject(error);
        return;
      }

      resolve({
        url: result.secure_url,
        publicId: result.public_id,
      });
    });

    stream.end(transformedBuffer);
  });
}

async function removeImageIfManagedUpload(publicId) {
  if (!publicId) {
    return;
  }

  if (publicId.startsWith(LOCAL_PREFIX)) {
    const fileName = path.basename(publicId.slice(LOCAL_PREFIX.length));
    await fs.unlink(path.join(LOCAL_UPLOAD_DIR, fileName)).catch((error) => {
      console.warn(`Could not remove local image ${fileName}:`, error.message);
    });
    return;
  }

  if (!env.hasCloudinaryConfig) {
    return;
  }

  // Image cleanup is best effort: the post itself has already been saved or
  // removed, so a Cloudinary hiccup must not turn into a 500 for the user.
  try {
    await cloudinary.uploader.destroy(publicId, {
      invalidate: true,
      resource_type: 'image',
    });
  } catch (error) {
    console.warn(`Could not remove Cloudinary image ${publicId}:`, error.message);
  }
}

module.exports = {
  uploadImageIfProvided,
  removeImageIfManagedUpload,
};
