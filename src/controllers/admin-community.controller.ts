import { Response } from 'express';
import mongoose from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { isDatabaseConnected } from '../config/database';
import { CommunityRoomModel } from '../models/community-room.model';
import { communityRoomRepository } from '../repositories/community-room.repository';
import { communityRoomService } from '../services/community-room.service';
import { communityRoomStoreService } from '../services/room-store.service';
import UserModel from '../models/user.model';
import { socketManager } from '../sockets/socket.manager';

interface MappedAdminUser {
  id: string;
  name: string;
  teluguName?: string;
  handle: string;
  avatar: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeRoomId(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

function normalizeTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  return Array.from(
    new Set(
      list
        .map((t) => String(t || '').trim())
        .filter(Boolean)
        .slice(0, 10)
    )
  );
}

export class AdminCommunityController {
  private async resolveTargetUser(identifier: string): Promise<any | null> {
    const clean = String(identifier || '').replace(/^@/, '').trim();
    if (!clean) return null;

    const exactCI = new RegExp(`^${escapeRegExp(clean)}$`, 'i');
    const conditions: any[] = [{ mitraId: exactCI }, { handle: exactCI }];
    if (mongoose.Types.ObjectId.isValid(clean)) {
      conditions.unshift({ _id: clean });
    }

    return UserModel.findOne({ $or: conditions })
      .select('_id name teluguName handle mitraId avatar')
      .lean();
  }

  private async mapRoomsWithAdmins(dbRooms: any[]): Promise<any[]> {
    const rawAdmins = new Set<string>();
    for (const room of dbRooms) {
      if (Array.isArray(room?.admins)) {
        for (const a of room.admins) {
          const clean = String(a || '').trim();
          if (clean) rawAdmins.add(clean);
        }
      }
    }

    const userLookup = new Map<string, MappedAdminUser>();
    if (rawAdmins.size > 0) {
      const objectIds: string[] = [];
      const handleRegexes: RegExp[] = [];

      for (const entry of rawAdmins) {
        if (mongoose.Types.ObjectId.isValid(entry)) {
          objectIds.push(entry);
        } else {
          const clean = entry.replace(/^@/, '').trim();
          if (clean) {
            handleRegexes.push(new RegExp(`^${escapeRegExp(clean)}$`, 'i'));
          }
        }
      }

      const conditions: any[] = [];
      if (objectIds.length > 0) conditions.push({ _id: { $in: objectIds } });
      if (handleRegexes.length > 0) {
        conditions.push({ handle: { $in: handleRegexes } });
        conditions.push({ mitraId: { $in: handleRegexes } });
      }

      if (conditions.length > 0) {
        const users: any[] = await UserModel.find({ $or: conditions })
          .select('_id name teluguName handle mitraId avatar')
          .lean();

        for (const u of users) {
          const mapped: MappedAdminUser = {
            id: String(u._id),
            name: u.name || u.handle || 'User',
            teluguName: u.teluguName,
            handle: u.mitraId || u.handle || '',
            avatar: u.avatar || '',
          };
          userLookup.set(String(u._id).toLowerCase(), mapped);
          if (u.handle) userLookup.set(String(u.handle).toLowerCase(), mapped);
          if (u.mitraId) userLookup.set(String(u.mitraId).toLowerCase(), mapped);
        }
      }
    }

    return dbRooms.map((r: any) => {
      const rId = r.roomId || r.id || String(r._id || '');
      const admins: string[] = Array.isArray(r.admins) ? r.admins.map((a: any) => String(a)) : [];
      const seenUserIds = new Set<string>();
      const adminUsers: MappedAdminUser[] = [];

      for (const a of admins) {
        const key = a.replace(/^@/, '').trim().toLowerCase();
        const found = userLookup.get(key);
        if (found && !seenUserIds.has(found.id)) {
          seenUserIds.add(found.id);
          adminUsers.push(found);
        }
      }

      return {
        id: rId,
        roomId: rId,
        name: r.name || 'Community Room',
        teluguTitle: r.teluguTitle || r.name || 'కమ్యూనిటీ రూమ్',
        language: r.language || 'Telugu',
        type: r.type === 'video' ? 'video' : 'audio',
        topic: r.topic || '',
        avatar: r.avatar || '',
        isStopped: Boolean(r.isStopped),
        stoppedReason: r.stoppedReason || '',
        admins,
        adminUsers,
        maxParticipants: r.maxParticipants || 50,
        costCoins: r.costCoins || 0,
        tags: Array.isArray(r.tags) ? r.tags : [],
      };
    });
  }

