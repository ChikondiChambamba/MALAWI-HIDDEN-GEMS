const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const mockEnv = { nodeEnv: 'development', hasCloudinaryConfig: false };
jest.mock('../config/env', () => mockEnv);

const { uploadImageIfProvided, removeImageIfManagedUpload } = require('../utils/fileManager');

describe('photo storage without Cloudinary', () => {
  let file;

  beforeAll(async () => {
    file = {
      buffer: await sharp({ create: { width: 20, height: 20, channels: 3, background: 'red' } }).png().toBuffer(),
    };
  });

  afterEach(() => {
    mockEnv.nodeEnv = 'development';
  });

  test('saves and removes the photo locally in development', async () => {
    const image = await uploadImageIfProvided(file);
    const savedPath = path.join(__dirname, '..', 'public', image.url);

    expect(fs.existsSync(savedPath)).toBe(true);
    await removeImageIfManagedUpload(image.publicId);
    expect(fs.existsSync(savedPath)).toBe(false);
  });

  test('still requires Cloudinary in production', async () => {
    mockEnv.nodeEnv = 'production';
    await expect(uploadImageIfProvided(file)).rejects.toThrow('Cloudinary');
  });

  test('reports an unreadable photo as a user error', async () => {
    await expect(uploadImageIfProvided({ buffer: Buffer.from('nope') })).rejects.toMatchObject({ statusCode: 400 });
  });
});
