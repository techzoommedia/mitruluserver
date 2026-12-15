import { ICommunityRoomRepository, communityRoomRepository } from '../repositories/community-room.repository';
import { IUserRepository, userRepository } from '../repositories/user.repository';
import { liveKitService } from './livekit.service';
import { communityRoomStoreService } from './room-store.service';
import { ADMIN_EMAILS, LIVEKIT_URL } from '../config/env';
import { isDatabaseConnected } from '../config/database';
import {
  INDIAN_LANGUAGE_COMMUNITY_ROOMS,
  INDIAN_LANGUAGE_COMMUNITY_ORDER,
} from '../data/indianLanguageGroups';

export interface IMappedCommunityRestrictions {
  listenOnly: boolean;
  disableVideo: boolean;
  verifiedOnly: boolean;
}

export interface IMappedCommunityRoom {
  id: string;
  roomId: string;
  name: string;
  teluguTitle: string;
  language: string;
  type: 'audio' | 'video';
  topic: string;
  avatar: string;
  isStopped: boolean;
  stoppedReason: string;
  restrictions?: IMappedCommunityRestrictions;
  admins: string[];
  activeParticipants: number;
  maxParticipants: number;
  costCoins: number;
  tags: string[];
}

export class CommunityRoomService {
  private roomRepo: ICommunityRoomRepository;
  private userRepo: IUserRepository;
  private dbCheck: () => boolean;
  private cachedRooms: IMappedCommunityRoom[] = [];
  private lastFetchAt = 0;
  private inFlightFetch: Promise<IMappedCommunityRoom[]> | null = null;
  private seedingPromise: Promise<{ added: number; total: number }> | null = null;
  private hasSeededDefaultRooms = false;
  private readonly ROOMS_CACHE_TTL_MS = 2500;

  constructor(
    roomRepo: ICommunityRoomRepository = communityRoomRepository,
    userRepo: IUserRepository = userRepository,
    dbCheck: () => boolean = isDatabaseConnected
  ) {
    this.roomRepo = roomRepo;
    this.userRepo = userRepo;
    this.dbCheck = dbCheck;
  }

  sortCommunityRooms<T extends { roomId?: string; id?: string; language?: string; createdAt?: any }>(
    rooms: T[]
  ): T[] {
    const getOrderIndex = (room: T): number | undefined => {
      const rId = String(room.roomId || room.id || '').trim().toLowerCase();
      if (INDIAN_LANGUAGE_COMMUNITY_ORDER.has(rId)) {
        return INDIAN_LANGUAGE_COMMUNITY_ORDER.get(rId);
      }
      const langKey = room.language
        ? `comm_${String(room.language).trim().toLowerCase()}`
        : '';
      return INDIAN_LANGUAGE_COMMUNITY_ORDER.get(langKey);
    };

    return [...rooms].sort((a, b) => {
      const idxA = getOrderIndex(a);
      const idxB = getOrderIndex(b);
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    });
  }

