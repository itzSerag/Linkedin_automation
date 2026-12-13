import { withStage } from './logger.js';
import { v2 as cloudinary } from 'cloudinary';
import { loadEnv } from '../config.js';
import fs from 'fs';
import path from 'path';
import { rootDir } from '../config.js';

function getCloudinaryClient() {
  const env = loadEnv();
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    return null;
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME.trim(),
    api_key: env.CLOUDINARY_API_KEY.trim(),
    api_secret: env.CLOUDINARY_API_SECRET.trim(),
    secure: true
  });
  return cloudinary;
}

function saveLocalFallback(buffer, fileName, reason = '') {
  const mediaDir = path.join(rootDir, 'src', 'public', 'media');
  if (!fs.existsSync(mediaDir)) {
    fs.mkdirSync(mediaDir, { recursive: true });
  }
  const safeName = `${fileName}_${Date.now()}.png`;
  const localFilePath = path.join(mediaDir, safeName);
  fs.writeFileSync(localFilePath, buffer);
  const env = loadEnv();
  const localUrl = `${env.APP_URL || 'http://localhost:3000'}/media/${safeName}`;
  return {
    success: true,
    url: localUrl,
    secure_url: localUrl,
    public_id: `local_${safeName}`,
    isLocal: true,
    message: reason ? `Saved locally (${reason})` : 'Saved locally'
  };
}

async function uploadImageToCloudinaryInternal(buffer, fileName = 'linkedin_post', { requireRemote = false } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('A non-empty image buffer is required for Cloudinary upload.');
  }

  const client = getCloudinaryClient();
  if (!client) {
    if (requireRemote) {
      throw new Error('Cloudinary is required to send a visual to LinkedIn approval.');
    }
    return saveLocalFallback(buffer, fileName, 'Cloudinary keys not set');
  }

  return new Promise((resolve, reject) => {
    try {
      const uploadStream = client.uploader.upload_stream(
        {
          timeout: 20000,
          folder: 'linkedin_posts',
          public_id: fileName + '_' + Date.now(),
          resource_type: 'image'
        },
        (error, result) => {
          if (error) {
            if (requireRemote) {
              reject(new Error('Cloudinary upload failed: ' + (error.message || 'unknown error')));
              return;
            }
            console.warn('[Cloudinary] Upload failed:', error.message || error, '-> using local image fallback');
            resolve(saveLocalFallback(buffer, fileName, error.message || 'Cloudinary error'));
            return;
          }

          if (!result?.secure_url) {
            if (requireRemote) {
              reject(new Error('Cloudinary did not return a public HTTPS image URL.'));
              return;
            }
            resolve(saveLocalFallback(buffer, fileName, 'Cloudinary returned no secure URL'));
            return;
          }

          resolve({
            success: true,
            url: result.url,
            secure_url: result.secure_url,
            public_id: result.public_id,
            width: result.width,
            height: result.height,
            format: result.format,
            isLocal: false
          });
        }
      );
      uploadStream.end(buffer);
    } catch (error) {
      if (requireRemote) {
        reject(new Error('Cloudinary upload failed: ' + (error.message || 'unknown error')));
        return;
      }
      console.warn('[Cloudinary] Exception:', error.message || error, '-> using local image fallback');
      resolve(saveLocalFallback(buffer, fileName, error.message || 'Cloudinary error'));
    }
  });
}

export async function testCloudinaryConnection() {
  const client = getCloudinaryClient();
  if (!client) {
    return { success: false, message: 'Cloudinary credentials are not configured in Settings' };
  }
  try {
    const result = await client.api.ping();
    return { success: true, message: 'Cloudinary connected successfully!', result };
  } catch (error) {
    return { success: false, message: error.message || 'Failed to connect to Cloudinary (check Cloud Name)' };
  }
}

export async function uploadImageToCloudinary(...args) {
  return withStage('media.upload', () => uploadImageToCloudinaryInternal(...args));
}
