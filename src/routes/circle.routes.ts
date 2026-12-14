import { Router } from 'express';
import { circleController } from '../controllers/circle.controller';
import { requireInternalSecret } from '../middleware/auth.middleware';
import { socketManager } from '../sockets/socket.manager';

const router = Router();

// Public Circle routes
router.get(['/api/circle/online-users', '/api/circle/online-users/', '/circle/online-users', '/circle/online-users/'], (req, res) => {
  res.json({
    success: true,
    onlineUserIds: socketManager.getOnlineUserIds(),
    lastSeenMap: socketManager.getLastSeenMap(),
    count: socketManager.getOnlineUsersCount(),
  });
});
router.get(['/api/circle/users', '/api/circle/users/', '/circle/users', '/circle/users/'], (req, res) =>
  circleController.getActiveUsers(req, res)
);
router.get(['/api/circle/community/rooms', '/api/circle/community/rooms/', '/circle/community/rooms', '/circle/community/rooms/'], (req, res) =>
  circleController.getCommunityRooms(req, res)
);
router.post(['/api/circle/community/rooms', '/api/circle/community/rooms/', '/circle/community/rooms', '/circle/community/rooms/'], (req, res) =>
  circleController.joinCommunityRoom(req, res)
);
router.get(['/api/circle/community/room-actions', '/api/circle/community/room-actions/', '/circle/community/room-actions', '/circle/community/room-actions/'], (req, res) =>
  circleController.getRoomActions(req, res)
);
router.post(['/api/circle/community/room-actions', '/api/circle/community/room-actions/', '/circle/community/room-actions', '/circle/community/room-actions/'], (req, res) =>
  circleController.postRoomActions(req, res)
);
router.post(['/api/circle/active-status', '/api/circle/active-status/', '/circle/active-status', '/circle/active-status/'], (req, res) =>
  circleController.updateActiveStatus(req, res)
);
router.post(['/api/circle/call/token', '/api/circle/call/token/', '/circle/call/token', '/circle/call/token/'], (req, res) =>
  circleController.getCallToken(req, res)
);
router.get(['/api/circle/call/incoming', '/api/circle/call/incoming/', '/circle/call/incoming', '/circle/call/incoming/'], (req, res) =>
  circleController.getIncomingCall(req, res)
);
router.get(['/api/circle/call/respond', '/api/circle/call/respond/', '/circle/call/respond', '/circle/call/respond/'], (req, res) =>
  circleController.getCallRespondStatus(req, res)
);
router.post(['/api/circle/call/respond', '/api/circle/call/respond/', '/circle/call/respond', '/circle/call/respond/'], (req, res) =>
  circleController.respondToCallHttp(req, res)
);
router.post(['/api/circle/call/start', '/api/circle/call/start/', '/circle/call/start', '/circle/call/start/'], (req, res) =>
  circleController.startCallHttp(req, res)
);
router.post(['/api/circle/call/timeout', '/api/circle/call/timeout/', '/circle/call/timeout', '/circle/call/timeout/'], (req, res) =>
  circleController.timeoutCallHttp(req, res)
);
router.get(['/api/circle/call/history', '/api/circle/call/history/', '/circle/call/history', '/circle/call/history/'], (req, res) =>
  circleController.getCallHistory(req, res)
);
router.post(['/api/circle/call/end', '/api/circle/call/end/', '/circle/call/end', '/circle/call/end/'], (req, res) =>
  circleController.endCallHttp(req, res)
);
router.post(['/api/circle/call/rate', '/api/circle/call/rate/', '/circle/call/rate', '/circle/call/rate/'], (req, res) =>
  circleController.rateCallHttp(req, res)
);

// Internal Next.js <-> Server notification routes
router.post(['/api/internal/circle/sync-active', '/internal/circle/sync-active'], requireInternalSecret, (req, res) =>
  circleController.syncActive(req, res)
);
router.post(['/api/internal/circle/notify-incoming-call', '/internal/circle/notify-incoming-call'], requireInternalSecret, (req, res) =>
  circleController.notifyIncomingCall(req, res)
);
router.post(['/api/internal/circle/notify-call-response', '/internal/circle/notify-call-response'], requireInternalSecret, (req, res) =>
  circleController.notifyCallResponse(req, res)
);
router.post(['/api/internal/circle/notify-call-end', '/internal/circle/notify-call-end'], requireInternalSecret, (req, res) =>
  circleController.notifyCallEnd(req, res)
);
router.post(['/api/internal/circle/notify-rooms-changed', '/internal/circle/notify-rooms-changed'], requireInternalSecret, (req, res) =>
  circleController.notifyRoomsChanged(req, res)
);
router.post(['/api/internal/circle/notify-room-action', '/internal/circle/notify-room-action'], requireInternalSecret, (req, res) =>
  circleController.notifyRoomAction(req, res)
);

export default router;