  async ensureDefaultCommunityRoomsSeeded(
    force = false
  ): Promise<{ added: number; total: number }> {
    if (!this.dbCheck()) {
      return { added: 0, total: this.cachedRooms.length };
    }
    if (!force && this.hasSeededDefaultRooms) {
      return { added: 0, total: this.cachedRooms.length };
    }
    if (this.seedingPromise && !force) {
      return this.seedingPromise;
    }

    const task = (async () => {
      try {
        const existingDocs = await this.roomRepo.findAll();
        const existingRoomIds = new Set(
          existingDocs.map((r: any) => String(r.roomId || r.id || '').trim().toLowerCase())
        );
        const existingLanguages = new Set(
          existingDocs.map((r: any) => String(r.language || '').trim().toLowerCase())
        );

        const missing = INDIAN_LANGUAGE_COMMUNITY_ROOMS.filter(
          (seed) =>
            !existingRoomIds.has(seed.roomId.toLowerCase()) &&
            !existingLanguages.has(seed.language.toLowerCase())
        );

        if (missing.length > 0 && typeof this.roomRepo.insertMany === 'function') {
          await this.roomRepo.insertMany(missing);
        }

        if (typeof this.roomRepo.updateAvatarByRoomId === 'function') {
          const defaultAvatarByLanguage = new Map(
            INDIAN_LANGUAGE_COMMUNITY_ROOMS.map((seed) => [seed.language.toLowerCase(), seed.avatar])
          );
          for (const doc of existingDocs) {
            const avatar = String(doc?.avatar || '').trim();
            if (!avatar || avatar === '/mitrulu-logo.webp') {
              const langKey = String(doc?.language || '').trim().toLowerCase();
              const targetAvatar = defaultAvatarByLanguage.get(langKey);
              const docRoomId = String(doc?.roomId || '').trim();
              if (targetAvatar && docRoomId) {
                await this.roomRepo.updateAvatarByRoomId(docRoomId, targetAvatar).catch(() => {});
              }
            }
          }
        }

        this.hasSeededDefaultRooms = true;
        return { added: missing.length, total: existingDocs.length + missing.length };
      } catch (err) {
        console.warn('[CommunityRoomService] Error seeding default Indian language community rooms:', err);
        return { added: 0, total: this.cachedRooms.length };
      } finally {
        this.seedingPromise = null;
      }
    })();

    this.seedingPromise = task;
    return task;
  }

  getCachedRooms(): IMappedCommunityRoom[] {
    return this.cachedRooms;
  }

  setCachedRooms(rooms: IMappedCommunityRoom[]): void {
    this.cachedRooms = rooms;
  }

  isUserRoomAdmin(roomId: string, userId?: string): boolean {
    if (!roomId || !userId) return false;
    const cleanRoom = String(roomId).replace(/^circle_comm_/, '').toLowerCase();
    const uid = String(userId).toLowerCase();
    const room = this.cachedRooms.find(
      (r) => String(r.roomId || r.id).toLowerCase() === cleanRoom || String(r.id).toLowerCase() === cleanRoom
    );
    if (!room || !Array.isArray(room.admins)) return false;
    return room.admins.some((a) => String(a).toLowerCase() === uid);
  }

