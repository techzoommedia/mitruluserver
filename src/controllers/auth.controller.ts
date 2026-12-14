import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { IS_PRODUCTION, JWT_SECRET } from '../config/env';
import UserModel from '../models/user.model';
import PostModel from '../models/post.model';
import { AuthenticatedRequest, isAuthorizedAdminEmail } from '../middleware/auth.middleware';

export class AuthController {
  async getMe(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const authHeader = req.headers.authorization;
      let token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

      if (!token && req.headers.cookie) {
        const match = req.headers.cookie.match(/(?:^|;\s*)mitrulu_token=([^;]+)/);
        if (match) {
          token = decodeURIComponent(match[1]);
        }
      }

      if (!token) {
        res.status(401).json({ authenticated: false, error: 'No token provided' });
        return;
      }

      const decoded: any = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
      const userId = decoded.userId || decoded.id || decoded._id;

      if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) {
        res.status(401).json({ authenticated: false, error: 'Invalid token payload' });
        return;
      }

      const [user, postsCount]: [any, number] = await Promise.all([
        UserModel.findById(userId)
          .select('name teluguName email handle mitraId avatar bio teluguBio role isVerified followers following coins earnedCoins isCallActive gender profession callLanguage callRating callRatingCount callRateCoins moderationStatus scheduledDeletionAt')
          .lean(),
        PostModel.countDocuments({ author: userId }),
      ]);

      if (!user) {
        res.status(404).json({ authenticated: false, error: 'User not found' });
        return;
      }

      if (user.moderationStatus === 'banned') {
        res.status(403).json({ authenticated: false, error: 'Account suspended' });
        return;
      }

      const isAdminEmail = isAuthorizedAdminEmail(user.email);

      res.json({
        authenticated: true,
        user: {
          id: String(user._id),
          _id: String(user._id),
          name: user.name,
          teluguName: user.teluguName,
          email: user.email,
          handle: user.handle || user.mitraId,
          mitraId: user.mitraId,
          avatar: user.avatar || '',
          bio: user.bio || user.teluguBio || '',
          role: isAdminEmail ? 'admin' : user.role === 'author' ? 'author' : 'user',
          isAdmin: isAdminEmail,
          isVerified: Boolean(user.isVerified),
          followersCount: Array.isArray(user.followers) ? user.followers.length : 0,
          followingCount: Array.isArray(user.following) ? user.following.length : 0,
          postsCount,
          coins: user.coins ?? 0,
          earnedCoins: user.earnedCoins ?? 0,
          isCallActive: Boolean(user.isCallActive),
          gender: user.gender,
          profession: user.profession,
          callLanguage: user.callLanguage,
          callRating: user.callRating ?? 5.0,
          callRatingCount: user.callRatingCount ?? 0,
          callRateCoins: user.callRateCoins ?? 500,
        },
      });
    } catch (error: any) {
      res.status(401).json({ authenticated: false, error: error.message || 'Token verification failed' });
    }
  }

  private async proxyWebAuth(req: Request, res: Response, pathname: string, fallbackError: string): Promise<void> {
    const webBase = (process.env.NEXTAUTH_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const doFetch = async (url: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        return await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(req.headers['x-mitrulu-client'] ? { 'x-mitrulu-client': String(req.headers['x-mitrulu-client']) } : {}),
          },
          body: JSON.stringify(req.body),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const nextRes = await doFetch(`${webBase}${pathname}`);
      const data = await nextRes.json();
      res.status(nextRes.status).json(data);
    } catch {
      if (IS_PRODUCTION && !webBase.includes('mitrulu.in')) {
        try {
          const liveRes = await doFetch(`https://www.mitrulu.in${pathname}`);
          const liveData = await liveRes.json();
          res.status(liveRes.status).json(liveData);
          return;
        } catch {}
      }
      res.status(502).json({ error: fallbackError });
    }
  }

  async sendOtp(req: Request, res: Response): Promise<void> {
    await this.proxyWebAuth(req, res, '/api/auth/send-otp', 'Failed to send OTP');
  }

  async verifyOtp(req: Request, res: Response): Promise<void> {
    await this.proxyWebAuth(req, res, '/api/auth/verify-otp', 'Failed to verify OTP');
  }
}

export const authController = new AuthController();
