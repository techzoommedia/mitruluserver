import mongoose from 'mongoose';
import { groupMessageRepository } from '../repositories/group-message.repository';
import { IGroupMessage, GroupMediaType, GroupMessageModel } from '../models/group-message.model';
import { socketManager } from '../sockets/socket.manager';
import { messageService } from './message.service';
import { UserModel } from '../models/user.model';
import { ChatGroupModel, IChatGroup } from '../models/chat-group.model';
import { isDatabaseConnected } from '../config/database';
import {
  INDIAN_LANGUAGE_GROUPS,
  INDIAN_LANGUAGE_GROUP_ORDER,
} from '../data/indianLanguageGroups';

export interface GroupItem {
  id: string;
  name: string;
  teluguName: string;
  description: string;
  avatar: string;
  isPublic: boolean;
  category: string;
  memberCount: number;
  isMember?: boolean;
  isHold?: boolean;
  holdReason?: string;
  heldAt?: string | null;
  heldBy?: string;
  rules?: string;
  admins?: string[];
  lastMessage?: {
    text: string;
    senderName: string;
    timestamp: number;
  };
}

export interface SendGroupMessageDTO {
  id?: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  senderHandle?: string;
  senderTeluguName?: string;
  text: string;
  mediaUrl?: string;
  mediaType?: GroupMediaType;
  timestamp?: number;
  type?: 'text' | 'coin_transfer' | 'custom_gift';
  coinAmount?: number;
  giftId?: string;
  giftData?: any;
}

export class GroupMessageService {
  private seedingPromise: Promise<void> | null = null;
  private hasSeededDefaultGroups = false;

  constructor(private readonly dbCheck: () => boolean = isDatabaseConnected) {}

  /**
   * Seed all 23 default community public groups (22 Official Scheduled Indian Languages + English)
   * and upgrade legacy /mitrulu-logo.webp avatars to dedicated /groups/<id>.webp emblems cleanly.
   */
  async ensureDefaultGroupSeeded(): Promise<void> {
    if (!this.dbCheck() || this.hasSeededDefaultGroups) return;
    if (this.seedingPromise) return this.seedingPromise;

    this.seedingPromise = (async () => {
      try {
        const seedIds = INDIAN_LANGUAGE_GROUPS.map((g) => g.id);
        const existingDocs = await ChatGroupModel.find({ id: { $in: seedIds } })
          .select('id avatar')
          .lean();
        const existingSet = new Set(existingDocs.map((d: any) => String(d.id).toLowerCase()));
        const missing = INDIAN_LANGUAGE_GROUPS.filter((g) => !existingSet.has(g.id));

        if (missing.length > 0) {
          await ChatGroupModel.insertMany(missing, { ordered: false }).catch((err: any) => {
            if (err?.code !== 11000 && !err?.writeErrors) {
              throw err;
            }
          });
        }

        const defaultAvatarById = new Map(INDIAN_LANGUAGE_GROUPS.map((g) => [g.id, g.avatar]));
        const avatarUpgrades = existingDocs
          .filter((d: any) => !d.avatar || d.avatar === '/mitrulu-logo.webp')
          .map((d: any) => {
            const targetAvatar = defaultAvatarById.get(String(d.id).toLowerCase());
            if (!targetAvatar) return null;
            return {
              updateOne: {
                filter: { id: d.id },
                update: { $set: { avatar: targetAvatar } },
              },
            };
          })
          .filter(Boolean);

        if (avatarUpgrades.length > 0 && typeof ChatGroupModel.bulkWrite === 'function') {
          await ChatGroupModel.bulkWrite(avatarUpgrades as any, { ordered: false }).catch(() => {});
        }
        this.hasSeededDefaultGroups = true;
      } catch (err) {
        console.warn('[GroupMessageService] Error seeding default language groups:', err);
      } finally {
        this.seedingPromise = null;
      }
    })();

    return this.seedingPromise;
  }

  /**
   * Resolve canonical candidate IDs for a user (lowercased set + preferred canonical _id)
   */
  private async getUserIdentityCandidates(userId?: string): Promise<{
    canonicalId: string;
    candidatesLower: Set<string>;
    candidatesRaw: string[];
    dbUser: any;
  }> {
    const cleanId = String(userId || '').trim();
    if (!cleanId) {
      return { canonicalId: '', candidatesLower: new Set(), candidatesRaw: [], dbUser: null };
    }

    let dbUser: any = null;
    if (this.dbCheck()) {
      dbUser = await messageService.resolveUser(cleanId).catch(() => null);
    }

    const rawList = messageService.getCanonicalIdsForUser(cleanId, dbUser);
    const canonicalId = dbUser?._id ? dbUser._id.toString() : cleanId;
    if (canonicalId && !rawList.includes(canonicalId)) {
      rawList.unshift(canonicalId);
    }

    return {
      canonicalId,
      candidatesLower: new Set(rawList.map((s) => s.toLowerCase())),
      candidatesRaw: rawList,
      dbUser,
    };
  }