  async fetchCommunityRoomsWithCounts(force = false): Promise<IMappedCommunityRoom[]> {
    if (!this.dbCheck()) {
      if (this.cachedRooms.length > 0) {
        return this.cachedRooms;
      }
      return INDIAN_LANGUAGE_COMMUNITY_ROOMS.map((seed) => ({
        id: seed.roomId,
        roomId: seed.roomId,
        name: seed.name,
        teluguTitle: seed.teluguTitle,
        language: seed.language,
        type: seed.type,
        topic: seed.topic,
        avatar: seed.avatar,
        isStopped: false,
        stoppedReason: '',
        restrictions: { ...seed.restrictions },
        admins: [],
        activeParticipants: communityRoomStoreService.getParticipantCount(seed.roomId),
        maxParticipants: seed.maxParticipants,
        costCoins: seed.costCoins,
        tags: [...seed.tags],
      }));
    }

    const now = Date.now();
    if (!force && this.cachedRooms.length > 0 && now - this.lastFetchAt < this.ROOMS_CACHE_TTL_MS) {
      return this.cachedRooms;
    }
    if (this.inFlightFetch) {
      return this.inFlightFetch;
    }

    this.inFlightFetch = (async () => {
      try {
        await this.ensureDefaultCommunityRoomsSeeded();
        const [dbRoomsRaw, livekitCounts] = await Promise.all([
          this.roomRepo.findAll(),
          liveKitService.getRoomParticipantCounts(force),
        ]);
        const dbRooms = this.sortCommunityRooms(dbRoomsRaw);

        const defaultAvatarByLang = new Map(
          INDIAN_LANGUAGE_COMMUNITY_ROOMS.map((seed) => [seed.language.toLowerCase(), seed.avatar])
        );

        const mappedRooms: IMappedCommunityRoom[] = dbRooms.map((r: any) => {
          const rId = r.roomId || r.id;
          const dbId = r._id ? r._id.toString() : '';

          if (dbId && rId && dbId !== rId) {
            communityRoomStoreService.registerAlias(dbId, rId);
          }

          // Live count from LiveKit Cloud or in-memory CommunityRoomStore (0ms instant)
          const localCount = communityRoomStoreService.getParticipantCount(rId);
          const liveCount = Math.max(
            (dbId ? livekitCounts.get(`circle_comm_${dbId}`) : 0) || 0,
            (rId ? livekitCounts.get(`circle_comm_${rId}`) : 0) || 0,
            (rId ? livekitCounts.get(rId) : 0) || 0,
            (dbId ? livekitCounts.get(dbId) : 0) || 0,
            localCount,
            0
          );

          const rawAvatar = typeof r.avatar === 'string' ? r.avatar.trim() : '';
          const fallbackAvatar =
            defaultAvatarByLang.get(String(r.language || '').trim().toLowerCase()) ||
            '/mitrulu-logo.webp';
          const resolvedAvatar =
            rawAvatar && rawAvatar !== '/mitrulu-logo.webp' ? rawAvatar : fallbackAvatar;

          return {
            id: rId,
            roomId: rId,
            name: r.name,
            teluguTitle: r.teluguTitle,
            language: r.language || 'Telugu',
            type: r.type || 'audio',
            topic: r.topic || '',
            avatar: resolvedAvatar,
            isStopped: Boolean(r.isStopped),
            stoppedReason: r.stoppedReason || '',
            restrictions: {
              listenOnly: Boolean(r.restrictions?.listenOnly),
              disableVideo: Boolean(r.restrictions?.disableVideo),
              verifiedOnly: Boolean(r.restrictions?.verifiedOnly),
            },
            admins: r.admins || [],
            activeParticipants: liveCount,
            maxParticipants: r.maxParticipants || 50,
            costCoins: r.costCoins || 0,
            tags: r.tags || [],
          };
        });

        this.cachedRooms = mappedRooms;
        this.lastFetchAt = Date.now();
        return mappedRooms;
      } catch (err) {
        console.warn('[fetchCommunityRoomsWithCounts Error]:', err);
        return this.cachedRooms;
      } finally {
        this.inFlightFetch = null;
      }
    })();

    return this.inFlightFetch;
  }

  isUserPrivilegedForRoom(room: any, user?: { _id?: any; id?: any; email?: string } | null): boolean {
    if (!user) return false;
    const emailLower = user.email ? String(user.email).trim().toLowerCase() : '';
    if (emailLower && ADMIN_EMAILS.includes(emailLower)) {
      return true;
    }
    const uidLower = String(user._id || user.id || '').trim().toLowerCase();
    if (!uidLower) return false;
    return (
      Array.isArray(room?.admins) &&
      room.admins.some((a: string) => String(a).trim().toLowerCase() === uidLower)
    );
  }

