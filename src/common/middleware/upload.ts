import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from './errorHandler.js';

// Ensure upload directory exists
const uploadDir = path.resolve('uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const ALLOWED_FOLDERS = new Set([
  '',
  'assets',
  'avatars',
  'blogs',
  'books',
  'courses',
  'ebooks',
  'media',
  'products',
  'schools',
  'support',
  'temp',
]);

function resolveSafeFolder(rawFolder: unknown): string {
  const folder = typeof rawFolder === 'string' ? rawFolder.trim().toLowerCase() : '';
  if (!ALLOWED_FOLDERS.has(folder)) {
    throw new AppError('Invalid upload folder', 400);
  }
  const targetDir = path.resolve(uploadDir, folder);
  if (targetDir !== uploadDir && !targetDir.startsWith(uploadDir + path.sep)) {
    throw new AppError('Invalid upload path', 400);
  }
  return targetDir;
}

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const targetDir = resolveSafeFolder(req.query.folder);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      cb(null, targetDir);
    } catch (err) {
      cb(err as Error, uploadDir);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const filename = `${uuidv4()}${ext}`;
    cb(null, filename);
  },
});

const ALLOWED_EXT_REGEX = /^\.(jpe?g|png|gif|webp|mp4|mov|avi|mkv|m4a|mp3|wav|aac|ogg|webm|pdf)$/;
const ALLOWED_MIME_REGEX = /^(image\/(jpeg|jpg|png|gif|webp)|video\/(mp4|quicktime|x-msvideo|x-matroska|webm)|audio\/(mpeg|mp4|x-m4a|wav|aac|ogg|webm)|application\/pdf)$/;

const fileFilter = (_req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (ALLOWED_EXT_REGEX.test(ext) && ALLOWED_MIME_REGEX.test(mime)) {
    return cb(null, true);
  }
  cb(new Error('Only images, audio, video, and PDF files are allowed'));
};


export const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200MB limit for admin/video assets
  fileFilter,
});

export const uploadAvatar = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit for user avatars
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (/^\.(jpe?g|png|gif|webp)$/.test(ext) && /^image\/(jpeg|jpg|png|gif|webp)$/.test(mime)) {
      return cb(null, true);
    }
    cb(new Error('Only image files (jpg, png, gif, webp) are allowed for avatars'));
  },
});