  /**
   * Build MongoDB $or conditions matching both ObjectIds and case-insensitive handles/mitraIds
   */
  private buildMemberMatchConditions(memberIds: string[]): any[] {
    const objectIds: mongoose.Types.ObjectId[] = [];
    const stringIdsSet = new Set<string>();

    for (const rawMid of memberIds) {
      const mid = String(rawMid || '').trim();
      if (!mid) continue;
      if (mongoose.Types.ObjectId.isValid(mid)) {
        objectIds.push(new mongoose.Types.ObjectId(mid));
      } else {
        const cleanHandle = mid.replace(/^@/, '').trim();
        if (cleanHandle) {
          stringIdsSet.add(cleanHandle);
        }
      }
    }

    const memberMatchOr: any[] = [];
    if (objectIds.length > 0) {
      memberMatchOr.push({ _id: { $in: objectIds } });
    }
    if (stringIdsSet.size > 0) {
      const regexList = Array.from(stringIdsSet).map(
        (val) => new RegExp(`^${val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      );
      memberMatchOr.push({ handle: { $in: regexList } });
      memberMatchOr.push({ mitraId: { $in: regexList } });
    }

    return memberMatchOr;
  }

  /**
   * Determine if a DB user record matches a stored member/admin identifier
   */
  private doesUserMatchMemberId(user: any, rawMemberId: string): boolean {
    if (!user || !rawMemberId) return false;
    const rawLower = String(rawMemberId).trim().toLowerCase();
    const cleanLower = rawLower.replace(/^@/, '');
    const uidLower = user._id ? String(user._id).toLowerCase() : '';
    const handleLower = user.handle ? String(user.handle).toLowerCase().replace(/^@/, '') : '';
    const mitraLower = user.mitraId ? String(user.mitraId).toLowerCase().replace(/^@/, '') : '';
    return (
      (Boolean(uidLower) && uidLower === rawLower) ||
      (Boolean(handleLower) && (handleLower === rawLower || handleLower === cleanLower)) ||
      (Boolean(mitraLower) && (mitraLower === rawLower || mitraLower === cleanLower))
    );
  }

  /**
   * Batch-reconcile stored group member IDs against actual non-banned UserModel accounts,
   * returning exact deduplicated real member counts and pruning orphaned/deleted user IDs.
   */
  private async reconcileActiveMemberCounts(groups: any[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const allIds: string[] = [];

    for (const grp of groups) {
      const ids = this.collectGroupMemberIds(grp);
      if (ids.length === 0) {
        counts.set(String(grp.id), 0);
      } else {
        allIds.push(...ids);
      }
    }

    if (allIds.length === 0 || !this.dbCheck()) {
      return counts;
    }

    const memberMatchOr = this.buildMemberMatchConditions(Array.from(new Set(allIds)));
    if (memberMatchOr.length === 0) {
      for (const grp of groups) counts.set(String(grp.id), 0);
      return counts;
    }

    let activeUsers: any[] = [];
    try {
      activeUsers = await UserModel.find({
        moderationStatus: { $ne: 'banned' },
        $or: memberMatchOr,
      })
        .select('_id handle mitraId')
        .sort({})
        .skip(0)
        .limit(10000)
        .lean();
    } catch (err) {
      console.warn('[GroupMessageService] Active member lookup fallback:', err);
      for (const grp of groups) {
        counts.set(String(grp.id), this.collectGroupMemberIds(grp).length);
      }
      return counts;
    }

    for (const grp of groups) {
      const groupId = String(grp.id);
      const rawMembers = Array.isArray(grp.members) ? grp.members : [];
      const rawIds = this.collectGroupMemberIds(grp);
      const matchedCanonicalIds = new Set<string>();

      for (const mid of rawIds) {
        for (const u of activeUsers) {
          if (this.doesUserMatchMemberId(u, mid)) {
            matchedCanonicalIds.add(String(u._id));
          }
        }
      }

      counts.set(groupId, matchedCanonicalIds.size);

      // Clean orphaned / deleted / banned IDs from grp.members asynchronously
      const orphanMemberIds = rawMembers.filter(
        (mid: string) => !activeUsers.some((u) => this.doesUserMatchMemberId(u, mid))
      );
      if (orphanMemberIds.length > 0 && typeof ChatGroupModel.updateOne === 'function') {
        ChatGroupModel.updateOne(
          { id: groupId.toLowerCase() },
          { $pull: { members: { $in: orphanMemberIds } } }
        ).catch(() => {});
      }
    }

    return counts;
  }

  /**
   * Collect deduplicated real member + admin IDs stored on a group document
   */
  private collectGroupMemberIds(grp: any): string[] {
    if (!grp) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of [...(grp.members || []), ...(grp.admins || [])]) {
      const val = String(raw || '').trim();
      if (!val) continue;
      const lower = val.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        result.push(val);
      }
    }
    return result;
  }

  /**
   * Check whether a user has explicitly joined (or administers) the specified group
   */
  async isUserGroupMember(groupOrId: string | any, userId?: string): Promise<boolean> {
    const cleanUserId = String(userId || '').trim();
    if (!cleanUserId) return false;

    let grp = typeof groupOrId === 'string' ? null : groupOrId;
    if (!grp) {
      if (!this.dbCheck()) return false;
      const slug = String(groupOrId).toLowerCase().trim();
      if (!slug) return false;
      grp = await ChatGroupModel.findOne({ id: slug }).select('id members admins').lean();
    }
    if (!grp) return false;

    const groupMemberIds = this.collectGroupMemberIds(grp);
    if (groupMemberIds.length === 0) return false;

    const groupMemberLower = new Set(groupMemberIds.map((id) => id.toLowerCase()));
    if (groupMemberLower.has(cleanUserId.toLowerCase())) {
      return true;
    }

    const { candidatesLower } = await this.getUserIdentityCandidates(cleanUserId);
    for (const candidate of candidatesLower) {
      if (groupMemberLower.has(candidate)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Explicit opt-in: user joins a group to unlock messages, live socket room, and member list
   */
  async joinGroup(
    groupId: string,
    userId: string
  ): Promise<{ groupId: string; isMember: boolean; memberCount: number; group?: any }> {
    const cleanUserId = String(userId || '').trim();
    if (!cleanUserId) {
      const authErr: any = new Error('Login required to join a group');
      authErr.statusCode = 401;
      throw authErr;
    }

    if (!this.dbCheck()) {
      const dbErr: any = new Error('Database temporarily unavailable.');
      dbErr.statusCode = 503;
      dbErr.code = 'DB_UNAVAILABLE';
      throw dbErr;
    }

    await this.ensureDefaultGroupSeeded();
    const slug = (groupId || 'telugu').toLowerCase().trim();
    const { canonicalId, dbUser } = await this.getUserIdentityCandidates(cleanUserId);
    if (!dbUser && mongoose.Types.ObjectId.isValid(cleanUserId)) {
      const staleErr: any = new Error('User account not found. Please log in again.');
      staleErr.statusCode = 401;
      staleErr.code = 'ACCOUNT_NOT_FOUND';
      throw staleErr;
    }
    if (dbUser?.moderationStatus === 'banned') {
      const banErr: any = new Error('Your account cannot join groups.');
      banErr.statusCode = 403;
      throw banErr;
    }

    const memberIdToStore = canonicalId || cleanUserId;

    const updated = await ChatGroupModel.findOneAndUpdate(
      { id: slug },
      { $addToSet: { members: memberIdToStore } },
      { new: true }
    ).lean();

    if (!updated) {
      const notFoundErr: any = new Error(`Group "${slug}" not found`);
      notFoundErr.statusCode = 404;
      throw notFoundErr;
    }

    const countsMap = await this.reconcileActiveMemberCounts([updated]);
    const memberCount = countsMap.get(String(updated.id)) ?? this.collectGroupMemberIds(updated).length;

    try {
      const io = socketManager.getIO();
      const userRoom = `user_${memberIdToStore}`;
      const rawRoom = `user_${cleanUserId}`;
      io.in([userRoom, rawRoom]).socketsJoin(`group_${slug}`);
      io.emit('group:updated', {
        group: {
          id: slug,
          memberCount,
        },
      });
    } catch {}

    return {
      groupId: slug,
      isMember: true,
      memberCount,
      group: {
        ...updated,
        memberCount,
        isMember: true,
      },
    };
  }

  /**
   * User explicitly leaves a group and stops receiving its live messages
   */
  async leaveGroup(
    groupId: string,
    userId: string
  ): Promise<{ groupId: string; isMember: boolean; memberCount: number }> {
    const cleanUserId = String(userId || '').trim();
    if (!cleanUserId) {
      const authErr: any = new Error('Login required to leave a group');
      authErr.statusCode = 401;
      throw authErr;
    }

    if (!this.dbCheck()) {
      const dbErr: any = new Error('Database temporarily unavailable.');
      dbErr.statusCode = 503;
      dbErr.code = 'DB_UNAVAILABLE';
      throw dbErr;
    }

    const slug = (groupId || 'telugu').toLowerCase().trim();
    const { canonicalId, candidatesRaw } = await this.getUserIdentityCandidates(cleanUserId);
    const pullIds = Array.from(new Set([cleanUserId, canonicalId, ...candidatesRaw].filter(Boolean)));

    const updated = await ChatGroupModel.findOneAndUpdate(
      { id: slug },
      { $pull: { members: { $in: pullIds } } },
      { new: true }
    ).lean();

    if (!updated) {
      const notFoundErr: any = new Error(`Group "${slug}" not found`);
      notFoundErr.statusCode = 404;
      throw notFoundErr;
    }

    const countsMap = await this.reconcileActiveMemberCounts([updated]);
    const memberCount = countsMap.get(String(updated.id)) ?? this.collectGroupMemberIds(updated).length;

    try {
      const io = socketManager.getIO();
      const rooms = pullIds.map((id) => `user_${id}`);
      io.in(rooms).socketsLeave(`group_${slug}`);
      io.emit('group:updated', {
        group: {
          id: slug,
          memberCount,
        },
      });
    } catch {}

    return {
      groupId: slug,
      isMember: false,
      memberCount,
    };
  }

  /**
   * List all available groups with accurate real member counts and viewer opt-in membership status
   */
  async getGroups(viewerUserId?: string): Promise<GroupItem[]> {
    if (!this.dbCheck()) {
      return INDIAN_LANGUAGE_GROUPS.map((g) => ({
        ...g,
        memberCount: 0,
        isMember: false,
      }));
    }

    await this.ensureDefaultGroupSeeded();

    const dbGroups = await ChatGroupModel.find({}).sort({ createdAt: 1 }).lean();
    dbGroups.sort((a: any, b: any) => {
      const idxA = INDIAN_LANGUAGE_GROUP_ORDER.get(String(a.id).toLowerCase());
      const idxB = INDIAN_LANGUAGE_GROUP_ORDER.get(String(b.id).toLowerCase());
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    });

    const { candidatesLower: viewerIdsLower } = viewerUserId
      ? await this.getUserIdentityCandidates(viewerUserId)
      : { candidatesLower: new Set<string>() };

    const activeCountsByGroup = await this.reconcileActiveMemberCounts(dbGroups);

    const groups: GroupItem[] = await Promise.all(
      dbGroups.map(async (grp) => {
        const groupMemberIds = this.collectGroupMemberIds(grp);
        const reconciledCount = activeCountsByGroup.get(String(grp.id));
        const memberCount = typeof reconciledCount === 'number' ? reconciledCount : groupMemberIds.length;
        const isMember =
          memberCount > 0 &&
          viewerIdsLower.size > 0 &&
          groupMemberIds.some((mid) => viewerIdsLower.has(mid.toLowerCase()));

        // Only expose lastMessage snippet to explicit members
        const latestMsg = isMember ? await groupMessageRepository.getLatestMessage(grp.id) : null;

        const seededDefault = INDIAN_LANGUAGE_GROUPS.find((g) => g.id === String(grp.id).toLowerCase());
        const resolvedAvatar =
          grp.avatar && grp.avatar !== '/mitrulu-logo.webp'
            ? grp.avatar
            : seededDefault?.avatar || grp.avatar || '/mitrulu-logo.webp';

        return {
          id: grp.id,
          name: grp.name,
          teluguName: grp.teluguName,
          description: grp.description,
          avatar: resolvedAvatar,
          isPublic: grp.isPublic,
          category: grp.category,
          isHold: Boolean(grp.isHold),
          holdReason: grp.holdReason,
          heldAt: grp.heldAt ? new Date(grp.heldAt).toISOString() : null,
          heldBy: grp.heldBy,
          rules: grp.rules,
          admins: grp.admins || [],
          memberCount,
          isMember,
          lastMessage:
            isMember && latestMsg
              ? {
                  text: latestMsg.text,
                  senderName: latestMsg.senderName,
                  timestamp: latestMsg.timestamp,
                }
              : undefined,
        };
      })
    );

    return groups;
  }

  /**
   * Fetch paginated message history for a group (strictly restricted to joined members unless admin bypass)
   */
  async getMessages(
    groupId: string,
    limit = 50,
    before?: number,
    viewerUserId?: string,
    options?: { bypassMembership?: boolean }
  ): Promise<IGroupMessage[]> {
    const slug = (groupId || 'telugu').toLowerCase().trim();

    if (!options?.bypassMembership) {
      const allowed = await this.isUserGroupMember(slug, viewerUserId);
      if (!allowed) {
        const err: any = new Error('Please join this group to view its messages.');
        err.statusCode = 403;
        err.code = 'GROUP_MEMBERSHIP_REQUIRED';
        throw err;
      }
    }

    let excludeForIds: string[] | undefined;
    if (viewerUserId) {
      const dbUser = this.dbCheck()
        ? await messageService.resolveUser(String(viewerUserId).trim()).catch(() => null)
        : null;
      excludeForIds = messageService.getCanonicalIdsForUser(String(viewerUserId).trim(), dbUser);
    }
    return await groupMessageRepository.findMessagesByGroup(slug, limit, before, excludeForIds);
  }

  /**
   * Send a new message to a group and broadcast to joined members in real time
   */
  async sendGroupMessage(dto: SendGroupMessageDTO, exceptSocketId?: string): Promise<IGroupMessage> {
    const targetGroupId = (dto.groupId || 'telugu').toLowerCase().trim();

    const grp = await ChatGroupModel.findOne({ id: targetGroupId }).lean();
    if (grp && grp.isHold) {
      const holdErr: any = new Error(
        grp.holdReason || 'ఈ గ్రూప్ ప్రస్తుతం అడ్మినిస్ట్రేటర్ ద్వారా తాత్కాలికంగా హోల్డ్‌లో ఉంచబడింది (This group is temporarily on hold)'
      );
      holdErr.isHold = true;
      holdErr.statusCode = 403;
      throw holdErr;
    }

    const isMember = await this.isUserGroupMember(grp || targetGroupId, dto.senderId);
    if (!isMember) {
      const joinErr: any = new Error('Please join this group before sending messages.');
      joinErr.statusCode = 403;
      joinErr.code = 'GROUP_MEMBERSHIP_REQUIRED';
      throw joinErr;
    }

    const messageId = dto.id || `gmsg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const timestamp = dto.timestamp || Date.now();

    // Idempotency guard: if client sent the same message ID over both socket and REST, return existing
    if (dto.id) {
      const existing = await groupMessageRepository.findMessageById(messageId);
      if (existing) {
        return existing;
      }
    }

    let created: IGroupMessage;
    const hasGift = Boolean(dto.giftId || dto.giftData);
    const parsedCoins = Number(dto.coinAmount);
    const hasCoins = Number.isFinite(parsedCoins) && parsedCoins > 0;
    const resolvedType =
      dto.type === 'coin_transfer' || dto.type === 'custom_gift'
        ? dto.type
        : hasGift
        ? 'custom_gift'
        : hasCoins
        ? 'coin_transfer'
        : 'text';
    const resolvedCoinAmount = hasCoins ? Math.floor(parsedCoins) : 0;
    const resolvedText =
      String(dto.text || '').trim() ||
      (resolvedType === 'coin_transfer' && resolvedCoinAmount > 0
        ? `Gifted ${resolvedCoinAmount} Coins to the community 🪙`
        : resolvedType === 'custom_gift'
        ? String(dto.giftData?.name || dto.giftData?.teluguName || 'Telugu Gift 🎁')
        : '');

    const dbSender = this.dbCheck() && dto.senderId
      ? await messageService.resolveUser(String(dto.senderId).trim()).catch(() => null)
      : null;

    try {
      created = await groupMessageRepository.createMessage({
        id: messageId,
        groupId: targetGroupId,
        senderId: dbSender ? String(dbSender._id) : dto.senderId,
        senderName: dbSender?.name || dto.senderName || 'Mitrulu Member',
        senderAvatar: dbSender ? (dbSender.avatar || '') : (dto.senderAvatar || ''),
        senderHandle: dbSender?.mitraId || dbSender?.handle || dto.senderHandle || '',
        senderTeluguName: dbSender?.teluguName || dbSender?.name || dto.senderTeluguName || '',
        text: resolvedText,
        mediaUrl: dto.mediaUrl || '',
        mediaType: dto.mediaType,
        timestamp,
        type: resolvedType,
        coinAmount: resolvedCoinAmount,
        ...(dto.giftId ? { giftId: String(dto.giftId) } : {}),
        ...(dto.giftData ? { giftData: dto.giftData } : {}),
      });
    } catch (err: any) {
      if (err?.code === 11000 && dto.id) {
        const existing = await groupMessageRepository.findMessageById(messageId);
        if (existing) return existing;
      }
      throw err;
    }

    const serialized = created.toObject ? created.toObject() : created;

    // Real-time broadcast to all connected clients in the group room
    try {
      const room = `group_${dto.groupId || 'telugu'}`;
      if (exceptSocketId) {
        socketManager.getIO().to(room).except(exceptSocketId).emit('group:message', {
          groupId: dto.groupId || 'telugu',
          message: serialized,
        });
      } else {
        socketManager.getIO().to(room).emit('group:message', {
          groupId: dto.groupId || 'telugu',
          message: serialized,
        });
      }
    } catch (err) {
      console.warn('[GroupMessageService] Socket broadcast error:', err);
    }

    return created;
  }

  /**
   * Ensure only the original sender can modify/delete their own group message
   */
  private async assertGroupMessageSender(
    myId: string,
    msg: any,
    action: string
  ): Promise<{ dbMe: any; myIdsList: string[] }> {
    const cleanMyId = String(myId).trim();
    const dbMe = await messageService.resolveUser(cleanMyId);
    const myIdsList = messageService.getCanonicalIdsForUser(cleanMyId, dbMe);
    const myIdsLower = new Set(myIdsList.map((s) => s.toLowerCase()));

    const msgSenderId = String(msg.senderId || '').toLowerCase();
    const msgSenderHandle = String(msg.senderHandle || '').toLowerCase().replace(/^@/, '');
    const isSender = myIdsLower.has(msgSenderId) || (msgSenderHandle && myIdsLower.has(msgSenderHandle));
    if (!isSender) {
      throw new Error(`Forbidden: Only the sender can ${action} this message`);
    }

    return { dbMe, myIdsList };
  }

  /**
   * Edit a sent group message (sender only)
   */
  async editGroupMessage(
    myId: string,
    messageId: string,
    newText: string
  ): Promise<any> {
    const trimmed = String(newText || '').trim();
    if (!trimmed) {
      throw new Error('Updated message text is required');
    }

    const msg = await groupMessageRepository.findMessageById(messageId);
    if (!msg) {
      throw new Error('Message not found');
    }

    if (
      msg.type === 'coin_transfer' ||
      msg.type === 'custom_gift' ||
      Boolean((msg as any).coinAmount) ||
      Boolean((msg as any).giftId)
    ) {
      throw new Error('Forbidden: Coin transfers and gift sharing messages cannot be edited');
    }

    await this.assertGroupMessageSender(myId, msg, 'edit');

    const editedAt = Date.now();
    const updated = await groupMessageRepository.updateMessageText(messageId, trimmed, editedAt);
    const gid = (msg.groupId || 'telugu').toLowerCase();
    const room = `group_${gid}`;

    try {
      socketManager.getIO().to(room).emit('group:message-edited', {
        groupId: gid,
        messageId,
        text: trimmed,
        isEdited: true,
        editedAt,
        message: updated || { ...msg, text: trimmed, isEdited: true, editedAt },
      });
    } catch (err) {
      console.warn('[GroupMessageService] Socket edit broadcast error:', err);
    }

    return updated;
  }

  /**
   * Unsend a group message for everyone (sender only)
   */
  async unsendGroupMessage(
    myId: string,
    messageId: string
  ): Promise<{ success: boolean; messageId: string; deletedCount: number }> {
    const msg = await groupMessageRepository.findMessageById(messageId);
    if (!msg) {
      return { success: true, messageId, deletedCount: 0 };
    }

    if (
      msg.type === 'coin_transfer' ||
      msg.type === 'custom_gift' ||
      Boolean((msg as any).coinAmount) ||
      Boolean((msg as any).giftId)
    ) {
      throw new Error('Forbidden: Coin transfers and gift sharing messages cannot be unsent');
    }

    await this.assertGroupMessageSender(myId, msg, 'unsend');

    const deletedCount = await groupMessageRepository.deleteMessageById(messageId);
    const gid = (msg.groupId || 'telugu').toLowerCase();
    const room = `group_${gid}`;

    try {
      socketManager.getIO().to(room).emit('group:message-unsent', {
        groupId: gid,
        messageId,
      });
    } catch (err) {
      console.warn('[GroupMessageService] Socket unsend broadcast error:', err);
    }

    return { success: true, messageId, deletedCount };
  }

  /**
   * Delete a group message only from the sender's side (sender only)
   */
  async deleteGroupMessageForMe(
    myId: string,
    messageId: string
  ): Promise<{ success: boolean; messageId: string }> {
    const msg = await groupMessageRepository.findMessageById(messageId);
    if (!msg) {
      return { success: true, messageId };
    }

    const cleanMyId = String(myId).trim();
    const { dbMe, myIdsList } = await this.assertGroupMessageSender(cleanMyId, msg, 'delete');

    await groupMessageRepository.markDeletedForUser(messageId, myIdsList);

    const gid = (msg.groupId || 'telugu').toLowerCase();
    try {
      socketManager.emitToUser(cleanMyId, 'group:message-deleted-for-me', {
        groupId: gid,
        messageId,
      });
      if (dbMe?._id) {
        socketManager.emitToUser(String(dbMe._id), 'group:message-deleted-for-me', {
          groupId: gid,
          messageId,
        });
      }
    } catch {}

    return { success: true, messageId };
  }

  /**
   * Admin: List all groups with detailed analytics
   */
  async getAllGroupsAdmin(): Promise<any[]> {
    if (!this.dbCheck()) {
      return INDIAN_LANGUAGE_GROUPS.map((g) => ({
        ...g,
        memberCount: 0,
        totalMessages: 0,
        uniqueParticipantsCount: 0,
        adminUsers: [],
      }));
    }

    await this.ensureDefaultGroupSeeded();
    const dbGroups = await ChatGroupModel.find({}).sort({ createdAt: -1 }).lean();

    return await Promise.all(
      dbGroups.map(async (grp) => {
        const [totalMessages, latestMsg, uniqueParticipants] = await Promise.all([
          groupMessageRepository.countMessages(grp.id),
          groupMessageRepository.getLatestMessage(grp.id),
          GroupMessageModel.distinct('senderId', { groupId: grp.id }),
        ]);

        const memberCount = this.collectGroupMemberIds(grp).length;

        const adminIds = Array.isArray(grp.admins) ? grp.admins : [];
        let adminUsers: any[] = [];
        if (adminIds.length > 0) {
          const foundAdmins = await UserModel.find({ _id: { $in: adminIds } })
            .select('_id name teluguName handle mitraId avatar')
            .lean()
            .catch(() => []);
          adminUsers = foundAdmins.map((u: any) => ({
            id: u._id.toString(),
            name: u.name || 'Admin',
            teluguName: u.teluguName,
            handle: u.mitraId || u.handle || '',
            avatar: u.avatar || '',
          }));
        }

        return {
          ...grp,
          admins: adminIds,
          adminUsers,
          totalMessages,
          uniqueParticipantsCount: uniqueParticipants.length,
          memberCount,
          calculatedMemberCount: memberCount,
          lastActiveAt: latestMsg ? new Date(latestMsg.timestamp).toISOString() : grp.updatedAt,
        };
      })
    );
  }

  /**
   * Admin: Create a new chat group
   */
  async createGroup(data: {
    id: string;
    name: string;
    teluguName: string;
    description?: string;
    avatar?: string;
    category?: string;
    isPublic?: boolean;
    rules?: string;
    customMemberCount?: number;
  }): Promise<IChatGroup> {
    const slug = data.id.toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-');
    if (!slug) {
      throw new Error('Valid group slug ID is required (e.g. cinema, hyderabad)');
    }

    const existing = await ChatGroupModel.findOne({ id: slug });
    if (existing) {
      throw new Error(`Group with ID "${slug}" already exists`);
    }

    const newGroup = await ChatGroupModel.create({
      id: slug,
      name: data.name.trim(),
      teluguName: data.teluguName.trim(),
      description: data.description?.trim() || '',
      avatar: data.avatar?.trim() || '/mitrulu-logo.webp',
      category: data.category?.trim() || 'Community',
      isPublic: data.isPublic !== false,
      rules: data.rules?.trim() || '',
      customMemberCount: data.customMemberCount || 0,
      isHold: false,
    });

    try {
      socketManager.getIO().emit('group:created', { group: newGroup.toObject() });
    } catch {}

    return newGroup;
  }

  /**
   * Admin: Update group details
   */
  async updateGroup(groupId: string, data: Partial<IChatGroup>): Promise<IChatGroup> {
    const group = await ChatGroupModel.findOne({ id: groupId.toLowerCase().trim() });
    if (!group) {
      throw new Error(`Group "${groupId}" not found`);
    }

    if (data.name !== undefined) group.name = data.name.trim();
    if (data.teluguName !== undefined) group.teluguName = data.teluguName.trim();
    if (data.description !== undefined) group.description = data.description.trim();
    if (data.avatar !== undefined) group.avatar = data.avatar.trim();
    if (data.category !== undefined) group.category = data.category.trim();
    if (data.isPublic !== undefined) group.isPublic = Boolean(data.isPublic);
    if (data.rules !== undefined) group.rules = data.rules.trim();
    if (data.customMemberCount !== undefined) group.customMemberCount = Number(data.customMemberCount);

    await group.save();

    try {
      socketManager.getIO().emit('group:updated', { group: group.toObject() });
    } catch {}

    return group;
  }

  /**
   * Admin: Promote a user (by ID, handle, or mitraId) to Group Admin
   */
  async promoteAdmin(groupId: string, identifier: string): Promise<IChatGroup> {
    const slug = groupId.toLowerCase().trim();
    const cleanTarget = String(identifier || '').trim().replace(/^@/, '');
    if (!cleanTarget) {
      throw new Error('User ID, @handle, or Mitra ID is required');
    }

    const group = await ChatGroupModel.findOne({ id: slug });
    if (!group) {
      throw new Error(`Group "${groupId}" not found`);
    }

    const dbUser = await messageService.resolveUser(cleanTarget);
    if (!dbUser || !dbUser._id) {
      throw new Error(`User "${cleanTarget}" not found`);
    }

    const resolvedId = dbUser._id.toString();
    const admins = Array.isArray(group.admins) ? [...group.admins] : [];
    const members = Array.isArray((group as any).members) ? [...(group as any).members] : [];
    let dirty = false;
    if (!admins.includes(resolvedId)) {
      admins.push(resolvedId);
      group.admins = admins;
      dirty = true;
    }
    if (!members.includes(resolvedId)) {
      members.push(resolvedId);
      (group as any).members = members;
      dirty = true;
    }
    if (dirty) {
      await group.save();
    }

    try {
      socketManager.getIO().emit('group:updated', { group: group.toObject() });
    } catch {}

    return group;
  }

  /**
   * Admin: Remove a user from Group Admins
   */
  async removeAdmin(groupId: string, targetUserId: string): Promise<IChatGroup> {
    const slug = groupId.toLowerCase().trim();
    const cleanTarget = String(targetUserId || '').trim();
    const group = await ChatGroupModel.findOne({ id: slug });
    if (!group) {
      throw new Error(`Group "${groupId}" not found`);
    }

    group.admins = (group.admins || []).filter((id) => String(id) !== cleanTarget);
    await group.save();

    try {
      socketManager.getIO().emit('group:updated', { group: group.toObject() });
    } catch {}

    return group;
  }

  /**
   * Admin: Toggle temporary hold / pause status on a group
   */
  async toggleGroupHold(groupId: string, isHold: boolean, holdReason?: string, adminActor?: string): Promise<IChatGroup> {
    const group = await ChatGroupModel.findOne({ id: groupId.toLowerCase().trim() });
    if (!group) {
      throw new Error(`Group "${groupId}" not found`);
    }

    group.isHold = Boolean(isHold);
    group.holdReason = isHold
      ? (holdReason?.trim() || 'అడ్మిన్ ద్వారా తాత్కాలికంగా హోల్డ్‌లో ఉంచబడింది (Temporarily placed on hold by administrator)')
      : '';
    group.heldAt = isHold ? new Date() : null;
    group.heldBy = isHold ? (adminActor || 'Admin') : '';

    await group.save();

    const room = `group_${group.id}`;
    try {
      socketManager.getIO().emit('group:hold-changed', {
        groupId: group.id,
        isHold: group.isHold,
        holdReason: group.holdReason,
      });
      socketManager.getIO().to(room).emit('group:hold-changed', {
        groupId: group.id,
        isHold: group.isHold,
        holdReason: group.holdReason,
      });
    } catch {}

    return group;
  }

  /**
   * Admin: Delete a group
   */
  async deleteGroup(groupId: string): Promise<void> {
    const slug = groupId.toLowerCase().trim();
    if (slug === 'telugu') {
      throw new Error('Default public Telugu community group cannot be deleted');
    }

    const group = await ChatGroupModel.findOne({ id: slug });
    if (!group) {
      throw new Error(`Group "${slug}" not found`);
    }

    await ChatGroupModel.deleteOne({ id: slug });

    try {
      socketManager.getIO().emit('group:deleted', { groupId: slug });
    } catch {}
  }

  /**
   * Admin: Clear all messages in a group
   */
  async clearGroupMessages(groupId: string): Promise<number> {
    const slug = groupId.toLowerCase().trim();
    const result = await GroupMessageModel.deleteMany({ groupId: slug });
    const room = `group_${slug}`;
    try {
      socketManager.getIO().to(room).emit('group:messages-cleared', { groupId: slug });
    } catch {}
    return result.deletedCount || 0;
  }

  /**
   * Get actual joined members of a chat group with scroll-based pagination and search
   */
  async getGroupMembers(
    groupId: string,
    options: { page?: number; limit?: number; q?: string; viewerUserId?: string; bypassMembership?: boolean } = {}
  ): Promise<{
    members: any[];
    totalMembers: number;
    page: number;
    limit: number;
    hasMore: boolean;
  }> {
    const slug = (groupId || 'telugu').toLowerCase().trim();
    const page = Math.max(1, parseInt(String(options.page || 1), 10));
    const limit = Math.min(Math.max(1, parseInt(String(options.limit || 20), 10)), 60);

    if (!this.dbCheck()) {
      return {
        members: [],
        totalMembers: 0,
        page,
        limit,
        hasMore: false,
      };
    }

    await this.ensureDefaultGroupSeeded();

    const grp = await ChatGroupModel.findOne({ id: slug }).select('id members admins').lean().catch(() => null);
    if (!grp) {
      return { members: [], totalMembers: 0, page, limit, hasMore: false };
    }

    if (!options.bypassMembership) {
      const allowed = await this.isUserGroupMember(grp, options.viewerUserId);
      if (!allowed) {
        const err: any = new Error('Please join this group to view group members.');
        err.statusCode = 403;
        err.code = 'GROUP_MEMBERSHIP_REQUIRED';
        throw err;
      }
    }

    const memberIds = this.collectGroupMemberIds(grp);
    if (memberIds.length === 0) {
      return {
        members: [],
        totalMembers: 0,
        page,
        limit,
        hasMore: false,
      };
    }

    const memberMatchOr = this.buildMemberMatchConditions(memberIds);

    if (memberMatchOr.length === 0) {
      return { members: [], totalMembers: 0, page, limit, hasMore: false };
    }

    const skip = (page - 1) * limit;
    const andClauses: any[] = [
      { moderationStatus: { $ne: 'banned' } },
      { $or: memberMatchOr },
    ];

    if (options.q && typeof options.q === 'string' && options.q.trim()) {
      const cleanQ = options.q.replace(/^@/, '').trim();
      const regex = new RegExp(cleanQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      andClauses.push({
        $or: [
          { name: regex },
          { teluguName: regex },
          { handle: regex },
          { mitraId: regex },
          { location: regex },
          { bio: regex },
        ],
      });
    }

    const filter = { $and: andClauses };

    const onlineUserIds = new Set(
      socketManager.getOnlineUserIds().map((id: string) => String(id).toLowerCase())
    );

    const [totalMembers, dbUsers] = await Promise.all([
      UserModel.countDocuments(filter),
      UserModel.find(filter)
        .select('name teluguName handle mitraId avatar bio teluguBio location isVerified role isAdmin lastSeen createdAt')
        .sort({ isVerified: -1, lastSeen: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    if (totalMembers === 0 && !options.q && Array.isArray((grp as any).members) && (grp as any).members.length > 0) {
      if (typeof ChatGroupModel.updateOne === 'function') {
        ChatGroupModel.updateOne(
          { id: slug },
          { $pull: { members: { $in: (grp as any).members } } }
        ).catch(() => {});
      }
      try {
        socketManager.getIO().emit('group:updated', {
          group: { id: slug, memberCount: 0 },
        });
      } catch {}
    }

    const groupAdminSet = new Set((grp?.admins || []).map((a: string) => String(a).toLowerCase()));

    const members = dbUsers.map((u: any) => {
      const uid = u._id ? u._id.toString() : '';
      const handleClean = (u.handle || u.mitraId || '').toLowerCase();
      const isOnline = onlineUserIds.has(uid.toLowerCase()) || (handleClean ? onlineUserIds.has(handleClean) : false);
      const isGroupAdmin = groupAdminSet.has(uid.toLowerCase()) || Boolean(u.isAdmin) || u.role === 'admin';

      return {
        id: uid,
        _id: uid,
        name: u.name,
        teluguName: u.teluguName || u.name,
        handle: u.mitraId || u.handle || uid,
        mitraId: u.mitraId || u.handle || uid,
        avatar: u.avatar || '',
        bio: u.bio || '',
        teluguBio: u.teluguBio || '',
        location: u.location || 'హైదరాబాద్',
        isVerified: Boolean(u.isVerified),
        role: isGroupAdmin ? 'admin' : 'member',
        isOnline,
        lastSeen: u.lastSeen || null,
        joinedAt: u.createdAt || null,
      };
    });

    return {
      members,
      totalMembers,
      page,
      limit,
      hasMore: skip + dbUsers.length < totalMembers,
    };
  }
}

export const groupMessageService = new GroupMessageService();

