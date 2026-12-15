"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.communityRoomStoreService = exports.CommunityRoomStoreService = void 0;
const PARTICIPANT_STALE_TIMEOUT_MS = 45000;
const EMPTY_ROOM_GC_MS = 5 * 60 * 1000;
class CommunityRoomStoreService {
    rooms = new Map();
    roomAliases = new Map();
    registerAlias(alias, canonicalRoomId) {
        if (alias && canonicalRoomId && alias !== canonicalRoomId) {
            this.roomAliases.set(alias, canonicalRoomId);
            if (this.rooms.has(alias)) {
                const aliasRoom = this.rooms.get(alias);
                const canonicalRoom = this.getOrCreateRoom(canonicalRoomId, aliasRoom.adminId);
                for (const [uid, p] of aliasRoom.participants.entries()) {
                    canonicalRoom.participants.set(uid, p);
                }
                for (const buid of aliasRoom.blockedUserIds) {
                    canonicalRoom.blockedUserIds.add(buid);
                }
                this.rooms.delete(alias);
            }
        }
    }
    getCanonicalId(roomId) {
        const clean = String(roomId || '').replace(/^circle_comm_/, '');
        return this.roomAliases.get(clean) || this.roomAliases.get(roomId) || clean;
    }
    resolveRoomId(roomId) {
        const clean = String(roomId || '').replace(/^circle_comm_/, '');
        return this.roomAliases.get(clean) || this.roomAliases.get(roomId) || clean;
    }
    getOrCreateRoom(roomId, initialAdminId) {
        const rId = this.resolveRoomId(roomId);
        const now = Date.now();
        if (!this.rooms.has(rId)) {
            this.rooms.set(rId, {
                participants: new Map(),
                blockedUserIds: new Set(),
                adminId: initialAdminId || '',
                lastActivityAt: now,
            });
        }
        const room = this.rooms.get(rId);
        room.lastActivityAt = now;
        if (initialAdminId && !room.adminId) {
            room.adminId = initialAdminId;
        }
        return room;
    }
    pruneStale(roomId, room) {
        const now = Date.now();
        for (const [userId, participant] of room.participants.entries()) {
            if (now - participant.lastSeen > PARTICIPANT_STALE_TIMEOUT_MS) {
                room.participants.delete(userId);
            }
        }
        if (room.participants.size > 0) {
            room.lastActivityAt = now;
        }
        else if (room.blockedUserIds.size === 0 && now - room.lastActivityAt > EMPTY_ROOM_GC_MS) {
            this.rooms.delete(roomId);
        }
    }
    gcIdleRooms() {
        const now = Date.now();
        for (const [rId, room] of this.rooms.entries()) {
            if (room.participants.size === 0 && room.blockedUserIds.size === 0 && now - room.lastActivityAt > EMPTY_ROOM_GC_MS) {
                this.rooms.delete(rId);
            }
        }
    }
    getRoom(roomId, callerUserId, initialAdminId) {
        const rId = this.resolveRoomId(roomId);
        const room = this.getOrCreateRoom(rId, initialAdminId);
        if (callerUserId && room.participants.has(callerUserId)) {
            room.participants.get(callerUserId).lastSeen = Date.now();
        }
        this.pruneStale(rId, room);
        return room;
    }
    join(roomId, participant) {
        if (!roomId || !participant?.id) {
            return { success: false, isBlocked: false, error: 'Invalid room or participant' };
        }
        this.gcIdleRooms();
        const rId = this.resolveRoomId(roomId);
        const room = this.getOrCreateRoom(rId, participant.role === 'admin' ? participant.id : undefined);
        if (room.blockedUserIds.has(participant.id)) {
            return { success: false, isBlocked: true, error: 'User is blocked from this room' };
        }
        const role = participant.role || (room.participants.size === 0 ? 'host' : 'speaker');
        const full = {
            ...participant,
            role,
            lastSeen: Date.now(),
        };
        room.participants.set(participant.id, full);
        this.pruneStale(rId, room);
        return { success: true, participant: full, room };
    }
    leave(roomId, userId) {
        if (!roomId || !userId)
            return;
        const rId = this.resolveRoomId(roomId);
        const cleanUid = String(userId);
        const room = this.rooms.get(rId);
        if (!room)
            return;
        room.participants.delete(cleanUid);
        for (const [id, p] of room.participants.entries()) {
            if (id === cleanUid || p.id === cleanUid || (p.handle && p.handle === cleanUid)) {
                room.participants.delete(id);
            }
        }
        this.pruneStale(rId, room);
        if (room.participants.size === 0 && room.blockedUserIds.size === 0) {
            this.rooms.delete(rId);
        }
    }
    removeUserFromAllRooms(userId) {
        const affectedRooms = [];
        if (!userId)
            return affectedRooms;
        const cleanUid = String(userId);
        for (const [roomId, room] of this.rooms.entries()) {
            let removed = false;
            if (room.participants.has(cleanUid)) {
                room.participants.delete(cleanUid);
                removed = true;
            }
            for (const [id, p] of room.participants.entries()) {
                if (id === cleanUid || p.id === cleanUid || (p.handle && p.handle === cleanUid)) {
                    room.participants.delete(id);
                    removed = true;
                }
            }
            if (removed) {
                this.pruneStale(roomId, room);
                if (room.participants.size === 0 && room.blockedUserIds.size === 0) {
                    this.rooms.delete(roomId);
                }
                affectedRooms.push(roomId);
            }
        }
        return affectedRooms;
    }
    heartbeat(roomId, userId) {
        if (!roomId)
            return false;
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        if (!room)
            return false;
        let found = false;
        if (userId && room.participants.has(userId)) {
            room.participants.get(userId).lastSeen = Date.now();
            room.lastActivityAt = Date.now();
            found = true;
        }
        this.pruneStale(rId, room);
        return found;
    }
    getParticipantCount(roomId) {
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        if (!room)
            return 0;
        this.pruneStale(rId, room);
        return room.participants.size;
    }
    getSortedParticipants(roomId, callerUserId) {
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        if (!room)
            return [];
        if (callerUserId && room.participants.has(callerUserId)) {
            room.participants.get(callerUserId).lastSeen = Date.now();
        }
        this.pruneStale(rId, room);
        const list = Array.from(room.participants.values());
        const priority = { admin: 0, host: 1, speaker: 2, listener: 3 };
        return list.sort((a, b) => (priority[a.role] ?? 4) - (priority[b.role] ?? 4));
    }
    clearRoom(roomId) {
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        if (room) {
            room.participants.clear();
            if (room.blockedUserIds.size === 0) {
                this.rooms.delete(rId);
            }
        }
    }
    syncBlockedUsers(roomId, blockedUsers = []) {
        const rId = this.resolveRoomId(roomId);
        const cleanBlocked = blockedUsers.map((id) => String(id).trim()).filter(Boolean);
        const existing = this.rooms.get(rId);
        if (!existing && cleanBlocked.length === 0)
            return;
        const room = existing || this.getOrCreateRoom(rId);
        for (const uid of cleanBlocked) {
            room.blockedUserIds.add(uid);
            this.leave(rId, uid);
        }
    }
    blockUser(roomId, userId) {
        if (!roomId || !userId)
            return;
        const rId = this.resolveRoomId(roomId);
        const room = this.getOrCreateRoom(rId);
        room.blockedUserIds.add(String(userId).trim());
        this.leave(rId, userId);
    }
    unblockUser(roomId, userId) {
        if (!roomId || !userId)
            return;
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        if (!room)
            return;
        room.blockedUserIds.delete(String(userId).trim());
        if (room.participants.size === 0 && room.blockedUserIds.size === 0) {
            this.rooms.delete(rId);
        }
    }
    isUserBlocked(roomId, userId) {
        if (!roomId || !userId)
            return false;
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        return Boolean(room?.blockedUserIds.has(String(userId).trim()));
    }
    applyRestrictions(roomId, adminIds, restrictions) {
        const rId = this.resolveRoomId(roomId);
        const room = this.rooms.get(rId);
        if (!room)
            return [];
        const adminSet = new Set(adminIds.map((a) => String(a).toLowerCase()));
        for (const p of room.participants.values()) {
            const isRoomAdmin = p.role === 'admin' || adminSet.has(String(p.id).toLowerCase());
            if (isRoomAdmin)
                continue;
            if (typeof restrictions.listenOnly === 'boolean') {
                p.isRestricted = restrictions.listenOnly;
                if (restrictions.listenOnly) {
                    p.isMuted = true;
                    p.role = 'listener';
                }
                else if (p.role === 'listener') {
                    p.role = 'speaker';
                }
            }
            if (restrictions.disableVideo === true) {
                p.isVideoOff = true;
            }
        }
        return this.getSortedParticipants(rId);
    }
}
exports.CommunityRoomStoreService = CommunityRoomStoreService;
exports.communityRoomStoreService = new CommunityRoomStoreService();