  private emitRoomTermination(roomId: string, dbId?: string): void {
    if (dbId && roomId && dbId !== roomId) {
      communityRoomStoreService.registerAlias(dbId, roomId);
    }

    communityRoomStoreService.clearRoom(roomId);
    const canonical = communityRoomStoreService.getCanonicalId(roomId);
    const roomIds = Array.from(new Set([roomId, canonical, dbId].filter(Boolean) as string[]));

    for (const rid of roomIds) {
      const actionPayload = {
        roomId: rid,
        action: 'terminate',
        participants: [],
        memberCount: 0,
      };
      const leftPayload = {
        roomId: rid,
        participants: [],
        memberCount: 0,
      };
      socketManager.emitToRoom(`community_${rid}`, 'community:action', actionPayload);
      socketManager.emitToRoom(`circle_comm_${rid}`, 'community:action', actionPayload);
      socketManager.emitToRoom(rid, 'community:action', actionPayload);
      socketManager.emitToRoom(`community_${rid}`, 'community:participant_left', leftPayload);
      socketManager.emitToRoom(`circle_comm_${rid}`, 'community:participant_left', leftPayload);
      socketManager.emitToRoom(`circle_comm_${rid}`, 'call:ended', {
        roomName: `circle_comm_${rid}`,
      });
    }
  }

  async getCommunityRooms(_req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!isDatabaseConnected()) {
        res.status(503).json({
          success: false,
          rooms: [],
          error: 'Database unavailable',
        });
        return;
      }

