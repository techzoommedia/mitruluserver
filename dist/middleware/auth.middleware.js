"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractCookieValue = extractCookieValue;
exports.extractAuthToken = extractAuthToken;
exports.verifyAuthToken = verifyAuthToken;
exports.optionalAuth = optionalAuth;
exports.requireAuth = requireAuth;
exports.requireWalletVerifyAuth = requireWalletVerifyAuth;
exports.isAuthorizedAdminEmail = isAuthorizedAdminEmail;
exports.requireAdmin = requireAdmin;
exports.constantTimeEqual = constantTimeEqual;
exports.requireInternalSecret = requireInternalSecret;
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const env_1 = require("../config/env");
const user_model_1 = __importDefault(require("../models/user.model"));
function safeDecodeToken(raw) {
    try {
        return decodeURIComponent(raw);
    }
    catch {
        return raw;
    }
}
function extractCookieValue(cookieHeader, name) {
    if (!cookieHeader)
        return null;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
    return match ? safeDecodeToken(match[1]) : null;
}
/** Extract JWT from Authorization Bearer header or mitrulu_token cookie. */
function extractAuthToken(req) {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (bearerToken)
        return bearerToken;
    return extractCookieValue(req.headers.cookie, 'mitrulu_token');
}
/** Verify HS256 JWT and return decoded payload, or null when invalid/expired. */
function verifyAuthToken(token) {
    if (!env_1.JWT_SECRET || !token)
        return null;
    try {
        return jsonwebtoken_1.default.verify(token, env_1.JWT_SECRET, { algorithms: ['HS256'] });
    }
    catch {
        return null;
    }
}
function extractVerifiedUserId(decoded) {
    return String(decoded?.userId || decoded?.id || decoded?._id || '').trim();
}
function optionalAuth(req, _res, next) {
    try {
        const token = extractAuthToken(req);
        if (token) {
            const decoded = verifyAuthToken(token);
            const uid = decoded ? extractVerifiedUserId(decoded) : '';
            if (decoded && uid && !decoded.purpose) {
                req.user = decoded;
                req.userId = uid;
            }
        }
        next();
    }
    catch {
        next();
    }
}
function requireAuth(req, res, next) {
    try {
        const token = extractAuthToken(req);
        if (!token) {
            res.status(401).json({ error: 'దయచేసి లాగిన్ అవ్వండి (Authentication required)' });
            return;
        }
        const decoded = verifyAuthToken(token);
        const uid = decoded ? extractVerifiedUserId(decoded) : '';
        if (!decoded || !uid || decoded.purpose) {
            res.status(401).json({ error: 'సెషన్ ముగిసింది (Invalid or expired token)' });
            return;
        }
        req.user = decoded;
        req.userId = uid;
        next();
    }
    catch {
        res.status(401).json({ error: 'ధృవీకరణ విఫలమైంది (Authentication failed)' });
    }
}
function requireWalletVerifyAuth(req, res, next) {
    try {
        const token = extractAuthToken(req);
        if (!token) {
            res.status(401).json({ error: 'దయచేసి లాగిన్ అవ్వండి (Authentication required)' });
            return;
        }
        const decoded = verifyAuthToken(token);
        const uid = decoded ? extractVerifiedUserId(decoded) : '';
        if (!decoded || !uid) {
            res.status(401).json({ error: 'సెషన్ ముగిసింది (Invalid or expired token)' });
            return;
        }
        if (decoded.purpose && decoded.purpose !== 'razorpay_checkout') {
            res.status(401).json({ error: 'Invalid token scope' });
            return;
        }
        if (decoded.purpose === 'razorpay_checkout') {
            if (!decoded.orderId) {
                res.status(401).json({ error: 'Invalid checkout token' });
                return;
            }
            req.checkoutOrderId = String(decoded.orderId);
        }
        req.user = decoded;
        req.userId = uid;
        next();
    }
    catch {
        res.status(401).json({ error: 'ధృవీకరణ విఫలమైంది (Authentication failed)' });
    }
}
function isAuthorizedAdminEmail(email) {
    if (!email || !env_1.ADMIN_EMAIL)
        return false;
    return email.toLowerCase().trim() === env_1.ADMIN_EMAIL;
}
async function requireAdmin(req, res, next) {
    try {
        if (!req.userId) {
            res.status(401).json({ success: false, error: 'Authentication required' });
            return;
        }
        const user = await user_model_1.default.findById(req.userId)
            .select('email role isAdmin moderationStatus')
            .lean();
        if (!user || user.moderationStatus === 'banned') {
            res.status(403).json({ success: false, error: 'Access denied: Account not authorized' });
            return;
        }
        const isSuperAdmin = isAuthorizedAdminEmail(user.email);
        const hasAdminRole = Boolean(user.isAdmin === true && user.role === 'admin');
        if (!isSuperAdmin && !hasAdminRole) {
            res.status(403).json({ success: false, error: 'Access denied: Administrator privileges required' });
            return;
        }
        // Optional elevated admin session check if a passkey session cookie or header is used alongside user auth
        const adminCookie = extractCookieValue(req.headers.cookie, 'mitrulu_admin_session');
        if (adminCookie) {
            const adminPayload = verifyAuthToken(adminCookie);
            if (adminPayload && adminPayload.adminVerified === true && String(adminPayload.userId) !== String(req.userId)) {
                res.status(403).json({ success: false, error: 'Admin session mismatch' });
                return;
            }
        }
        req.isAdmin = true;
        next();
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Admin authorization failed' });
    }
}
function constantTimeEqual(a, b) {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length)
        return false;
    return crypto_1.default.timingSafeEqual(bufA, bufB);
}
function requireInternalSecret(req, res, next) {
    if (!env_1.INTERNAL_API_SECRET) {
        res.status(503).json({ success: false, error: 'Internal API secret is not configured' });
        return;
    }
    const supplied = req.headers['x-internal-secret'];
    if (typeof supplied !== 'string' || !supplied || !constantTimeEqual(supplied, env_1.INTERNAL_API_SECRET)) {
        res.status(401).json({ success: false, error: 'Unauthorized internal request' });
        return;
    }
    next();
}
