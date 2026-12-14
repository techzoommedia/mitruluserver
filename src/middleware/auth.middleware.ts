import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ADMIN_EMAIL, INTERNAL_API_SECRET, JWT_SECRET } from '../config/env';
import UserModel from '../models/user.model';

export interface AuthenticatedRequest extends Request {
  userId?: string;
  user?: any;
  isAdmin?: boolean;
  checkoutOrderId?: string;
}

function safeDecodeToken(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function extractCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
  return match ? safeDecodeToken(match[1]) : null;
}

/** Extract JWT from Authorization Bearer header or mitrulu_token cookie. */
export function extractAuthToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (bearerToken) return bearerToken;

  return extractCookieValue(req.headers.cookie, 'mitrulu_token');
}

/** Verify HS256 JWT and return decoded payload, or null when invalid/expired. */
export function verifyAuthToken(token: string): any | null {
  if (!JWT_SECRET || !token) return null;
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

function extractVerifiedUserId(decoded: any): string {
  return String(decoded?.userId || decoded?.id || decoded?._id || '').trim();
}

export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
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
  } catch {
    next();
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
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
  } catch {
    res.status(401).json({ error: 'ధృవీకరణ విఫలమైంది (Authentication failed)' });
  }
}

export function requireWalletVerifyAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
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
  } catch {
    res.status(401).json({ error: 'ధృవీకరణ విఫలమైంది (Authentication failed)' });
  }
}

export function isAuthorizedAdminEmail(email?: string | null): boolean {
  if (!email || !ADMIN_EMAIL) return false;
  return email.toLowerCase().trim() === ADMIN_EMAIL;
}

export async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({ success: false, error: 'Authentication required' });
      return;
    }

    const user: any = await UserModel.findById(req.userId)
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
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Admin authorization failed' });
  }
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireInternalSecret(req: Request, res: Response, next: NextFunction): void {
  if (!INTERNAL_API_SECRET) {
    res.status(503).json({ success: false, error: 'Internal API secret is not configured' });
    return;
  }

  const supplied = req.headers['x-internal-secret'];
  if (typeof supplied !== 'string' || !supplied || !constantTimeEqual(supplied, INTERNAL_API_SECRET)) {
    res.status(401).json({ success: false, error: 'Unauthorized internal request' });
    return;
  }

  next();
}
