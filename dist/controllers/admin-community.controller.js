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
const user_model_1 = __importDefault(require("../models/user.model"));
const socket_manager_1 = require("../sockets/socket.manager");
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
        const rawAdmins = new Set();
        for (const room of dbRooms) {
            if (Array.isArray(room?.admins)) {
                for (const a of room.admins) {
                    const clean = String(a || '').trim();
                    if (clean)
                        rawAdmins.add(clean);
                }
            }
        }
        const userLookup = new Map();
        if (rawAdmins.size > 0) {
            const objectIds = [];
            const handleRegexes = [];
            for (const entry of rawAdmins) {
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
            const seenUserIds = new Set();
            const adminUsers = [];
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
            const dbRooms = await community_room_repository_1.communityRoomRepository.findAll();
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
    async updateCommunityRoom(req, res) {
        try {
            if (!(0, database_1.isDatabaseConnected)()) {
                res.status(503).json({ success: false, error: 'Database unavailable' });
                return;
            }
            const { roomId, action, targetUserId, name, teluguTitle, avatar, topic, isStopped, stoppedReason, } = req.body || {};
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
            else {
                const updates = {};
                if (typeof name === 'string' && name.trim())
                    updates.name = name.trim();
                if (typeof teluguTitle === 'string' && teluguTitle.trim())
                    updates.teluguTitle = teluguTitle.trim();
                if (typeof avatar === 'string')
                    updates.avatar = avatar.trim();
                if (typeof topic === 'string')
                    updates.topic = topic.trim();
                if (typeof isStopped === 'boolean') {
                    updates.isStopped = isStopped;
                    updates.stoppedReason = isStopped
                        ? (typeof stoppedReason === 'string' ? stoppedReason.trim() : '')
                        : '';
                }
                else if (typeof stoppedReason === 'string') {
                    updates.stoppedReason = stoppedReason.trim();
                }
                if (Object.keys(updates).length === 0) {
                    res.status(400).json({ success: false, error: 'No valid update fields or action provided' });
                    return;
                }
                updatedRoomDoc = await community_room_model_1.CommunityRoomModel.findByIdAndUpdate(existingRoom._id, { $set: updates }, { new: true }).lean();
                if (updates.isStopped === true) {
                    this.emitRoomTermination(canonicalRoomId, dbRoomId);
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
