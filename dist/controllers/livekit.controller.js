"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.livekitController = exports.LivekitController = void 0;
const livekit_server_sdk_1 = require("livekit-server-sdk");
const env_1 = require("../config/env");
const community_room_model_1 = require("../models/community-room.model");
const call_session_repository_1 = require("../repositories/call-session.repository");
const user_service_1 = require("../services/user.service");
class LivekitController {
    async getToken(req, res) {
        try {
            const authenticatedUserId = req.userId;
            if (!authenticatedUserId) {
                res.status(401).json({ error: 'Authentication required for LiveKit access' });
                return;
            }
            if (!env_1.LIVEKIT_API_KEY || !env_1.LIVEKIT_API_SECRET || !env_1.LIVEKIT_URL) {
                res.status(503).json({ error: 'LiveKit credentials are not configured on server' });
                return;
            }
            const { roomName, participantName } = req.body || {};
            const cleanRoomName = typeof roomName === 'string' ? roomName.trim() : '';
            if (!cleanRoomName) {
                res.status(400).json({ error: 'Room name is required' });
                return;
            }
            // Verify user is authorized for either the community room or the 1:1 CallSession
            const stripped = cleanRoomName.replace(/^circle_comm_/, '');
            const communityRoom = await community_room_model_1.CommunityRoomModel.findOne({
                $or: [{ roomId: cleanRoomName }, { roomId: stripped }],
            })
                .select('roomId isStopped stoppedReason')
                .lean();
            if (communityRoom) {
                if (communityRoom.isStopped) {
                    res.status(403).json({
                        error: communityRoom.stoppedReason || 'This room is currently paused by admin.',
                    });
                    return;
                }
            }
            else {
                const session = await call_session_repository_1.callSessionRepository.findByCallOrRoom(undefined, cleanRoomName);
                if (!session ||
                    session.status === 'ended' ||
                    session.status === 'declined' ||
                    session.status === 'timeout' ||
                    (String(session.callerId) !== String(authenticatedUserId) &&
                        String(session.targetUserId) !== String(authenticatedUserId))) {
                    res.status(403).json({ error: 'Forbidden: Not authorized for this call room' });
                    return;
                }
            }
            const dbUser = await user_service_1.userService.getUserById(authenticatedUserId).catch(() => null);
            const identity = String(authenticatedUserId);
            const name = String(dbUser?.name || participantName || req.user?.name || 'Mitrulu Member');
            const at = new livekit_server_sdk_1.AccessToken(env_1.LIVEKIT_API_KEY, env_1.LIVEKIT_API_SECRET, {
                identity,
                name,
                ttl: '4h',
            });
            at.addGrant({
                roomJoin: true,
                room: cleanRoomName,
                canPublish: true,
                canSubscribe: true,
                canPublishData: true,
            });
            const token = await at.toJwt();
            res.json({
                success: true,
                token,
                serverUrl: env_1.LIVEKIT_URL,
                roomName: cleanRoomName,
                identity,
                participantName: name,
            });
        }
        catch (error) {
            console.error('LiveKit token generation error:', error);
            res.status(500).json({ error: error.message || 'Failed to generate LiveKit token' });
        }
    }
}
exports.LivekitController = LivekitController;
exports.livekitController = new LivekitController();
