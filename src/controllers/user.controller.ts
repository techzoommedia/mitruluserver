import { Response } from 'express';
import mongoose from 'mongoose';
import { isDatabaseConnected } from '../config/database';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import UserModel from '../models/user.model';
import PostModel from '../models/post.model';

export class UserController {
  async getUsers(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!isDatabaseConnected()) {
        res.status(503).json({
          success: false,
          code: 'DB_UNAVAILABLE',
          users: [],
          totalUsersCount: 0,
          error: 'Database temporarily unavailable (check MongoDB Atlas IP whitelist or MONGO_URI).',
        });
        return;
      }
      const currentUserId = req.userId;
      const parsedPage = parseInt((req.query.page as string) || '1', 10);
      const parsedLimit = parseInt((req.query.limit as string) || '50', 10);
      const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
      const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(parsedLimit, 100) : 50;
      const skip = (page - 1) * limit;
      const query = ((req.query.q || '') as string).trim();
      const type = req.query.type as string; // 'followers' | 'following'
      const targetUserId = (req.query.userId as string) || currentUserId;

      const conditions: any[] = [];

      if (type === 'followers' && targetUserId) {
        let targetDoc: any = null;
        if (mongoose.Types.ObjectId.isValid(targetUserId)) {
          targetDoc = await UserModel.findById(targetUserId).select('followers isShielded').lean();
        }
        if (!targetDoc) {
          targetDoc = await UserModel.findOne({
            $or: [{ handle: targetUserId.toLowerCase() }, { mitraId: targetUserId.toLowerCase() }],
          }).select('_id followers isShielded').lean();
        }

        if (!targetDoc || (targetDoc.isShielded && (!currentUserId || targetDoc._id.toString() !== currentUserId))) {
          res.json({ success: true, users: [], totalUsersCount: 0, isShielded: Boolean(targetDoc?.isShielded) });
          return;
        }

        const followerIds = Array.isArray(targetDoc.followers) ? targetDoc.followers : [];
        conditions.push({
          $or: [
            ...(followerIds.length > 0 ? [{ _id: { $in: followerIds } }] : []),
            { following: targetDoc._id },
          ],
        });
      } else if (type === 'following' && targetUserId) {
        let targetDoc: any = null;
        if (mongoose.Types.ObjectId.isValid(targetUserId)) {
          targetDoc = await UserModel.findById(targetUserId).select('following isShielded').lean();
        }
        if (!targetDoc) {
          targetDoc = await UserModel.findOne({
            $or: [{ handle: targetUserId.toLowerCase() }, { mitraId: targetUserId.toLowerCase() }],
          }).select('_id following isShielded').lean();
        }

        if (!targetDoc || (targetDoc.isShielded && (!currentUserId || targetDoc._id.toString() !== currentUserId))) {
          res.json({ success: true, users: [], totalUsersCount: 0, isShielded: Boolean(targetDoc?.isShielded) });
          return;
        }

        const followingIds = Array.isArray(targetDoc.following) ? targetDoc.following : [];
        conditions.push({
          $or: [
            ...(followingIds.length > 0 ? [{ _id: { $in: followingIds } }] : []),
            { followers: targetDoc._id },
          ],
        });
      }

