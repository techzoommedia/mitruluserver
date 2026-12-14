"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const circle_controller_1 = require("../controllers/circle.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const socket_manager_1 = require("../sockets/socket.manager");
const router = (0, express_1.Router)();
// Public Circle routes
router.get(['/api/circle/online-users', '/api/circle/online-users/', '/circle/online-users', '/circle/online-users/'], (req, res) => {
    res.json({
        success: true,
        onlineUserIds: socket_manager_1.socketManager.getOnlineUserIds(),
        lastSeenMap: socket_manager_1.socketManager.getLastSeenMap(),
        count: socket_manager_1.socketManager.getOnlineUsersCount(),
    });
});
router.get(['/api/circle/users', '/api/circle/users/', '/circle/users', '/circle/users/'], (req, res) => circle_controller_1.circleController.getActiveUsers(req, res));
router.get(['/api/circle/community/rooms', '/api/circle/community/rooms/', '/circle/community/rooms', '/circle/community/rooms/'], (req, res) => circle_controller_1.circleController.getCommunityRooms(req, res));
router.post(['/api/circle/community/rooms', '/api/circle/community/rooms/', '/circle/community/rooms', '/circle/community/rooms/'], (req, res) => circle_controller_1.circleController.joinCommunityRoom(req, res));
router.get(['/api/circle/community/room-actions', '/api/circle/community/room-actions/', '/circle/community/room-actions', '/circle/community/room-actions/'], (req, res) => circle_controller_1.circleController.getRoomActions(req, res));
router.post(['/api/circle/community/room-actions', '/api/circle/community/room-actions/', '/circle/community/room-actions', '/circle/community/room-actions/'], (req, res) => circle_controller_1.circleController.postRoomActions(req, res));
router.post(['/api/circle/active-status', '/api/circle/active-status/', '/circle/active-status', '/circle/active-status/'], (req, res) => circle_controller_1.circleController.updateActiveStatus(req, res));
router.post(['/api/circle/call/token', '/api/circle/call/token/', '/circle/call/token', '/circle/call/token/'], (req, res) => circle_controller_1.circleController.getCallToken(req, res));
router.get(['/api/circle/call/incoming', '/api/circle/call/incoming/', '/circle/call/incoming', '/circle/call/incoming/'], (req, res) => circle_controller_1.circleController.getIncomingCall(req, res));
router.get(['/api/circle/call/respond', '/api/circle/call/respond/', '/circle/call/respond', '/circle/call/respond/'], (req, res) => circle_controller_1.circleController.getCallRespondStatus(req, res));
router.post(['/api/circle/call/respond', '/api/circle/call/respond/', '/circle/call/respond', '/circle/call/respond/'], (req, res) => circle_controller_1.circleController.respondToCallHttp(req, res));
router.post(['/api/circle/call/start', '/api/circle/call/start/', '/circle/call/start', '/circle/call/start/'], (req, res) => circle_controller_1.circleController.startCallHttp(req, res));
router.post(['/api/circle/call/timeout', '/api/circle/call/timeout/', '/circle/call/timeout', '/circle/call/timeout/'], (req, res) => circle_controller_1.circleController.timeoutCallHttp(req, res));
router.get(['/api/circle/call/history', '/api/circle/call/history/', '/circle/call/history', '/circle/call/history/'], (req, res) => circle_controller_1.circleController.getCallHistory(req, res));
router.post(['/api/circle/call/end', '/api/circle/call/end/', '/circle/call/end', '/circle/call/end/'], (req, res) => circle_controller_1.circleController.endCallHttp(req, res));
router.post(['/api/circle/call/rate', '/api/circle/call/rate/', '/circle/call/rate', '/circle/call/rate/'], (req, res) => circle_controller_1.circleController.rateCallHttp(req, res));
// Internal Next.js <-> Server notification routes
router.post(['/api/internal/circle/sync-active', '/internal/circle/sync-active'], auth_middleware_1.requireInternalSecret, (req, res) => circle_controller_1.circleController.syncActive(req, res));
router.post(['/api/internal/circle/notify-incoming-call', '/internal/circle/notify-incoming-call'], auth_middleware_1.requireInternalSecret, (req, res) => circle_controller_1.circleController.notifyIncomingCall(req, res));
router.post(['/api/internal/circle/notify-call-response', '/internal/circle/notify-call-response'], auth_middleware_1.requireInternalSecret, (req, res) => circle_controller_1.circleController.notifyCallResponse(req, res));
router.post(['/api/internal/circle/notify-call-end', '/internal/circle/notify-call-end'], auth_middleware_1.requireInternalSecret, (req, res) => circle_controller_1.circleController.notifyCallEnd(req, res));
router.post(['/api/internal/circle/notify-rooms-changed', '/internal/circle/notify-rooms-changed'], auth_middleware_1.requireInternalSecret, (req, res) => circle_controller_1.circleController.notifyRoomsChanged(req, res));
router.post(['/api/internal/circle/notify-room-action', '/internal/circle/notify-room-action'], auth_middleware_1.requireInternalSecret, (req, res) => circle_controller_1.circleController.notifyRoomAction(req, res));
exports.default = router;
