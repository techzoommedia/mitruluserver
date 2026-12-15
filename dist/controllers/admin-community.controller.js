"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCommunityController = exports.AdminCommunityController = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const database_1 = require("../config/database");
const community_room_model_1 = require("../models/community-room.model");
const community_room_repository_1 = require("../repositories/community-room.repository");
const community_room_service_1 = require("../services/community-room.service");
const room_store_service_1 = require("../services/room-store.service");
const indianLanguageGroups_1 = require("../data/indianLanguageGroups");
const user_model_1 = __importDefault(require("../models/user.model"));
const socket_manager_1 = require("../sockets/socket.manager");
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function normalizeRoomId(value) {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64);
}
function parseBoundedInt(raw, fallback, min, max) {
    const num = Number(raw);
    if (!Number.isFinite(num))
        return fallback;
    return Math.min(max, Math.max(min, Math.trunc(num)));
}
function normalizeTags(raw) {
    const list = Array.isArray(raw)
        ? raw
        : typeof raw === 'string'
            ? raw.split(',')
            : [];
    return Array.from(new Set(list
        .map((t) => String(t || '').trim())
        .filter(Boolean)
        .slice(0, 10)));
}
class AdminCommunityController {
    async resolveTargetUser(identifier) {
        const clean = String(identifier || '').replace(/^@/, '').trim();
        if (!clean)
            return null;
        const exactCI = new RegExp(`^${escapeRegExp(clean)}$`, 'i');
        const conditions = [{ mitraId: exactCI }, { handle: exactCI }];
        if (mongoose_1.default.Types.ObjectId.isValid(clean)) {
            conditions.unshift({ _id: clean });
        }
        return user_model_1.default.findOne({ $or: conditions })
            .select('_id name teluguName handle mitraId avatar')
            .lean();
    }
    async mapRoomsWithAdmins(dbRooms) {
        const rawUserKeys = new Set();
        for (const room of dbRooms) {
            if (Array.isArray(room?.admins)) {
                for (const a of room.admins) {
                    const clean = String(a || '').trim();
                    if (clean)
                        rawUserKeys.add(clean);
                }
            }
            if (Array.isArray(room?.blockedUsers)) {
                for (const b of room.blockedUsers) {
                    const clean = String(b || '').trim();
                    if (clean)
                        rawUserKeys.add(clean);
                }
            }
        }
        const userLookup = new Map();
        if (rawUserKeys.size > 0) {
            const objectIds = [];
            const handleRegexes = [];
            for (const entry of rawUserKeys) {
                if (mongoose_1.default.Types.ObjectId.isValid(entry)) {
                    objectIds.push(entry);
                }
                else {
                    const clean = entry.replace(/^@/, '').trim();
                    if (clean) {
                        handleRegexes.push(new RegExp(`^${escapeRegExp(clean)}$`, 'i'));
                    }
                }
            }
            const conditions = [];
            if (objectIds.length > 0)
                conditions.push({ _id: { $in: objectIds } });
            if (handleRegexes.length > 0) {
                conditions.push({ handle: { $in: handleRegexes } });
                conditions.push({ mitraId: { $in: handleRegexes } });
            }
            if (conditions.length > 0) {
                const users = await user_model_1.default.find({ $or: conditions })
                    .select('_id name teluguName handle mitraId avatar')
                    .lean();
                for (const u of users) {
                    const mapped = {
                        id: String(u._id),
                        name: u.name || u.handle || 'User',
                        teluguName: u.teluguName,
                        handle: u.mitraId || u.handle || '',
                        avatar: u.avatar || '',
                    };
                    userLookup.set(String(u._id).toLowerCase(), mapped);
                    if (u.handle)
                        userLookup.set(String(u.handle).toLowerCase(), mapped);
                    if (u.mitraId)
                        userLookup.set(String(u.mitraId).toLowerCase(), mapped);
                }
            }
        }
        return dbRooms.map((r) => {
            const rId = r.roomId || r.id || String(r._id || '');
            const admins = Array.isArray(r.admins) ? r.admins.map((a) => String(a)) : [];
            const blockedUsers = Array.isArray(r.blockedUsers)
                ? r.blockedUsers.map((b) => String(b))
                : [];
            const seenAdminIds = new Set();
            const adminUsers = [];
            const seenBlockedIds = new Set();
            const blockedUserDetails = [];
            for (const a of admins) {
                const key = a.replace(/^@/, '').trim().toLowerCase();
                const found = userLookup.get(key);
                if (found && !seenAdminIds.has(found.id)) {
                    seenAdminIds.add(found.id);
                    adminUsers.push(found);
                }
            }
            for (const b of blockedUsers) {
                const key = b.replace(/^@/, '').trim().toLowerCase();
                const found = userLookup.get(key);
                if (found && !seenBlockedIds.has(found.id)) {
                    seenBlockedIds.add(found.id);
                    blockedUserDetails.push(found);
                }
                else if (!seenBlockedIds.has(b) && b) {
                    seenBlockedIds.add(b);
                    blockedUserDetails.push({
                        id: b,
                        name: 'User',
                        handle: b.slice(0, 12),
                        avatar: '',
                    });
                }
            }
            const restrictions = {
                listenOnly: Boolean(r.restrictions?.listenOnly),
                disableVideo: Boolean(r.restrictions?.disableVideo),
                verifiedOnly: Boolean(r.restrictions?.verifiedOnly),
            };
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
                restrictions,
                blockedUsers,
                blockedUserDetails,
                admins,
                adminUsers,
                maxParticipants: r.maxParticipants || 50,
                costCoins: r.costCoins || 0,
                tags: Array.isArray(r.tags) ? r.tags : [],
            };
        });
    }
    emitRoomTermination(roomId, dbId) {
        if (dbId && roomId && dbId !== roomId) {
            room_store_service_1.communityRoomStoreService.registerAlias(dbId, roomId);
        }
        room_store_service_1.communityRoomStoreService.clearRoom(roomId);
        const canonical = room_store_service_1.communityRoomStoreService.getCanonicalId(roomId);
        const roomIds = Array.from(new Set([roomId, canonical, dbId].filter(Boolean)));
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
            socket_manager_1.socketManager.emitToRoom(`community_${rid}`, 'community:action', actionPayload);
            socket_manager_1.socketManager.emitToRoom(`circle_comm_${rid}`, 'community:action', actionPayload);
            socket_manager_1.socketManager.emitToRoom(rid, 'community:action', actionPayload);
            socket_manager_1.socketManager.emitToRoom(`community_${rid}`, 'community:participant_left', leftPayload);
            socket_manager_1.socketManager.emitToRoom(`circle_comm_${rid}`, 'community:participant_left', leftPayload);
            socket_manager_1.socketManager.emitToRoom(`circle_comm_${rid}`, 'call:ended', {
                roomName: `circle_comm_${rid}`,
            });
        }
    }
    async getCommunityRooms(_req, res) {
        try {
            if (!(0, database_1.isDatabaseConnected)()) {
                res.status(503).json({
                    success: false,
                    rooms: [],
                    error: 'Database unavailable',
                });
                return;
            }
            await community_room_service_1.communityRoomService.ensureDefaultCommunityRoomsSeeded();
            const dbRooms = community_room_service_1.communityRoomService.sortCommunityRooms(await community_room_repository_1.communityRoomRepository.findAll());
            const rooms = await this.mapRoomsWithAdmins(dbRooms);
            res.json({ success: true, rooms });
        }
        catch (error) {
            console.error('[AdminCommunityController getCommunityRooms error]:', error);
            res.status(500).json({
                success: false,
                rooms: [],
                error: error?.message || 'Failed to fetch community rooms',
            });
        }
    }
    async seedIndianLanguageRooms(_req, res) {
        try {
            if (!(0, database_1.isDatabaseConnected)()) {
                res.status(503).json({ success: false, rooms: [], error: 'Database unavailable' });
                return;
            }
            const { added } = await community_room_service_1.communityRoomService.ensureDefaultCommunityRoomsSeeded(true);
            await community_room_service_1.communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => { });
            socket_manager_1.socketManager.broadcastCommunityRooms(true).catch(() => { });
            const dbRooms = community_room_service_1.communityRoomService.sortCommunityRooms(await community_room_repository_1.communityRoomRepository.findAll());
            const rooms = await this.mapRoomsWithAdmins(dbRooms);
            res.json({ success: true, added, rooms });
        }
        catch (error) {
            console.error('[AdminCommunityController seedIndianLanguageRooms error]:', error);
            res.status(500).json({
                success: false,
                rooms: [],
                error: error?.message || 'Failed to seed Indian language community rooms',
            });
        }
    }
    async createCommunityRoom(req, res) {
        try {
            if (!(0, database_1.isDatabaseConnected)()) {
                res.status(503).json({ success: false, error: 'Database unavailable' });
                return;
            }
            const { roomId: rawRoomId, name, teluguTitle, language, type, topic, avatar, maxParticipants, costCoins, tags, admins: rawAdmins, restrictions: rawRestrictions, } = req.body || {};
            const cleanName = typeof name === 'string' ? name.trim() : '';
            if (!cleanName) {
                res.status(400).json({ success: false, error: 'Group English title (name) is required' });
                return;
            }
            const cleanTeluguTitle = typeof teluguTitle === 'string' && teluguTitle.trim() ? teluguTitle.trim() : cleanName;
            const requestedId = typeof rawRoomId === 'string' ? normalizeRoomId(rawRoomId) : '';
            let resolvedRoomId = requestedId;
            if (!resolvedRoomId) {
                const baseSlug = normalizeRoomId(cleanName);
                const candidate = baseSlug ? (baseSlug.startsWith('comm_') ? baseSlug : `comm_${baseSlug}`) : '';
                resolvedRoomId = candidate && candidate.length > 5 ? candidate : `comm_${Date.now().toString(36)}`;
            }
            const duplicate = await community_room_repository_1.communityRoomRepository.findByRoomId(resolvedRoomId);
            if (duplicate) {
                if (requestedId) {
                    res.status(409).json({ success: false, error: `Community group "${resolvedRoomId}" already exists` });
                    return;
                }
                resolvedRoomId = `${resolvedRoomId.slice(0, 52)}_${Date.now().toString(36)}`;
            }
            const resolvedType = type === 'video' ? 'video' : 'audio';
            const resolvedLanguage = typeof language === 'string' && language.trim() ? language.trim().slice(0, 60) : 'Telugu';
            const matchingLanguageSeed = indianLanguageGroups_1.INDIAN_LANGUAGE_GROUPS.find((g) => g.name.toLowerCase() === resolvedLanguage.toLowerCase());
            const resolvedTopic = typeof topic === 'string' ? topic.trim().slice(0, 400) : '';
            const rawAvatar = typeof avatar === 'string' ? avatar.trim() : '';
            const resolvedAvatar = rawAvatar && rawAvatar !== '/mitrulu-logo.webp'
                ? rawAvatar
                : matchingLanguageSeed?.avatar || '/mitrulu-logo.webp';
            const resolvedMaxParticipants = parseBoundedInt(maxParticipants, 50, 2, 500);
            const resolvedCostCoins = parseBoundedInt(costCoins, 0, 0, 50000);
            const resolvedTags = normalizeTags(tags);
            const adminIds = [];
            const adminInputList = Array.isArray(rawAdmins)
                ? rawAdmins
                : typeof rawAdmins === 'string'
                    ? rawAdmins.split(',')
                    : [];
            for (const entry of adminInputList) {
                const cleanEntry = String(entry || '').trim();
                if (!cleanEntry)
                    continue;
                const user = await this.resolveTargetUser(cleanEntry);
                if (user?._id && !adminIds.includes(String(user._id))) {
                    adminIds.push(String(user._id));
                }
            }
            const resolvedRestrictions = {
                listenOnly: Boolean(rawRestrictions?.listenOnly),
                disableVideo: Boolean(rawRestrictions?.disableVideo),
                verifiedOnly: Boolean(rawRestrictions?.verifiedOnly),
            };
            const created = await community_room_repository_1.communityRoomRepository.create({
                roomId: resolvedRoomId,
                name: cleanName,
                teluguTitle: cleanTeluguTitle,
                language: resolvedLanguage,
                type: resolvedType,
                topic: resolvedTopic,
                avatar: resolvedAvatar,
                isStopped: false,
                stoppedReason: '',
                restrictions: resolvedRestrictions,
                blockedUsers: [],
                admins: adminIds,
                tags: resolvedTags,
                maxParticipants: resolvedMaxParticipants,
                costCoins: resolvedCostCoins,
            });
            await community_room_service_1.communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => { });
            socket_manager_1.socketManager.broadcastCommunityRooms(true).catch(() => { });
            const [mappedRoom] = await this.mapRoomsWithAdmins([
                created.toObject ? created.toObject() : created,
            ]);
            res.status(201).json({ success: true, room: mappedRoom });
        }
        catch (error) {
            console.error('[AdminCommunityController createCommunityRoom error]:', error);
            res.status(500).json({
                success: false,
                error: error?.message || 'Failed to create community room',
            });
        }
    }
    async deleteCommunityRoom(req, res) {
        try {
            if (!(0, database_1.isDatabaseConnected)()) {
                res.status(503).json({ success: false, error: 'Database unavailable' });
                return;
            }
            const rawRoomId = String(req.params?.roomId || req.body?.roomId || req.query?.roomId || '').trim();
            if (!rawRoomId) {
                res.status(400).json({ success: false, error: 'roomId is required' });
                return;
            }
            const existingRoom = await community_room_repository_1.communityRoomRepository.findByRoomId(rawRoomId);
            if (!existingRoom) {
                res.status(404).json({ success: false, error: 'Community room not found' });
                return;
            }
            const canonicalRoomId = existingRoom.roomId || rawRoomId;
            const dbRoomId = existingRoom._id ? String(existingRoom._id) : undefined;
            this.emitRoomTermination(canonicalRoomId, dbRoomId);
            await community_room_model_1.CommunityRoomModel.findByIdAndDelete(existingRoom._id);
            await community_room_service_1.communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => { });
            socket_manager_1.socketManager.broadcastCommunityRooms(true).catch(() => { });
            res.json({ success: true, deletedRoomId: canonicalRoomId });
        }
        catch (error) {
            console.error('[AdminCommunityController deleteCommunityRoom error]:', error);
            res.status(500).json({
                success: false,
                error: error?.message || 'Failed to delete community room',
            });
        }
    }
    async updateCommunityRoom(req, res) {
        try {
            if (!(0, database_1.isDatabaseConnected)()) {
                res.status(503).json({ success: false, error: 'Database unavailable' });
                return;
            }
            const { roomId, action, targetUserId, name, teluguTitle, language, type, avatar, topic, maxParticipants, costCoins, tags, isStopped, stoppedReason, restrictions, } = req.body || {};
            if (!roomId || typeof roomId !== 'string') {
                res.status(400).json({ success: false, error: 'roomId is required' });
                return;
            }
            const existingRoom = await community_room_repository_1.communityRoomRepository.findByRoomId(roomId.trim());
            if (!existingRoom) {
                res.status(404).json({ success: false, error: 'Community room not found' });
                return;
            }
            const canonicalRoomId = existingRoom.roomId || roomId.trim();
            const dbRoomId = existingRoom._id ? String(existingRoom._id) : undefined;
            let updatedRoomDoc = existingRoom.toObject ? existingRoom.toObject() : existingRoom;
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
                updatedRoomDoc = await community_room_model_1.CommunityRoomModel.findByIdAndUpdate(existingRoom._id, { $addToSet: { admins: String(targetUser._id) } }, { new: true }).lean();
            }
            else if (action === 'remove_admin') {
                const cleanTarget = typeof targetUserId === 'string' ? targetUserId.trim() : '';
                if (!cleanTarget) {
                    res.status(400).json({ success: false, error: 'targetUserId is required' });
                    return;
                }
                const pullCandidates = new Set([cleanTarget, cleanTarget.replace(/^@/, '')]);
                const targetUser = await this.resolveTargetUser(cleanTarget);
                if (targetUser) {
                    pullCandidates.add(String(targetUser._id));
                    if (targetUser.handle)
                        pullCandidates.add(String(targetUser.handle));
                    if (targetUser.mitraId)
                        pullCandidates.add(String(targetUser.mitraId));
                }
                updatedRoomDoc = await community_room_model_1.CommunityRoomModel.findByIdAndUpdate(existingRoom._id, { $pull: { admins: { $in: Array.from(pullCandidates) } } }, { new: true }).lean();
            }
            else if (action === 'stop_call') {
                this.emitRoomTermination(canonicalRoomId, dbRoomId);
            }
            else if (action === 'block_user') {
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
                const targetId = String(targetUser._id);
                const adminPullCandidates = [
                    targetId,
                    ...(targetUser.handle ? [String(targetUser.handle)] : []),
                    ...(targetUser.mitraId ? [String(targetUser.mitraId)] : []),
                ];
                updatedRoomDoc = await community_room_model_1.CommunityRoomModel.findByIdAndUpdate(existingRoom._id, {
                    $addToSet: { blockedUsers: targetId },
                    $pull: { admins: { $in: adminPullCandidates } },
                }, { new: true }).lean();
                if (dbRoomId && canonicalRoomId !== dbRoomId) {
                    room_store_service_1.communityRoomStoreService.registerAlias(dbRoomId, canonicalRoomId);
                }
                room_store_service_1.communityRoomStoreService.blockUser(canonicalRoomId, targetId);
                const remainingParticipants = room_store_service_1.communityRoomStoreService.getSortedParticipants(canonicalRoomId);
                const roomIds = Array.from(new Set([canonicalRoomId, dbRoomId].filter(Boolean)));
                for (const rid of roomIds) {
                    const blockPayload = {
                        roomId: rid,
                        action: 'block',
                        targetUserId: targetId,
                        participants: remainingParticipants,
                        memberCount: remainingParticipants.length,
                    };
                    socket_manager_1.socketManager.emitToRoom(`community_${rid}`, 'community:action', blockPayload);
                    socket_manager_1.socketManager.emitToRoom(`circle_comm_${rid}`, 'community:action', blockPayload);
                    socket_manager_1.socketManager.emitToRoom(rid, 'community:action', blockPayload);
                    socket_manager_1.socketManager.emitToRoom(`community_${rid}`, 'community:participant_left', {
                        roomId: rid,
                        userId: targetId,
                        participants: remainingParticipants,
                        memberCount: remainingParticipants.length,
                    });
                    socket_manager_1.socketManager.emitToRoom(`circle_comm_${rid}`, 'community:participant_left', {
                        roomId: rid,
                        userId: targetId,
                        participants: remainingParticipants,
                        memberCount: remainingParticipants.length,
                    });
                }
            }
            else if (action === 'unblock_user') {
                const cleanTarget = typeof targetUserId === 'string' ? targetUserId.trim() : '';
                if (!cleanTarget) {
                    res.status(400).json({ success: false, error: 'targetUserId is required' });
                    return;
                }
                const pullCandidates = new Set([cleanTarget, cleanTarget.replace(/^@/, '')]);
                const targetUser = await this.resolveTargetUser(cleanTarget);
                if (targetUser) {
                    pullCandidates.add(String(targetUser._id));
                    if (targetUser.handle)
                        pullCandidates.add(String(targetUser.handle));
                    if (targetUser.mitraId)
                        pullCandidates.add(String(targetUser.mitraId));
                }
                updatedRoomDoc = await community_room_model_1.CommunityRoomModel.findByIdAndUpdate(existingRoom._id, { $pull: { blockedUsers: { $in: Array.from(pullCandidates) } } }, { new: true }).lean();
                if (dbRoomId && canonicalRoomId !== dbRoomId) {
                    room_store_service_1.communityRoomStoreService.registerAlias(dbRoomId, canonicalRoomId);
                }
                for (const candidate of pullCandidates) {
                    room_store_service_1.communityRoomStoreService.unblockUser(canonicalRoomId, candidate);
                }
            }
            else {
                const updates = {};
                if (typeof name === 'string' && name.trim())
                    updates.name = name.trim();
                if (typeof teluguTitle === 'string' && teluguTitle.trim())
                    updates.teluguTitle = teluguTitle.trim();
                if (typeof language === 'string' && language.trim())
                    updates.language = language.trim().slice(0, 60);
                if (type === 'audio' || type === 'video')
                    updates.type = type;
                if (typeof avatar === 'string')
                    updates.avatar = avatar.trim() || '/mitrulu-logo.webp';
                if (typeof topic === 'string')
                    updates.topic = topic.trim().slice(0, 400);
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
                }
                else if (typeof stoppedReason === 'string') {
                    updates.stoppedReason = stoppedReason.trim();
                }
                if (restrictions && typeof restrictions === 'object') {
                    const prevRestrictions = existingRoom.restrictions || {};
                    updates.restrictions = {
                        listenOnly: typeof restrictions.listenOnly === 'boolean'
                            ? restrictions.listenOnly
                            : Boolean(prevRestrictions.listenOnly),
                        disableVideo: typeof restrictions.disableVideo === 'boolean'
                            ? restrictions.disableVideo
                            : Boolean(prevRestrictions.disableVideo),
                        verifiedOnly: typeof restrictions.verifiedOnly === 'boolean'
                            ? restrictions.verifiedOnly
                            : Boolean(prevRestrictions.verifiedOnly),
                    };
                }
                if (Object.keys(updates).length === 0) {
                    res.status(400).json({ success: false, error: 'No valid update fields or action provided' });
                    return;
                }
                updatedRoomDoc = await community_room_model_1.CommunityRoomModel.findByIdAndUpdate(existingRoom._id, { $set: updates }, { new: true }).lean();
                if (updates.isStopped === true) {
                    this.emitRoomTermination(canonicalRoomId, dbRoomId);
                }
                else if (updates.restrictions) {
                    if (dbRoomId && canonicalRoomId !== dbRoomId) {
                        room_store_service_1.communityRoomStoreService.registerAlias(dbRoomId, canonicalRoomId);
                    }
                    const adminsList = Array.isArray(updatedRoomDoc?.admins)
                        ? updatedRoomDoc.admins.map((a) => String(a))
                        : [];
                    const syncedParticipants = room_store_service_1.communityRoomStoreService.applyRestrictions(canonicalRoomId, adminsList, updates.restrictions);
                    if (syncedParticipants.length > 0) {
                        const roomIds = Array.from(new Set([canonicalRoomId, dbRoomId].filter(Boolean)));
                        for (const rid of roomIds) {
                            const syncPayload = {
                                roomId: rid,
                                action: 'sync',
                                participants: syncedParticipants,
                                memberCount: syncedParticipants.length,
                                restrictions: updates.restrictions,
                            };
                            socket_manager_1.socketManager.emitToRoom(`community_${rid}`, 'community:action', syncPayload);
                            socket_manager_1.socketManager.emitToRoom(`circle_comm_${rid}`, 'community:action', syncPayload);
                            socket_manager_1.socketManager.emitToRoom(rid, 'community:action', syncPayload);
                        }
                    }
                }
            }
            await community_room_service_1.communityRoomService.fetchCommunityRoomsWithCounts(true).catch(() => { });
            socket_manager_1.socketManager.broadcastCommunityRooms(true).catch(() => { });
            const [mappedRoom] = await this.mapRoomsWithAdmins([updatedRoomDoc]);
            res.json({ success: true, room: mappedRoom });
        }
        catch (error) {
            console.error('[AdminCommunityController updateCommunityRoom error]:', error);
            res.status(500).json({
                success: false,
                error: error?.message || 'Failed to update community room',
            });
        }
    }
}
exports.AdminCommunityController = AdminCommunityController;
exports.adminCommunityController = new AdminCommunityController();
