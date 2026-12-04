export function validatePostText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Post text is required.');
  if (text.length > 3000) throw new Error('Keep the post within 3,000 characters before requesting approval.');
}

export function isPublicCloudinaryUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com' && !url.username && !url.password;
  } catch { return false; }
}