  assertUserCanEnterRoom(
    room: any,
    userId: string,
    user?: { isVerified?: boolean; email?: string; _id?: any; id?: any } | null
  ): { isAdmin: boolean; restrictions: IMappedCommunityRestrictions } {
    const restrictions: IMappedCommunityRestrictions = {
      listenOnly: Boolean(room?.restrictions?.listenOnly),
      disableVideo: Boolean(room?.restrictions?.disableVideo),
      verifiedOnly: Boolean(room?.restrictions?.verifiedOnly),
    };
    const isAdmin = this.isUserPrivilegedForRoom(room, user || { id: userId });

    if (room?.isStopped) {
      const err: any = new Error(
        room.stoppedReason ||
          'ఈ కమ్యూనిటీ రూమ్ అడ్మిన్ ద్వారా తాత్కాలికంగా ఆపబడింది (This community group is currently on hold by admin).'
      );
      err.isStopped = true;
      err.statusCode = 403;
      throw err;
    }

    const canonicalRoomId = room?.roomId || room?.id || '';
    const dbBlocked = Array.isArray(room?.blockedUsers)
      ? room.blockedUsers.some((b: string) => String(b).trim() === String(userId).trim())
      : false;
    if (!isAdmin && (dbBlocked || (canonicalRoomId && communityRoomStoreService.isUserBlocked(canonicalRoomId, userId)))) {
      const err: any = new Error(
        'నిర్వాహకులు మిమ్మల్ని ఈ కమ్యూనిటీ గ్రూప్ నుండి నిరోధించారు (You have been restricted from this community group by admin).'
      );
      err.isBlocked = true;
      err.statusCode = 403;
      throw err;
    }

    if (restrictions.verifiedOnly && !isAdmin && !user?.isVerified) {
      const err: any = new Error(
        'ఈ కమ్యూనిటీ గ్రూప్‌లో చేరడానికి KYC (Blue Tick) ధృవీకరణ అవసరం (Only KYC-verified users can join this restricted community group).'
      );
      err.isVerifiedRestricted = true;
      err.statusCode = 403;
      throw err;
    }

    const maxCap = Number(room?.maxParticipants) || 0;
    if (canonicalRoomId && maxCap > 0 && !isAdmin) {
      const liveStoreRoom = communityRoomStoreService.getRoom(canonicalRoomId);
      const alreadySeated = liveStoreRoom.participants.has(String(userId));
      if (!alreadySeated && liveStoreRoom.participants.size >= maxCap) {
        const err: any = new Error(
          `ఈ కమ్యూనిటీ గ్రూప్ గరిష్ట పరిమితికి (${maxCap}) చేరుకుంది (This community group has reached max capacity).`
        );
        err.statusCode = 403;
        throw err;
      }
    }

    return { isAdmin, restrictions };
  }

