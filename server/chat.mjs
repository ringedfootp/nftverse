// Chat rules: length cap, rate limit, word filter. Mute is per viewer (in the page);
// reports are kept on the server for the owner to read.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { CHAT_MAX } from '../lib/world.mjs';

const WORDS = fs.readFileSync(path.join(ROOT, 'data', 'blocked-words.txt'), 'utf8')
  .split(/\r?\n/).map(s => s.trim().toLowerCase()).filter(s => s && !s.startsWith('#'));
// letters people swap in to dodge a filter
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
const squash = s => s.toLowerCase().replace(/[013457@$!]/g, c => LEET[c]).replace(/[^a-z]/g, '');

export function hasBlockedWord(text) {
  const flat = squash(text);
  return WORDS.some(w => flat.includes(w));
}

export function cleanText(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s.length > CHAT_MAX) s = s.slice(0, CHAT_MAX);
  // word filter: blank out each word that contains a blocked word
  s = s.split(' ').map(w => (WORDS.some(b => squash(w).includes(b)) ? '*'.repeat(Math.min(w.length, 6)) : w)).join(' ');
  return s;
}

// token bucket: 3 lines at once, then one every 2.5 seconds
export function makeBucket() { return { tokens: 3, at: Date.now() }; }
export function take(bucket, now = Date.now()) {
  bucket.tokens = Math.min(3, bucket.tokens + (now - bucket.at) / 2500);
  bucket.at = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}
