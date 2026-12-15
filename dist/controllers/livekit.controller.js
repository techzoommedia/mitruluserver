"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.livekitController = exports.LivekitController = void 0;
const env_1 = require("../config/env");
const community_room_model_1 = require("../models/community-room.model");
const call_session_repository_1 = require("../repositories/call-session.repository");
const community_room_service_1 = require("../services/community-room.service");
const livekit_service_1 = require("../services/livekit.service");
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
            const dbUser = await user_service_1.userService.getUserById(authenticatedUserId).catch(() => null);
            const identity = String(authenticatedUserId);
            const name = String(dbUser?.name || participantName || req.user?.name || 'Mitrulu Member');
            // Verify user is authorized for either the community room or the 1:1 CallSession
            const stripped = cleanRoomName.replace(/^circle_comm_/, '');
            const communityRoom = await community_room_model_1.CommunityRoomModel.findOne({
                $or: [{ roomId: cleanRoomName }, { roomId: stripped }],
            })
                .select('roomId isStopped stoppedReason admins blockedUsers restrictions maxParticipants')
                .lean();
            let token;
            if (communityRoom) {
                let accessCheck;
                try {
                    accessCheck = community_room_service_1.communityRoomService.assertUserCanEnterRoom(communityRoom, identity, dbUser);
                }
                catch (accessErr) {
                    res.status(accessErr?.statusCode || 403).json({
                        error: accessErr?.message || 'Access denied for this community room',
                        isStopped: accessErr?.isStopped,
                        isBlocked: accessErr?.isBlocked,
                    });
                    return;
                }
                const listenOnly = accessCheck.restrictions.listenOnly && !accessCheck.isAdmin;
                const disableVideo = accessCheck.restrictions.disableVideo && !accessCheck.isAdmin;
                token = await livekit_service_1.liveKitService.generateCommunityToken(identity, name, cleanRoomName, {
                    listenOnly,
                    disableVideo,
                });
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
                token = await livekit_service_1.liveKitService.generateToken(identity, name, cleanRoomName);
            }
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
