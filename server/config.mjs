import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The product name lives here and nowhere else (pages read it from /api/config).
export const PRODUCT = process.env.NV_PRODUCT || 'NFTVERSE';
export const VERSION = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
export const PORT = Number(process.env.PORT || 5920);
// Local only by default. A host machine sets HOST later (owner's decision, not now).
export const HOST = process.env.HOST || '127.0.0.1';
// API keys are never in the project folder: the owner puts them in this folder.
export const KEYS_DIR = process.env.KEYS_DIR || 'C:\\Users\\User\\keys\\nftverse';
export const DATA_DIR = process.env.NV_DATA || path.join(ROOT, '.data');
