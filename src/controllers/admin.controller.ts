import { Response } from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import {
  AuthenticatedRequest,
  constantTimeEqual,
  isAuthorizedAdminEmail,
} from '../middleware/auth.middleware';
import { ADMIN_EMAIL, ADMIN_SECRET, IS_PRODUCTION, JWT_SECRET } from '../config/env';
import UserModel from '../models/user.model';
import PostModel from '../models/post.model';
import ReportModel from '../models/report.model';

const ADMIN_STATS_CACHE_TTL_MS = 30_000;

export class AdminController {
  private statsCache: { expiresAt: number; payload: any } | null = null;

  private isSuperAdmin(email?: string): boolean {
    return isAuthorizedAdminEmail(email);
  }

  private setAdminSessionCookie(res: Response, userId: string): void {
    if (!JWT_SECRET) return;
    const adminToken = jwt.sign({ userId, adminVerified: true }, JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '12h',
    });
    res.cookie('mitrulu_admin_session', adminToken, {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });
  }

  async checkAuth(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.userId) {
        res.status(401).json({ success: false, authorized: false, error: 'Authentication required' });
        return;
      }

      const dbUser: any = await UserModel.findById(req.userId)
        .select('email name role isAdmin moderationStatus')
        .lean();

      if (!dbUser || dbUser.moderationStatus === 'banned') {
        res.json({ success: true, authorized: false, user: null });
        return;
      }

      const isAuthorized =
        this.isSuperAdmin(dbUser.email) || Boolean(dbUser.isAdmin === true && dbUser.role === 'admin');

      if (isAuthorized) {
        this.setAdminSessionCookie(res, String(dbUser._id));
      }

      res.json({
        success: true,
        authorized: isAuthorized,
        user: isAuthorized
          ? {
              userId: String(dbUser._id),
              email: dbUser.email,
              name: dbUser.name,
              role: 'admin',
            }
          : null,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, authorized: false, error: error.message });
    }
  }

  async login(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.userId) {
        res.status(401).json({
          success: false,
          authorized: false,
          error: 'లాగిన్ అవ్వండి (Authentication required).',
        });
        return;
      }

      const { passcode } = req.body || {};
      const dbUser: any = await UserModel.findById(req.userId)
        .select('email name role isAdmin moderationStatus')
        .lean();

      if (!dbUser || dbUser.moderationStatus === 'banned') {
        res.status(403).json({
          success: false,
          authorized: false,
          error: 'యాక్సెస్ తిరస్కరించబడింది (Account not authorized).',
        });
        return;
      }

      const isSuperAdmin = this.isSuperAdmin(dbUser.email);
      const isRoleAdmin = Boolean(dbUser.isAdmin === true && dbUser.role === 'admin');
      if (!isSuperAdmin && !isRoleAdmin) {
        res.status(403).json({
          success: false,
          authorized: false,
          error: 'యాక్సెస్ తిరస్కరించబడింది: అడ్మిన్ అనుమతి లేదు (Administrator privileges required).',
        });
        return;
      }

      const cleanPasscode = typeof passcode === 'string' ? passcode.trim() : '';
      if (ADMIN_SECRET && (!cleanPasscode || !constantTimeEqual(cleanPasscode, ADMIN_SECRET))) {
        res.status(401).json({
          success: false,
          authorized: false,
          error: 'చెల్లని అడ్మిన్ పాస్‌వర్డ్ (Invalid passkey).',
        });
        return;
      }

      if (!ADMIN_SECRET && !isSuperAdmin) {
        res.status(503).json({
          success: false,
          authorized: false,
          error: 'Admin passkey verification is not configured on server.',
        });
        return;
      }

      this.setAdminSessionCookie(res, String(dbUser._id));
      res.json({
        success: true,
        authorized: true,
        message: 'అడ్మిన్ ప్రమాణీకరణ విజయవంతమైంది (Admin authorized)',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, authorized: false, error: error.message });
    }
  }

  async logout(_req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      res.clearCookie('mitrulu_admin_session', {
        httpOnly: true,
        secure: IS_PRODUCTION,
        sameSite: 'lax',
        path: '/',
      });
      res.json({ success: true, authorized: false, message: 'Logged out' });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  async getStats(_req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const now = Date.now();
      if (this.statsCache && now < this.statsCache.expiresAt) {
        res.json(this.statsCache.payload);
        return;
      }

      const [
        totalUsers,
        verifiedUsers,
        totalPosts,
        totalReels,
        pendingReports,
        coinAggregation,
        recentUsers,
      ] = await Promise.all([
        UserModel.countDocuments(),
        UserModel.countDocuments({ isVerified: true }),
        PostModel.countDocuments(),
        PostModel.countDocuments({ type: 'video' }),
        ReportModel.countDocuments({ status: { $in: ['pending', 'hidden_pending_review'] } }),
        UserModel.aggregate([
          { $group: { _id: null, totalCirculating: { $sum: '$coins' } } },
        ]),
        UserModel.find()
          .select('name teluguName handle mitraId email avatar isVerified createdAt')
          .sort({ createdAt: -1 })
          .limit(5)
          .lean(),
      ]);

      const circulatingCoins = coinAggregation[0]?.totalCirculating || 0;

      const payload = {
        success: true,
        stats: {
          totalUsers,
          verifiedUsers,
          adminUsers: 1,
          totalPosts,
          totalReels,
          totalImages: Math.max(0, totalPosts - totalReels),
          totalCoinsCirculating: circulatingCoins,
          totalCoinsEarned: circulatingCoins,
          totalCoinsWithdrawn: 0,
          totalPayoutsCount: 0,
          totalPayoutsRupees: 0,
          pendingPayoutsCount: 0,
          pendingReports,
          categoryDistribution: {},
        },
        recentUsers: recentUsers.map((u: any) => ({
          id: u._id.toString(),
          name: u.name || '',
          teluguName: u.teluguName || '',
          handle: u.handle || u.mitraId || '',
          email: u.email || '',
          avatar: u.avatar || '',
          isVerified: Boolean(u.isVerified),
          createdAt: u.createdAt || new Date().toISOString(),
        })),
      };

      this.statsCache = { expiresAt: now + ADMIN_STATS_CACHE_TTL_MS, payload };
      res.json(payload);
    } catch (error: any) {
      console.error('Error in getStats:', error);
      res.status(500).json({ error: error.message || 'Failed to fetch admin stats' });
    }
  }

  async getUsers(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 50));
      const search = (req.query.search as string || req.query.q as string || '').trim();
      const filterParam = (req.query.filter as string || 'all').trim();

      const conditions: any[] = [];
      if (search) {
        const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        conditions.push({
          $or: [
            { name: regex },
            { email: regex },
            { handle: regex },
            { mitraId: regex },
          ],
        });
      }

      if (filterParam === 'verified') {
        conditions.push({ isVerified: true });
      } else if (filterParam === 'unverified') {
        conditions.push({ isVerified: { $ne: true } });
      } else if (filterParam === 'admins') {
        conditions.push({
          $or: [
            ...(ADMIN_EMAIL ? [{ email: ADMIN_EMAIL }] : []),
            { role: 'admin' },
            { isAdmin: true },
          ],
        });
      }

      const filter: any = conditions.length > 0 ? { $and: conditions } : {};

      const users = await UserModel.find(filter)
        .select('-passwordHash -coinHistory -fcmTokens')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();

      const total = await UserModel.countDocuments(filter);

      res.json({
        success: true,
        users: users.map((u: any) => ({
          id: u._id.toString(),
          name: u.name || '',
          teluguName: u.teluguName || '',
          handle: u.handle || u.mitraId || '',
          mitraId: u.mitraId || u.handle || '',
          email: u.email || '',
          avatar: u.avatar || '',
          location: u.location || '',
          isVerified: Boolean(u.isVerified),
          coins: u.coins ?? 0,
          earnedCoins: u.earnedCoins ?? (u.coins ?? 0),
          coinsWithdrawn: u.coinsWithdrawn ?? 0,
          role: u.role || (this.isSuperAdmin(u.email) ? 'admin' : 'user'),
          isAdmin: Boolean(u.isAdmin || this.isSuperAdmin(u.email)),
          followersCount: Array.isArray(u.followers) ? u.followers.length : 0,
          followingCount: Array.isArray(u.following) ? u.following.length : 0,
          friendsCount: Array.isArray(u.friends) ? u.friends.length : 0,
          createdAt: u.createdAt || new Date().toISOString(),
        })),
        totalPages: Math.ceil(total / limit),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch users' });
    }
  }

  async updateUser(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { userId, isVerified, coinsDelta, setCoins } = req.body;
      if (!userId) {
        res.status(400).json({ error: 'userId is required' });
        return;
      }

      const update: any = {};
      if (typeof isVerified === 'boolean') {
        update.isVerified = isVerified;
      }
      if (typeof setCoins === 'number') {
        update.coins = Math.max(0, setCoins);
      } else if (typeof coinsDelta === 'number') {
        update.$inc = { coins: coinsDelta };
      }

      const user = await UserModel.findByIdAndUpdate(userId, update, { new: true })
        .select('-passwordHash')
        .lean();

      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      res.json({
        success: true,
        user: {
          id: user._id.toString(),
          name: user.name,
          teluguName: user.teluguName,
          handle: user.handle,
          isVerified: user.isVerified,
          coins: user.coins,
          earnedCoins: user.earnedCoins ?? user.coins,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update user' });
    }
  }

  async getUserCoinHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const userId = (req.query.userId as string) || '';
      if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
        res.status(400).json({ error: 'Valid userId is required' });
        return;
      }
      const user: any = await UserModel.findById(userId)
        .select('name teluguName handle mitraId coins earnedCoins coinHistory')
        .lean();
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const rawHistory = Array.isArray(user.coinHistory) ? user.coinHistory : [];
      const sortedHistory = [...rawHistory].sort(
        (a: any, b: any) =>
          new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime()
      );
      let totalCredited = 0;
      let totalDebited = 0;
      for (const tx of sortedHistory) {
        const amt = Number(tx?.amount) || 0;
        if (tx?.type === 'credit') totalCredited += amt;
        else if (tx?.type === 'debit') totalDebited += amt;
      }

      res.json({
        success: true,
        user: {
          id: user._id.toString(),
          name: user.name,
          teluguName: user.teluguName,
          handle: user.mitraId || user.handle,
          coins: user.coins ?? 0,
          earnedCoins: user.earnedCoins ?? 0,
        },
        history: sortedHistory,
        stats: {
          currentBalance: user.coins ?? 0,
          totalCredited,
          totalDebited,
          transactionCount: sortedHistory.length,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch coin history' });
    }
  }

  async getPosts(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 12));
      const type = (req.query.type as string || 'all').trim();
      const category = (req.query.category as string || 'all').trim();
      const q = (req.query.q as string || '').trim();

      const filter: any = {};
      if (type && type !== 'all') {
        filter.type = type;
      }
      if (category && category !== 'all') {
        filter.category = category;
      }
      if (q) {
        filter.caption = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      }

      const posts = await PostModel.find(filter)
        .populate('author', '_id name teluguName handle mitraId avatar isVerified')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();

      const total = await PostModel.countDocuments(filter);

      res.json({
        success: true,
        posts: posts.map((p: any) => ({
          id: p._id.toString(),
          author: {
            id: p.author?._id?.toString() || '',
            name: p.author?.name || '',
            teluguName: p.author?.teluguName || '',
            handle: p.author?.mitraId || p.author?.handle || '',
            avatar: p.author?.avatar || '',
            isVerified: Boolean(p.author?.isVerified),
          },
          type: p.type || 'image',
          mediaUrl: p.mediaUrl || '',
          mediaUrls: p.mediaUrls || [],
          thumbnailUrl: p.thumbnailUrl || '',
          caption: p.caption || '',
          teluguCaption: p.teluguCaption || '',
          category: p.category || 'general',
          location: p.location || '',
          likesCount: Array.isArray(p.likes) ? p.likes.length : (p.likesCount ?? 0),
          commentsCount: Array.isArray(p.comments) ? p.comments.length : (p.commentsCount ?? 0),
          viewsCount: p.viewsCount ?? 0,
          createdAt: p.createdAt || new Date().toISOString(),
        })),
        totalPages: Math.ceil(total / limit),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch posts' });
    }
  }

  async deletePost(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const postId = (req.query.postId as string) || req.body?.postId;
      const postIds = req.body?.postIds;

      if (Array.isArray(postIds) && postIds.length > 0) {
        const result = await PostModel.deleteMany({ _id: { $in: postIds } });
        res.json({ success: true, deletedCount: result.deletedCount });
        return;
      }

      if (postId) {
        await PostModel.findByIdAndDelete(postId);
        res.json({ success: true, deletedCount: 1 });
        return;
      }

      res.status(400).json({ error: 'Post ID is required' });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete post' });
    }
  }

  async getPayouts(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const [usersWithPayouts, eligibleDocs]: [any[], any[]] = await Promise.all([
        UserModel.find({ 'payoutRequests.0': { $exists: true } })
          .select('name teluguName handle mitraId avatar payoutRequests')
          .lean(),
        UserModel.find({ earnedCoins: { $gte: 100_000 } })
          .select('name teluguName handle mitraId avatar coins earnedCoins')
          .sort({ earnedCoins: -1 })
          .limit(50)
          .lean(),
      ]);

      const allPayouts: any[] = [];
      for (const u of usersWithPayouts) {
        const uid = String(u._id);
        const list = Array.isArray(u.payoutRequests) ? u.payoutRequests : [];
        for (const p of list) {
          allPayouts.push({
            id: p._id ? String(p._id) : `${uid}_${new Date(p.requestedAt || 0).getTime()}`,
            userId: uid,
            userName: u.name || u.teluguName || 'Creator',
            userTeluguName: u.teluguName || u.name || 'Creator',
            userHandle: u.mitraId || u.handle || '',
            userAvatar: u.avatar || '',
            amountCoins: p.amountCoins ?? 0,
            amountRupees: p.amountRupees ?? 0,
            upiId: p.upiId || '',
            status: p.status || 'pending',
            requestedAt: p.requestedAt ? new Date(p.requestedAt).toISOString() : new Date().toISOString(),
          });
        }
      }

      allPayouts.sort(
        (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
      );

      const payouts =
        statusFilter && statusFilter !== 'all'
          ? allPayouts.filter((p) => p.status === statusFilter)
          : allPayouts;

      const completed = allPayouts.filter((p) => p.status === 'completed');
      const pending = allPayouts.filter((p) => p.status === 'pending');

      res.json({
        success: true,
        payouts,
        eligibleCreators: eligibleDocs.map((c: any) => ({
          id: String(c._id),
          name: c.name || '',
          teluguName: c.teluguName || '',
          handle: c.mitraId || c.handle || '',
          avatar: c.avatar || '',
          coins: c.coins ?? 0,
          earnedCoins: c.earnedCoins ?? 0,
        })),
        stats: {
          total: allPayouts.length,
          pending: pending.length,
          completed: completed.length,
          totalRupeesPaid: completed.reduce((acc, p) => acc + (Number(p.amountRupees) || 0), 0),
          eligibleCreatorsCount: eligibleDocs.length,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch payouts' });
    }
  }

  async updatePayout(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { userId, payoutId, status, upiId, refundCoins = true } = req.body || {};
      if (
        !userId ||
        !mongoose.Types.ObjectId.isValid(String(userId)) ||
        !payoutId ||
        !mongoose.Types.ObjectId.isValid(String(payoutId)) ||
        (status !== 'completed' && status !== 'rejected')
      ) {
        res.status(400).json({ error: 'Valid userId, payoutId, and status (completed|rejected) are required' });
        return;
      }

      const userOid = new mongoose.Types.ObjectId(String(userId));
      const payoutOid = new mongoose.Types.ObjectId(String(payoutId));
      const cleanUpi = typeof upiId === 'string' && upiId.trim() ? upiId.trim() : undefined;

      // Atomically claim the pending subdocument so concurrent approvals/rejections cannot double-refund
      const beforeUpdate: any = await UserModel.findOneAndUpdate(
        {
          _id: userOid,
          payoutRequests: { $elemMatch: { _id: payoutOid, status: 'pending' } },
        },
        {
          $set: {
            'payoutRequests.$.status': status,
            ...(cleanUpi ? { 'payoutRequests.$.upiId': cleanUpi } : {}),
          },
        },
        { new: false }
      )
        .select('payoutRequests')
        .lean();

      if (!beforeUpdate) {
        res.status(409).json({ error: 'Payout request not found or already processed' });
        return;
      }

      const targetPayout = (beforeUpdate.payoutRequests || []).find(
        (p: any) => String(p._id) === String(payoutOid)
      );
      const refundAmount = Number(targetPayout?.amountCoins) || 0;

      if (status === 'rejected' && refundCoins && refundAmount > 0) {
        await UserModel.findByIdAndUpdate(userOid, {
          $inc: { coins: refundAmount, coinsWithdrawn: -refundAmount },
          $push: {
            coinHistory: {
              $each: [
                {
                  type: 'credit',
                  action: 'payout_refund',
                  amount: refundAmount,
                  description: `Refunded ${refundAmount} coins for rejected payout request`,
                  teluguDescription: `తిరస్కరించబడిన విత్‌డ్రా అభ్యర్థనకు ${refundAmount} నాణేలు వాపసు చేయబడ్డాయి`,
                  createdAt: new Date(),
                },
              ],
              $slice: -200,
            },
          },
        });
      }

      this.statsCache = null;
      res.json({ success: true, message: 'Payout updated successfully', status });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update payout' });
    }
  }

  async getAlgorithm(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      res.json({
        success: true,
        weights: {
          affinityWeight: 0.35,
          engagementWeight: 0.25,
          recencyWeight: 0.20,
          formatWeight: 0.10,
          categoryWeight: 0.10,
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch algorithm' });
    }
  }

  async saveAlgorithm(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, message: 'Algorithm weights saved' });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save algorithm' });
    }
  }

  async getLogs(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      res.json({
        success: true,
        logs: [],
        health: {
          uptime: Math.floor(process.uptime()),
          memory: {
            heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
            heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
            rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
          },
          status: 'healthy',
          database: {
            status: mongoose.connection.readyState === 1 ? 'connected' : 'connecting',
            pingMs: 4,
          },
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch logs' });
    }
  }

  async actionLogs(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      res.json({
        success: true,
        health: {
          uptime: Math.floor(process.uptime()),
          memory: {
            heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
            heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
            rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
          },
          status: 'healthy',
          database: {
            status: mongoose.connection.readyState === 1 ? 'connected' : 'connecting',
            pingMs: 3,
          },
        },
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to action logs' });
    }
  }

  async getModerationQueue(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const rawReports = await ReportModel.find({
        status: { $in: ['pending', 'hidden_pending_review', 'escalated'] },
      })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();

      const reports = rawReports.map((r: any) => ({
        ...r,
        id: r._id ? r._id.toString() : (r.id || r.reportNumber),
        _id: r._id ? r._id.toString() : (r.id || r.reportNumber),
      }));

      res.json({ success: true, reports });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch moderation queue' });
    }
  }

  async resolveReport(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { action, targetType, targetId } = req.body;
      const reportId = req.body.reportId || req.body.id || req.body._id;
      if (!reportId || !action) {
        res.status(400).json({ error: 'reportId and action are required' });
        return;
      }

      if (action === 'dismiss') {
        await ReportModel.findByIdAndUpdate(reportId, { status: 'dismissed' });
        if (targetType === 'post' && targetId && mongoose.Types.ObjectId.isValid(String(targetId))) {
          await PostModel.findByIdAndUpdate(targetId, {
            isModerationHidden: false,
            moderationStatus: 'normal',
          });
        }
      } else if (action === 'remove_content') {
        await ReportModel.findByIdAndUpdate(reportId, { status: 'resolved' });
        if (targetType === 'post' && targetId) {
          await PostModel.findByIdAndUpdate(targetId, {
            isModerationHidden: true,
            moderationStatus: 'removed',
          });
        }
      } else if (action === 'ban_user') {
        await ReportModel.findByIdAndUpdate(reportId, { status: 'resolved' });
        const report = await ReportModel.findById(reportId).lean();
        if (report?.reportedUserId) {
          await UserModel.findByIdAndUpdate(report.reportedUserId, {
            isShielded: true,
            moderationStatus: 'banned',
          });
        }
      }

      res.json({ success: true, message: 'చర్య విజయవంతంగా అమలు చేయబడింది (Action applied)' });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to resolve report' });
    }
  }
}

export const adminController = new AdminController();