  async joinRoom(userId: string, roomId: string) {
    let room = await this.roomRepo.findByRoomId(roomId);
    if (!room) {
      // Auto-create room if not found
      room = await this.roomRepo.create({
        roomId,
        name: 'Community Room',
        teluguTitle: 'కమ్యూనిటీ రూమ్',
        language: 'Telugu',
        type: 'audio',
        topic: '',
        avatar: '',
        isStopped: false,
        admins: [],
        tags: [],
        maxParticipants: 50,
        costCoins: 0,
      });
    }

    const user = await this.userRepo.findById(userId);
    if (!user) {
      const err: any = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const targetRoomId = room.roomId || roomId;
    if (room._id && targetRoomId) {
      communityRoomStoreService.registerAlias(room._id.toString(), targetRoomId);
    }
    if (Array.isArray((room as any).blockedUsers) && (room as any).blockedUsers.length > 0) {
      communityRoomStoreService.syncBlockedUsers(targetRoomId, (room as any).blockedUsers);
    }

    const { isAdmin, restrictions } = this.assertUserCanEnterRoom(room, userId, user);

    const uidStr = user._id.toString();
    const listenOnly = restrictions.listenOnly && !isAdmin;
    const disableVideo = restrictions.disableVideo && !isAdmin;

    communityRoomStoreService.join(targetRoomId, {
      id: uidStr,
      name: user.name || user.handle || 'Member',
      teluguName: user.teluguName,
      handle: user.handle || 'member',
      avatar: user.avatar || '',
      role: isAdmin ? 'admin' : listenOnly ? 'listener' : 'speaker',
      isMuted: listenOnly,
      isRestricted: listenOnly,
      isVideoOff: disableVideo,
      joinedAt: Date.now(),
    });

    const livekitRoomName = `circle_comm_${room.id || room.roomId}`;
    const token = await liveKitService.generateCommunityToken(
      user._id.toString(),
      user.name || user.handle || 'Member',
      livekitRoomName,
      { listenOnly, disableVideo }
    );

    return {
      success: true,
      room,
      roomName: livekitRoomName,
      token,
      serverUrl: LIVEKIT_URL,
      costCoins: room.costCoins || 0,
      remainingCoins: user.coins || 0,
      restrictions,
    };
  }

  getRoomActions(roomId: string, callerUserId?: string, isAdminCaller = false) {
    if (!roomId) {
      throw new Error('roomId is required');
    }

    const room = communityRoomStoreService.getRoom(roomId, callerUserId);
    const participants = communityRoomStoreService.getSortedParticipants(roomId, callerUserId);
    const canSeeBlocked =
      isAdminCaller ||
      (Boolean(callerUserId) &&
        (this.isUserRoomAdmin(roomId, callerUserId) ||
          (room.adminId && String(room.adminId).toLowerCase() === String(callerUserId).toLowerCase())));

    return {
      success: true,
      roomId,
      adminId: room.adminId,
      memberCount: participants.length,
      speakingCount: participants.filter((p) => !p.isMuted).length,
      participants,
      blockedUserIds: canSeeBlocked ? Array.from(room.blockedUserIds) : [],
    };
  }

  handleRoomAction(body: any) {
    const {
      roomId,
      action,
      participant,
      targetUserId,
      actorUserId,
      isPlatformAdmin,
      dbRoomAdmins,
      dbRoomRestrictions,
      dbBlockedUsers,
      dbIsStopped,
      dbStoppedReason,
      actorIsVerified,
    } = body;
    if (!roomId || !action) {
      throw new Error('roomId and action are required');
    }

    if (Array.isArray(dbBlockedUsers) && dbBlockedUsers.length > 0) {
      communityRoomStoreService.syncBlockedUsers(roomId, dbBlockedUsers);
    }

    const room = communityRoomStoreService.getRoom(roomId, actorUserId);
    const actorLower = actorUserId ? String(actorUserId).toLowerCase() : '';
    const isDbAdmin =
      Array.isArray(dbRoomAdmins) &&
      actorLower !== '' &&
      dbRoomAdmins.some((a: string) => String(a).toLowerCase() === actorLower);
    const isAuthorizedAdmin =
      Boolean(isPlatformAdmin) ||
      isDbAdmin ||
      this.isUserRoomAdmin(roomId, actorUserId) ||
      Boolean(room.adminId && actorLower && String(room.adminId).toLowerCase() === actorLower);

    const checkingUserId = participant?.id || actorUserId;
    if (!isAuthorizedAdmin && checkingUserId && room.blockedUserIds.has(checkingUserId)) {
      const err: any = new Error('You have been permanently blocked from this group call by the admin.');
      err.isBlocked = true;
      err.statusCode = 403;
      throw err;
    }

    const listenOnly = Boolean(dbRoomRestrictions?.listenOnly) && !isAuthorizedAdmin;
    const disableVideo = Boolean(dbRoomRestrictions?.disableVideo) && !isAuthorizedAdmin;

    const requireRoomAdmin = () => {
      if (!isAuthorizedAdmin) {
        const err: any = new Error('Forbidden: Room admin privileges required for this action');
        err.statusCode = 403;
        throw err;
      }
    };

    switch (action) {
      case 'join': {
        if (!participant || !participant.id) {
          throw new Error('participant data required');
        }
        if (dbIsStopped) {
          const err: any = new Error(dbStoppedReason || 'This community group is currently paused by admin.');
          err.isStopped = true;
          err.statusCode = 403;
          throw err;
        }
        const targetUidLower = String(participant.id).toLowerCase();
        const isTargetDbAdmin =
          Array.isArray(dbRoomAdmins) &&
          dbRoomAdmins.some((a: string) => String(a).toLowerCase() === targetUidLower);
        const isAdmin =
          Boolean(isPlatformAdmin) || isTargetDbAdmin || this.isUserRoomAdmin(roomId, participant.id);
        if (dbRoomRestrictions?.verifiedOnly && !isAdmin && !actorIsVerified) {
          const err: any = new Error('Only KYC-verified members can join this restricted community group.');
          err.statusCode = 403;
          throw err;
        }
        const enforceListenOnly = Boolean(dbRoomRestrictions?.listenOnly) && !isAdmin;
        const enforceNoVideo = Boolean(dbRoomRestrictions?.disableVideo) && !isAdmin;
        const result = communityRoomStoreService.join(roomId, {
          id: participant.id,
          name: participant.name || 'User',
          teluguName: participant.teluguName,
          handle: participant.handle || 'user',
          avatar: participant.avatar || '',
          role: isAdmin
            ? 'admin'
            : enforceListenOnly
              ? 'listener'
              : participant.role || (room.participants.size === 0 ? 'host' : 'speaker'),
          isMuted: enforceListenOnly ? true : Boolean(participant.isMuted),
          isRestricted: enforceListenOnly,
          isVideoOff: enforceNoVideo ? true : Boolean(participant.isVideoOff),
          joinedAt: Date.now(),
        });
        if (!result.success) {
          const err: any = new Error(result.error);
          err.isBlocked = result.isBlocked;
          err.statusCode = 403;
          throw err;
        }
        break;
      }

      case 'leave': {
        const uid = targetUserId || actorUserId;
        if (targetUserId && actorUserId && String(targetUserId) !== String(actorUserId)) {
          requireRoomAdmin();
        }
        if (uid) {
          communityRoomStoreService.leave(roomId, uid);
        }
        break;
      }

      case 'terminate': {
        requireRoomAdmin();
        communityRoomStoreService.clearRoom(roomId);
        break;
      }

      case 'self_mute': {
        const p = room.participants.get(actorUserId);
        if (p) {
          const wantsUnmute =
            body.isMuted === false || (body.isMuted === undefined && p.isMuted);
          if ((p.isRestricted || listenOnly) && wantsUnmute) {
            const err: any = new Error('Speaking is restricted in listen-only mode by the group admin.');
            err.statusCode = 403;
            throw err;
          }
          p.isMuted = listenOnly ? true : typeof body.isMuted === 'boolean' ? body.isMuted : !p.isMuted;
          p.lastSeen = Date.now();
        }
        break;
      }

      case 'self_video': {
        const p = room.participants.get(actorUserId);
        if (p) {
          const wantsCameraOn =
            body.isVideoOff === false || (body.isVideoOff === undefined && p.isVideoOff);
          if (disableVideo && wantsCameraOn) {
            const err: any = new Error('Camera / video is disabled in this room by admin restrictions.');
            err.statusCode = 403;
            throw err;
          }
          p.isVideoOff = disableVideo ? true : typeof body.isVideoOff === 'boolean' ? body.isVideoOff : !p.isVideoOff;
          p.lastSeen = Date.now();
        }
        break;
      }

      case 'mute': {
        requireRoomAdmin();
        if (!targetUserId) throw new Error('targetUserId required');
        const target = room.participants.get(targetUserId);
        if (target) {
          target.isMuted = true;
          target.isRestricted = true;
        }
        break;
      }

      case 'unmute': {
        requireRoomAdmin();
        if (!targetUserId) throw new Error('targetUserId required');
        const target = room.participants.get(targetUserId);
        if (target) {
          target.isMuted = false;
          target.isRestricted = false;
        }
        break;
      }

      case 'remove': {
        requireRoomAdmin();
        if (!targetUserId) throw new Error('targetUserId required');
        communityRoomStoreService.leave(roomId, targetUserId);
        break;
      }

      case 'block': {
        requireRoomAdmin();
        if (!targetUserId) throw new Error('targetUserId required');
        room.blockedUserIds.add(targetUserId);
        communityRoomStoreService.leave(roomId, targetUserId);
        break;
      }

      default:
        throw new Error(`Unknown action: ${action}`);
    }

    const participants = communityRoomStoreService.getSortedParticipants(roomId, actorUserId);
    return {
      success: true,
      action,
      adminId: room.adminId,
      memberCount: participants.length,
      speakingCount: participants.filter((p) => !p.isMuted).length,
      participants,
      blockedUserIds: Array.from(room.blockedUserIds),
    };
  }
}

export const communityRoomService = new CommunityRoomService();
