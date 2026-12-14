"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALLOWED_ORIGINS = exports.INTERNAL_API_SECRET = exports.ADMIN_EMAIL = exports.ADMIN_EMAILS = exports.RAZORPAY_KEY_SECRET = exports.RAZORPAY_KEY_ID = exports.LIVEKIT_HTTP_URL = exports.LIVEKIT_API_SECRET = exports.LIVEKIT_API_KEY = exports.LIVEKIT_URL = exports.JWT_SECRET = exports.MONGO_URI = exports.IS_PRODUCTION = exports.PORT = void 0;
exports.isOriginAllowed = isOriginAllowed;
const dotenv_1 = __importDefault(require("dotenv"));
const path_1 = __importDefault(require("path"));
dotenv_1.default.config();
// Fallback for missing env vars (e.g. FIREBASE_* keys shared with mitruluweb locally)
dotenv_1.default.config({ path: path_1.default.resolve(__dirname, '../../../mitruluweb/.env') });
exports.PORT = Number(process.env.PORT) || 5001;
exports.IS_PRODUCTION = process.env.NODE_ENV === 'production';
exports.MONGO_URI = (process.env.MONGO_URI || '').trim();
exports.JWT_SECRET = (process.env.JWT_SECRET || '').trim();
exports.LIVEKIT_URL = (process.env.LIVEKIT_URL || '').trim();
exports.LIVEKIT_API_KEY = (process.env.LIVEKIT_API_KEY || '').trim();
exports.LIVEKIT_API_SECRET = (process.env.LIVEKIT_API_SECRET || '').trim();
exports.LIVEKIT_HTTP_URL = exports.LIVEKIT_URL
    ? exports.LIVEKIT_URL.replace('wss://', 'https://').replace('ws://', 'http://')
    : '';
exports.RAZORPAY_KEY_ID = (process.env.RAZORPAY_KEY_ID || '').trim();
exports.RAZORPAY_KEY_SECRET = (process.env.RAZORPAY_KEY_SECRET || '').trim();
exports.ADMIN_EMAILS = (process.env.ADMIN_EMAIL || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
exports.ADMIN_EMAIL = exports.ADMIN_EMAILS[0] || '';
exports.INTERNAL_API_SECRET = (process.env.INTERNAL_API_SECRET || '').trim();
exports.ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:3000,https://mitrulu.in,https://www.mitrulu.in,http://localhost:3001')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/i;
function isOriginAllowed(origin) {
    if (!origin)
        return true; // Mobile apps, native clients, server-to-server
    if (exports.ALLOWED_ORIGINS.includes(origin) || exports.ALLOWED_ORIGINS.includes('*')) {
        return true;
    }
    if (!exports.IS_PRODUCTION && LOCAL_DEV_ORIGIN_RE.test(origin)) {
        return true;
    }
    return false;
}
if (exports.IS_PRODUCTION) {
    const missing = [];
    if (!exports.MONGO_URI)
        missing.push('MONGO_URI');
    if (!exports.JWT_SECRET)
        missing.push('JWT_SECRET');
    if (!exports.LIVEKIT_API_KEY)
        missing.push('LIVEKIT_API_KEY');
    if (!exports.LIVEKIT_API_SECRET)
        missing.push('LIVEKIT_API_SECRET');
    if (!exports.LIVEKIT_URL)
        missing.push('LIVEKIT_URL');
    if (missing.length > 0) {
        throw new Error(`[Mitrulu Server] Missing required production environment variables: ${missing.join(', ')}`);
    }
}