      const dbRooms = await communityRoomRepository.findAll();
      const rooms = await this.mapRoomsWithAdmins(dbRooms);
      res.json({ success: true, rooms });
    } catch (error: any) {
      console.error('[AdminCommunityController getCommunityRooms error]:', error);
      res.status(500).json({
        success: false,
        rooms: [],
        error: error?.message || 'Failed to fetch community rooms',
      });
    }
  }

  async createCommunityRoom(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!isDatabaseConnected()) {
        res.status(503).json({ success: false, error: 'Database unavailable' });
        return;
      }

      const {
        roomId: rawRoomId,
        name,
        teluguTitle,
        language,
        type,
        topic,
        avatar,
        maxParticipants,
        costCoins,
        tags,
        admins: rawAdmins,
      } = req.body || {};

      const cleanName = typeof name === 'string' ? name.trim() : '';
      if (!cleanName) {
        res.status(400).json({ success: false, error: 'Group English title (name) is required' });
        return;
      }

      const cleanTeluguTitle =
        typeof teluguTitle === 'string' && teluguTitle.trim() ? teluguTitle.trim() : cleanName;

      const requestedId = typeof rawRoomId === 'string' ? normalizeRoomId(rawRoomId) : '';
      let resolvedRoomId = requestedId;
      if (!resolvedRoomId) {
        const baseSlug = normalizeRoomId(cleanName);
        const candidate = baseSlug ? (baseSlug.startsWith('comm_') ? baseSlug : `comm_${baseSlug}`) : '';
        resolvedRoomId = candidate && candidate.length > 5 ? candidate : `comm_${Date.now().toString(36)}`;
      }

      const duplicate = await communityRoomRepository.findByRoomId(resolvedRoomId);
      if (duplicate) {
        if (requestedId) {
          res.status(409).json({ success: false, error: `Community group "${resolvedRoomId}" already exists` });
          return;
        }
        resolvedRoomId = `${resolvedRoomId.slice(0, 52)}_${Date.now().toString(36)}`;
      }

      const resolvedType: 'audio' | 'video' = type === 'video' ? 'video' : 'audio';
      const resolvedLanguage =
        typeof language === 'string' && language.trim() ? language.trim().slice(0, 60) : 'Telugu';
      const resolvedTopic = typeof topic === 'string' ? topic.trim().slice(0, 400) : '';
      const resolvedAvatar =
        typeof avatar === 'string' && avatar.trim() ? avatar.trim() : '/mitrulu-logo.webp';
      const resolvedMaxParticipants = parseBoundedInt(maxParticipants, 50, 2, 500);
      const resolvedCostCoins = parseBoundedInt(costCoins, 0, 0, 50000);
      const resolvedTags = normalizeTags(tags);

      const adminIds: string[] = [];
      const adminInputList = Array.isArray(rawAdmins)
        ? rawAdmins
        : typeof rawAdmins === 'string'
          ? rawAdmins.split(',')
          : [];
      for (const entry of adminInputList) {
        const cleanEntry = String(entry || '').trim();
        if (!cleanEntry) continue;
        const user = await this.resolveTargetUser(cleanEntry);
        if (user?._id && !adminIds.includes(String(user._id))) {
          adminIds.push(String(user._id));
        }
      }

      const created = await communityRoomRepository.create({
        roomId: resolvedRoomId,
        name: cleanName,
        teluguTitle: cleanTeluguTitle,
        language: resolvedLanguage,
        type: resolvedType,
        topic: resolvedTopic,
        avatar: resolvedAvatar,
        isStopped: false,
        stoppedReason: '',
        admins: adminIds,
        tags: resolvedTags,
        maxParticipants: resolvedMaxParticipants,
        costCoins: resolvedCostCoins,
      });

      await communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => {});
      socketManager.broadcastCommunityRooms(true).catch(() => {});

      const [mappedRoom] = await this.mapRoomsWithAdmins([
        created.toObject ? created.toObject() : created,
      ]);
      res.status(201).json({ success: true, room: mappedRoom });
    } catch (error: any) {
      console.error('[AdminCommunityController createCommunityRoom error]:', error);
      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to create community room',
      });
    }
  }

  async deleteCommunityRoom(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!isDatabaseConnected()) {
        res.status(503).json({ success: false, error: 'Database unavailable' });
        return;
      }

      const rawRoomId = String(
        req.params?.roomId || req.body?.roomId || req.query?.roomId || ''
      ).trim();
      if (!rawRoomId) {
        res.status(400).json({ success: false, error: 'roomId is required' });
        return;
      }

      const existingRoom: any = await communityRoomRepository.findByRoomId(rawRoomId);
      if (!existingRoom) {
        res.status(404).json({ success: false, error: 'Community room not found' });
        return;
      }

      const canonicalRoomId = existingRoom.roomId || rawRoomId;
      const dbRoomId = existingRoom._id ? String(existingRoom._id) : undefined;
      this.emitRoomTermination(canonicalRoomId, dbRoomId);

      await CommunityRoomModel.findByIdAndDelete(existingRoom._id);
      await communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => {});
      socketManager.broadcastCommunityRooms(true).catch(() => {});

      res.json({ success: true, deletedRoomId: canonicalRoomId });
    } catch (error: any) {
      console.error('[AdminCommunityController deleteCommunityRoom error]:', error);
      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to delete community room',
      });
    }
  }

  async updateCommunityRoom(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!isDatabaseConnected()) {
        res.status(503).json({ success: false, error: 'Database unavailable' });
        return;
      }

      const {
        roomId,
        action,
        targetUserId,
        name,
        teluguTitle,
        language,
        type,
        avatar,
        topic,
        maxParticipants,
        costCoins,
        tags,
        isStopped,
        stoppedReason,
      } = req.body || {};

      if (!roomId || typeof roomId !== 'string') {
        res.status(400).json({ success: false, error: 'roomId is required' });
        return;
      }

      const existingRoom: any = await communityRoomRepository.findByRoomId(roomId.trim());
      if (!existingRoom) {
        res.status(404).json({ success: false, error: 'Community room not found' });
        return;
      }

      const canonicalRoomId = existingRoom.roomId || roomId.trim();
      const dbRoomId = existingRoom._id ? String(existingRoom._id) : undefined;
      let updatedRoomDoc: any = existingRoom.toObject ? existingRoom.toObject() : existingRoom;

      if (action === 'promote_admin') {
        const cleanTarget = typeof targetUserId === 'string' ? targetUserId.trim() : '';
        if (!cleanTarget) {
          res.status(400).json({ success: false, error: 'targetUserId is required' });
          return;
        }
        const targetUser = await this.resolveTargetUser(cleanTarget);
        if (!targetUser) {
          res.status(404).json({ success: false, error: 'Target user not found' });
          return;
        }
        updatedRoomDoc = await CommunityRoomModel.findByIdAndUpdate(
          existingRoom._id,
          { $addToSet: { admins: String(targetUser._id) } },
          { new: true }
        ).lean();
      } else if (action === 'remove_admin') {
        const cleanTarget = typeof targetUserId === 'string' ? targetUserId.trim() : '';
        if (!cleanTarget) {
          res.status(400).json({ success: false, error: 'targetUserId is required' });
          return;
        }
        const pullCandidates = new Set<string>([cleanTarget, cleanTarget.replace(/^@/, '')]);
        const targetUser = await this.resolveTargetUser(cleanTarget);
        if (targetUser) {
          pullCandidates.add(String(targetUser._id));
          if (targetUser.handle) pullCandidates.add(String(targetUser.handle));
          if (targetUser.mitraId) pullCandidates.add(String(targetUser.mitraId));
        }
        updatedRoomDoc = await CommunityRoomModel.findByIdAndUpdate(
          existingRoom._id,
          { $pull: { admins: { $in: Array.from(pullCandidates) } } },
          { new: true }
        ).lean();
      } else if (action === 'stop_call') {
        this.emitRoomTermination(canonicalRoomId, dbRoomId);
      } else {
        const updates: Record<string, any> = {};
        if (typeof name === 'string' && name.trim()) updates.name = name.trim();
        if (typeof teluguTitle === 'string' && teluguTitle.trim()) updates.teluguTitle = teluguTitle.trim();
        if (typeof language === 'string' && language.trim()) updates.language = language.trim().slice(0, 60);
        if (type === 'audio' || type === 'video') updates.type = type;
        if (typeof avatar === 'string') updates.avatar = avatar.trim() || '/mitrulu-logo.webp';
        if (typeof topic === 'string') updates.topic = topic.trim().slice(0, 400);
        if (maxParticipants !== undefined) {
          updates.maxParticipants = parseBoundedInt(maxParticipants, existingRoom.maxParticipants || 50, 2, 500);
        }
        if (costCoins !== undefined) {
          updates.costCoins = parseBoundedInt(costCoins, existingRoom.costCoins || 0, 0, 50000);
        }
        if (tags !== undefined) {
          updates.tags = normalizeTags(tags);
        }
        if (typeof isStopped === 'boolean') {
          updates.isStopped = isStopped;
          updates.stoppedReason = isStopped
            ? (typeof stoppedReason === 'string' ? stoppedReason.trim() : '')
            : '';
        } else if (typeof stoppedReason === 'string') {
          updates.stoppedReason = stoppedReason.trim();
        }

        if (Object.keys(updates).length === 0) {
          res.status(400).json({ success: false, error: 'No valid update fields or action provided' });
          return;
        }

        updatedRoomDoc = await CommunityRoomModel.findByIdAndUpdate(
          existingRoom._id,
          { $set: updates },
          { new: true }
        ).lean();

        if (updates.isStopped === true) {
          this.emitRoomTermination(canonicalRoomId, dbRoomId);
        }
      }

      await communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => {});
      socketManager.broadcastCommunityRooms(true).catch(() => {});

      const [mappedRoom] = await this.mapRoomsWithAdmins([updatedRoomDoc]);
      res.json({ success: true, room: mappedRoom });
    } catch (error: any) {
      console.error('[AdminCommunityController updateCommunityRoom error]:', error);
      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to update community room',
      });
    }
  }
}

export const adminCommunityController = new AdminCommunityController();
