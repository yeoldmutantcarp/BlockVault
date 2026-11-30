export const CATEGORIES = Object.freeze([
  'Add-ons',
  'Behaviour Packs',
  'Resource Packs',
  'Worlds & Maps',
  'Textures',
  'Skins',
  'Tools',
  'Other',
]);

export const PACKAGE_TYPES = Object.freeze(['mcpack', 'mcaddon', 'mcworld', 'zip']);

export function cleanText(value, maxLength, fieldName, options = {}) {
  if (typeof value !== 'string') throw new ValidationError(`${fieldName} is required.`);
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  if ((!options.allowEmpty && normalized.length === 0) || normalized.length > maxLength) {
    throw new ValidationError(`${fieldName} must be ${options.allowEmpty ? 'at most' : 'between 1 and'} ${maxLength} characters.`);
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(normalized)) {
    throw new ValidationError(`${fieldName} contains unsupported control characters.`);
  }
  return normalized;
}

export function validateUsername(value) {
  const username = cleanText(value, 24, 'Username');
  if (username.length < 3 || !/^[a-zA-Z0-9_]+$/.test(username)) {
    throw new ValidationError('Username must be 3–24 characters using letters, numbers, or underscores.');
  }
  return username;
}

export function validateEmail(value) {
  const email = cleanText(value, 254, 'Email').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError('Enter a valid email address.');
  }
  return email;
}

export function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128) {
    throw new ValidationError('Password must be between 12 and 128 characters.');
  }
  if (Buffer.byteLength(value, 'utf8') > 512) {
    throw new ValidationError('Password contains too many UTF-8 bytes.');
  }
  return value;
}

export function validateModInput(body) {
  const title = cleanText(body.title, 90, 'Title');
  if (title.length < 3) throw new ValidationError('Title must be at least 3 characters.');
  const description = cleanText(body.description, 5000, 'Description');
  if (description.length < 20) throw new ValidationError('Description must be at least 20 characters.');
  const category = cleanText(body.category, 40, 'Category');
  if (!CATEGORIES.includes(category)) throw new ValidationError('Choose a valid category.');
  const gameVersion = body.gameVersion === undefined || body.gameVersion === ''
    ? '' : cleanText(body.gameVersion, 60, 'Bedrock version');
  const packVersion = body.packVersion === undefined || body.packVersion === ''
    ? '' : cleanText(body.packVersion, 40, 'Pack version');
  return { title, description, category, gameVersion, packVersion };
}

export function validateReview(body) {
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ValidationError('Rating must be a whole number from 1 to 5.');
  }
  const review = body.body === undefined || body.body === ''
    ? '' : cleanText(body.body, 1200, 'Review', { allowEmpty: true });
  return { rating, body: review };
}

export function validateReport(body) {
  const allowedReasons = ['Malware or suspicious file', 'Copyright or permission concern', 'Inappropriate content', 'Misleading description', 'Broken or invalid package', 'Other'];
  const reason = cleanText(body.reason, 80, 'Report reason');
  if (!allowedReasons.includes(reason)) throw new ValidationError('Choose a valid report reason.');
  const details = body.details === undefined || body.details === ''
    ? '' : cleanText(body.details, 1500, 'Report details', { allowEmpty: true });
  return { reason, details };
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}
