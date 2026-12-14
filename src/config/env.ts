import dotenv from 'dotenv';
import path from 'path';

dotenv.config();
// Fallback for missing env vars (e.g. FIREBASE_* keys shared with mitruluweb locally)
dotenv.config({ path: path.resolve(__dirname, '../../../mitruluweb/.env') });

export const PORT = Number(process.env.PORT) || 5001;
export const IS_PRODUCTION = process.env.NODE_ENV === 'production';

export const MONGO_URI = (process.env.MONGO_URI || '').trim();
export const JWT_SECRET = (process.env.JWT_SECRET || '').trim();

export const LIVEKIT_URL = (process.env.LIVEKIT_URL || '').trim();
export const LIVEKIT_API_KEY = (process.env.LIVEKIT_API_KEY || '').trim();
export const LIVEKIT_API_SECRET = (process.env.LIVEKIT_API_SECRET || '').trim();
export const LIVEKIT_HTTP_URL = LIVEKIT_URL
  ? LIVEKIT_URL.replace('wss://', 'https://').replace('ws://', 'http://')
  : '';

export const RAZORPAY_KEY_ID = (process.env.RAZORPAY_KEY_ID || '').trim();
export const RAZORPAY_KEY_SECRET = (process.env.RAZORPAY_KEY_SECRET || '').trim();

export const ADMIN_EMAILS = (process.env.ADMIN_EMAIL || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
export const ADMIN_EMAIL = ADMIN_EMAILS[0] || '';
export const INTERNAL_API_SECRET = (process.env.INTERNAL_API_SECRET || '').trim();

export const ALLOWED_ORIGINS = (
  process.env.CORS_ORIGIN || 'http://localhost:3000,https://mitrulu.in,https://www.mitrulu.in,http://localhost:3001'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const LOCAL_DEV_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/i;

export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return true; // Mobile apps, native clients, server-to-server
  if (ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGINS.includes('*')) {
    return true;
  }
  if (!IS_PRODUCTION && LOCAL_DEV_ORIGIN_RE.test(origin)) {
    return true;
  }
  return false;
}

if (IS_PRODUCTION) {
  const missing: string[] = [];
  if (!MONGO_URI) missing.push('MONGO_URI');
  if (!JWT_SECRET) missing.push('JWT_SECRET');
  if (!LIVEKIT_API_KEY) missing.push('LIVEKIT_API_KEY');
  if (!LIVEKIT_API_SECRET) missing.push('LIVEKIT_API_SECRET');
  if (!LIVEKIT_URL) missing.push('LIVEKIT_URL');
  if (missing.length > 0) {
    throw new Error(`[Mitrulu Server] Missing required production environment variables: ${missing.join(', ')}`);
  }
}
