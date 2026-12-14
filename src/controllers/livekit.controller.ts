import { Response } from 'express';
import { AccessToken } from 'livekit-server-sdk';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } from '../config/env';
import { CommunityRoomModel } from '../models/community-room.model';
import { callSessionRepository } from '../repositories/call-session.repository';
import { userService } from '../services/user.service';

export class LivekitController {
  async getToken(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const authenticatedUserId = req.userId;
      if (!authenticatedUserId) {
        res.status(401).json({ error: 'Authentication required for LiveKit access' });
        return;
      }

      if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !LIVEKIT_URL) {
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
      const communityRoom = await CommunityRoomModel.findOne({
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
      } else {
        const session = await callSessionRepository.findByCallOrRoom(undefined, cleanRoomName);
        if (
          !session ||
          session.status === 'ended' ||
          session.status === 'declined' ||
          session.status === 'timeout' ||
          (String(session.callerId) !== String(authenticatedUserId) &&
            String(session.targetUserId) !== String(authenticatedUserId))
        ) {
          res.status(403).json({ error: 'Forbidden: Not authorized for this call room' });
          return;
        }
      }

      const dbUser = await userService.getUserById(authenticatedUserId).catch(() => null);
      const identity = String(authenticatedUserId);
      const name = String(dbUser?.name || participantName || req.user?.name || 'Mitrulu Member');

      const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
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
        serverUrl: LIVEKIT_URL,
        roomName: cleanRoomName,
        identity,
        participantName: name,
      });
    } catch (error: any) {
      console.error('LiveKit token generation error:', error);
      res.status(500).json({ error: error.message || 'Failed to generate LiveKit token' });
    }
  }
}

export const livekitController = new LivekitController();