      if (query) {
        const cleanQ = query.replace(/^@/, '');
        const qRegex = new RegExp(cleanQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        conditions.push({
          $or: [
            { name: qRegex },
            { teluguName: qRegex },
            { handle: qRegex },
            { mitraId: qRegex },
            { location: qRegex },
          ],
        });
      }

      // Hide banned accounts
      conditions.push({ moderationStatus: { $ne: 'banned' } });

      const finalFilter = conditions.length > 0 ? { $and: conditions } : {};

      const totalUsersCount = await UserModel.countDocuments(finalFilter);
      const dbUsers: any[] = await UserModel.find(finalFilter)
        .select('name teluguName handle mitraId avatar bio teluguBio location isVerified friends followers following interests isShielded lastSeen')
        .skip(skip)
        .limit(limit)
        .lean();

      let currentDbUser: any = null;
      if (currentUserId && mongoose.Types.ObjectId.isValid(currentUserId)) {
        currentDbUser = await UserModel.findById(currentUserId).select('friends following followers').lean();
      }

      const myFollowingSet = new Set((currentDbUser?.following || []).map((f: any) => f.toString()));
      const myFollowersSet = new Set((currentDbUser?.followers || []).map((f: any) => f.toString()));
      const myFriendsSet = new Set((currentDbUser?.friends || []).map((f: any) => f.toString()));

      const users = dbUsers.map((u) => {
        const uid = u._id.toString();
        const isFollowed = myFollowingSet.has(uid);
        const isFollower = myFollowersSet.has(uid);
        const isFriend = myFriendsSet.has(uid) || (isFollowed && isFollower);

        return {
          id: uid,
          _id: uid,
          name: u.name,
          teluguName: u.teluguName || u.name,
          handle: u.mitraId || u.handle,
          mitraId: u.mitraId || u.handle,
          avatar: u.avatar || '',
          bio: u.bio || '',
          teluguBio: u.teluguBio || '',
          location: u.location || 'హైదరాబాద్',
          friendsCount: (u.friends || []).length,
          followersCount: (u.followers || []).length,
          followingCount: (u.following || []).length,
          isVerified: Boolean(u.isVerified),
          isFollowing: isFollowed,
          isFollower,
          friendStatus: isFriend ? 'friends' : isFollowed ? 'following' : 'none',
          interests: u.interests || [],
          lastSeen: u.lastSeen,
        };
      });

      res.json({
        success: true,
        users,
        totalUsersCount,
        page,
        totalPages: Math.ceil(totalUsersCount / limit),
        limit,
      });
    } catch (err: any) {
      console.error('[UserController.getUsers error]:', err);
      res.status(500).json({ error: err.message || 'యూజర్లను లోడ్ చేయడం విఫలమైంది' });
    }
  }

  async getProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!isDatabaseConnected()) {
        res.status(503).json({
          success: false,
          code: 'DB_UNAVAILABLE',
          error: 'Database temporarily unavailable (check MongoDB Atlas IP whitelist or MONGO_URI).',
        });
        return;
      }

      const currentUserId = req.userId;
      const targetQuery = (req.query.userId || req.query.handle || currentUserId) as string;

      if (!targetQuery) {
        res.status(400).json({ error: 'Target user is required' });
        return;
      }

      let user: any = null;
      const privateExclusion = '-passwordHash -coinHistory -payoutRequests -fcmTokens -blockedUsers -moderationNotes';
      if (mongoose.Types.ObjectId.isValid(targetQuery)) {
        user = await UserModel.findById(targetQuery).select(privateExclusion).lean();
      }
      if (!user) {
        const cleanHandle = targetQuery.toLowerCase().replace(/^@/, '');
        user = await UserModel.findOne({
          $or: [{ handle: cleanHandle }, { mitraId: cleanHandle }],
        })
          .select(privateExclusion)
          .lean();
      }

      if (!user) {
        res.status(404).json({ error: 'యూజర్ ప్రొఫైల్ దొరకలేదు (User not found)' });
        return;
      }

      const uid = user._id.toString();
      const isSelf = Boolean(currentUserId && String(currentUserId) === uid);
      const postsCount = await PostModel.countDocuments({ author: user._id });

      let isFollowing = false;
      let isFollower = false;
      if (currentUserId && mongoose.Types.ObjectId.isValid(currentUserId)) {
        const currentUser: any = await UserModel.findById(currentUserId).select('following followers').lean();
        if (currentUser) {
          isFollowing = (currentUser.following || []).some((f: any) => f.toString() === uid);
          isFollower = (currentUser.followers || []).some((f: any) => f.toString() === uid);
        }
      }

      res.json({
        success: true,
        user: {
          id: uid,
          _id: uid,
          name: user.name,
          teluguName: user.teluguName || user.name,
          handle: user.mitraId || user.handle,
          mitraId: user.mitraId || user.handle,
          avatar: user.avatar || '',
          bio: user.bio || '',
          teluguBio: user.teluguBio || '',
          location: user.location || 'హైదరాబాద్',
          friendsCount: (user.friends || []).length,
          followersCount: (user.followers || []).length,
          followingCount: (user.following || []).length,
          postsCount,
          ...(isSelf ? { coins: user.coins || 0, earnedCoins: user.earnedCoins || 0 } : {}),
          isVerified: Boolean(user.isVerified),
          isShielded: Boolean(user.isShielded),
          isFollowing,
          isFollower,
          friendStatus: isFollowing && isFollower ? 'friends' : isFollowing ? 'following' : 'none',
          interests: user.interests || [],
          lastSeen: user.lastSeen,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async updateProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const currentUserId = req.userId;
      if (!currentUserId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const {
        name,
        teluguName,
        bio,
        teluguBio,
        location,
        avatar,
        interests,
        handle,
        mitraId,
        isShielded,
        gender,
        profession,
        callLanguage,
        callRateCoins,
      } = req.body;
      const updateData: any = {};
      if (name) updateData.name = String(name).trim().slice(0, 80);
      if (teluguName) updateData.teluguName = String(teluguName).trim().slice(0, 80);
      if (bio !== undefined) updateData.bio = String(bio).slice(0, 500);
      if (teluguBio !== undefined) updateData.teluguBio = String(teluguBio).slice(0, 500);
      if (location !== undefined) updateData.location = String(location).slice(0, 120);
      if (avatar !== undefined) {
        const cleanAvatar = String(avatar).trim();
        if (cleanAvatar && !/^https?:\/\//i.test(cleanAvatar) && !cleanAvatar.startsWith('/')) {
          res.status(400).json({ error: 'Invalid avatar URL' });
          return;
        }
        updateData.avatar = cleanAvatar;
      }
      if (isShielded !== undefined) updateData.isShielded = Boolean(isShielded);
      if (gender !== undefined) updateData.gender = String(gender).slice(0, 40);
      if (profession !== undefined) updateData.profession = String(profession).slice(0, 80);
      if (callLanguage !== undefined) updateData.callLanguage = String(callLanguage).slice(0, 60);
      if (callRateCoins !== undefined) {
        const parsedRate = Number(callRateCoins);
        if (!Number.isInteger(parsedRate) || parsedRate < 0 || parsedRate > 50000) {
          res.status(400).json({ error: 'callRateCoins must be an integer between 0 and 50000' });
          return;
        }
        updateData.callRateCoins = parsedRate;
      }
      if (Array.isArray(interests)) {
        updateData.interests = interests.slice(0, 20).map((i: any) => String(i).trim()).filter(Boolean);
      }
      if (mitraId || handle) {
        const clean = String(mitraId || handle).trim().toLowerCase().replace(/^@/, '');
        if (!/^[a-z0-9_]{3,30}$/.test(clean)) {
          res.status(400).json({ error: 'Handle must be 3-30 lowercase alphanumeric or underscore characters' });
          return;
        }
        updateData.mitraId = clean;
        updateData.handle = clean;
      }

      const updated: any = await UserModel.findByIdAndUpdate(currentUserId, updateData, { new: true })
        .select('-passwordHash -coinHistory -payoutRequests -fcmTokens -blockedUsers -moderationNotes')
        .lean();
      if (!updated) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      res.json({
        success: true,
        user: {
          ...updated,
          id: String(updated._id),
          _id: String(updated._id),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async toggleFollow(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const currentUserId = req.userId;
      if (!currentUserId || !mongoose.Types.ObjectId.isValid(currentUserId)) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const { targetUserId, action } = req.body || {};
      if (!targetUserId || !mongoose.Types.ObjectId.isValid(String(targetUserId)) || String(targetUserId) === String(currentUserId)) {
        res.status(400).json({ error: 'Invalid target user' });
        return;
      }

      const targetIdStr = String(targetUserId);
      const targetObjId = new mongoose.Types.ObjectId(targetIdStr);
      const myObjId = new mongoose.Types.ObjectId(currentUserId);

      const [me, target] = await Promise.all([
        UserModel.findById(myObjId).select('following').lean(),
        UserModel.findById(targetObjId).select('_id').lean(),
      ]);
      if (!me || !target) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const currentlyFollowing = (me.following || []).some((f: any) => f.toString() === targetIdStr);
      const shouldFollow =
        action === 'follow' ? true : action === 'unfollow' ? false : !currentlyFollowing;

      const [updatedMe, updatedTarget]: [any, any] = await Promise.all([
        UserModel.findByIdAndUpdate(
          myObjId,
          shouldFollow
            ? { $addToSet: { following: targetObjId } }
            : { $pull: { following: targetObjId } },
          { new: true }
        )
          .select('following')
          .lean(),
        UserModel.findByIdAndUpdate(
          targetObjId,
          shouldFollow
            ? { $addToSet: { followers: myObjId } }
            : { $pull: { followers: myObjId } },
          { new: true }
        )
          .select('followers')
          .lean(),
      ]);

      const currentFollowingIds = (updatedMe?.following || []).map((id: any) => id.toString());
      res.json({
        success: true,
        isFollowing: shouldFollow,
        followersCount: (updatedTarget?.followers || []).length,
        currentUserFollowingCount: currentFollowingIds.length,
        currentUserFollowing: currentFollowingIds,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async toggleFriend(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const currentUserId = req.userId;
      if (!currentUserId || !mongoose.Types.ObjectId.isValid(currentUserId)) {
        res.status(401).json({ error: 'Authentication required to add friends', requiresAuth: true });
        return;
      }

      const { targetUserId, action } = req.body || {};
      if (!targetUserId || !mongoose.Types.ObjectId.isValid(String(targetUserId)) || String(targetUserId) === String(currentUserId)) {
        res.status(400).json({ error: 'Invalid target user' });
        return;
      }

      const targetIdStr = String(targetUserId);
      const currentObjectId = new mongoose.Types.ObjectId(currentUserId);
      const targetObjectId = new mongoose.Types.ObjectId(targetIdStr);

      const [currentUser, targetUser] = await Promise.all([
        UserModel.findById(currentObjectId).select('friends').lean(),
        UserModel.findById(targetObjectId).select('_id').lean(),
      ]);

      if (!targetUser || !currentUser) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const currentlyFriend = (currentUser.friends || []).some((f: any) => f.toString() === targetIdStr);
      const shouldBeFriend =
        action === 'accept' || action === 'add' ? true : action === 'remove' ? false : !currentlyFriend;

      const [updatedMe]: [any, any] = await Promise.all([
        UserModel.findByIdAndUpdate(
          currentObjectId,
          shouldBeFriend
            ? { $addToSet: { friends: targetObjectId } }
            : { $pull: { friends: targetObjectId } },
          { new: true }
        )
          .select('friends')
          .lean(),
        UserModel.findByIdAndUpdate(
          targetObjectId,
          shouldBeFriend
            ? { $addToSet: { friends: currentObjectId } }
            : { $pull: { friends: currentObjectId } },
          { new: true }
        )
          .select('_id')
          .lean(),
      ]);

      res.json({
        success: true,
        friendStatus: shouldBeFriend ? 'friends' : 'none',
        friendsCount: (updatedMe?.friends || []).length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async getBlocked(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const currentUserId = req.userId;
      if (!currentUserId || !mongoose.Types.ObjectId.isValid(currentUserId)) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const me: any = await UserModel.findById(currentUserId).select('blockedUsers').lean();
      const blockedUserIds = (me?.blockedUsers || []).map((id: any) => id.toString());
      res.json({ success: true, blockedUserIds });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async toggleBlock(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const currentUserId = req.userId;
      if (!currentUserId || !mongoose.Types.ObjectId.isValid(currentUserId)) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const { targetUserId } = req.body || {};
      const isBlock = req.body.block !== undefined ? Boolean(req.body.block) : req.body.action !== 'unblock';
      if (!targetUserId || !mongoose.Types.ObjectId.isValid(String(targetUserId)) || String(targetUserId) === String(currentUserId)) {
        res.status(400).json({ error: 'Valid target user ID is required' });
        return;
      }

      const targetObjId = new mongoose.Types.ObjectId(String(targetUserId));
      if (isBlock) {
        await UserModel.findByIdAndUpdate(currentUserId, {
          $addToSet: { blockedUsers: targetObjId },
        });
      } else {
        await UserModel.findByIdAndUpdate(currentUserId, {
          $pull: { blockedUsers: targetObjId },
        });
      }

      res.json({ success: true, isBlocked: isBlock });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async deleteAccount(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const currentUserId = req.userId;
      if (!currentUserId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      // Schedule deletion in 7 days or execute immediately
      await UserModel.findByIdAndUpdate(currentUserId, {
        scheduledDeletionAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });

      res.json({ success: true, message: 'Account scheduled for deletion' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
}

export const userController = new UserController();
export default userController;
