"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.notificationController = exports.NotificationController = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const notification_model_1 = __importDefault(require("../models/notification.model"));
const user_model_1 = __importDefault(require("../models/user.model"));
const socket_manager_1 = require("../sockets/socket.manager");
const push_service_1 = require("../services/push.service");
class NotificationController {
    async getNotifications(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId) {
                res.json({ success: true, notifications: [], unreadCount: 0 });
                return;
            }
            const notifications = await notification_model_1.default.find({
                recipient: new mongoose_1.default.Types.ObjectId(currentUserId),
            })
                .populate('actor', 'name teluguName handle avatar isVerified')
                .sort({ createdAt: -1 })
                .limit(50)
                .lean();
            const formatted = notifications.map((n) => ({
                id: n._id.toString(),
                type: n.type,
                title: n.title,
                teluguTitle: n.teluguTitle,
                body: n.body,
                teluguBody: n.teluguBody,
                actor: n.actor
                    ? {
                        id: n.actor._id.toString(),
                        name: n.actor.name,
                        teluguName: n.actor.teluguName,
                        handle: n.actor.mitraId || n.actor.handle,
                        avatar: n.actor.avatar,
                    }
                    : undefined,
                data: n.data,
                link: n.link,
                isRead: n.isRead,
                createdAt: n.createdAt,
            }));
            const unreadCount = formatted.filter((n) => !n.isRead).length;
            res.json({ success: true, notifications: formatted, unreadCount });
        }
        catch (err) {
            res.status(500).json({ error: err.message || 'Failed to fetch notifications' });
        }
    }
    async markAsRead(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            const { notificationId } = req.body;
            const recipientOid = new mongoose_1.default.Types.ObjectId(currentUserId);
            if (notificationId) {
                if (!mongoose_1.default.Types.ObjectId.isValid(String(notificationId))) {
                    res.status(400).json({ error: 'Invalid notificationId' });
                    return;
                }
                await notification_model_1.default.findOneAndUpdate({ _id: new mongoose_1.default.Types.ObjectId(String(notificationId)), recipient: recipientOid }, { isRead: true });
            }
            else {
                await notification_model_1.default.updateMany({ recipient: recipientOid, isRead: false }, { isRead: true });
            }
            res.json({ success: true });
        }
        catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
    async saveFcmToken(req, res) {
        try {
            const currentUserId = req.userId;
            const { token, platform = 'web', deviceName } = req.body;
            if (!token) {
                res.status(400).json({ error: 'Token is required' });
                return;
            }
            if (currentUserId && mongoose_1.default.Types.ObjectId.isValid(currentUserId)) {
                const cleanPlatform = platform === 'android' || platform === 'ios' ? platform : 'web';
                await user_model_1.default.findByIdAndUpdate(currentUserId, [
                    {
                        $set: {
                            fcmTokens: {
                                $slice: [
                                    {
                                        $concatArrays: [
                                            {
                                                $filter: {
                                                    input: { $ifNull: ['$fcmTokens', []] },
                                                    as: 't',
                                                    cond: { $ne: ['$$t.token', String(token)] },
                                                },
                                            },
                                            [
                                                {
                                                    token: String(token),
                                                    platform: cleanPlatform,
                                                    deviceName: deviceName ? String(deviceName).slice(0, 80) : undefined,
                                                    updatedAt: new Date(),
                                                },
                                            ],
                                        ],
                                    },
                                    -10,
                                ],
                            },
                        },
                    },
                ]);
            }
            res.json({ success: true });
        }
        catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
    async dispatchDmPush(req, res) {
        try {
            const actorIdStr = req.userId;
            if (!actorIdStr || !mongoose_1.default.Types.ObjectId.isValid(actorIdStr)) {
                res.status(401).json({ success: false, error: 'Authentication required' });
                return;
            }
            const { targetUserId, title, teluguTitle, body, teluguBody, message, link, data } = req.body || {};
            if (!targetUserId) {
                res.status(400).json({ success: false, error: 'targetUserId is required' });
                return;
            }
            const [recipient, sender] = await Promise.all([
                (0, push_service_1.resolveRecipientUser)(String(targetUserId)),
                user_model_1.default.findById(actorIdStr).select('name teluguName handle mitraId avatar').lean(),
            ]);
            if (!recipient?._id) {
                res.json({ success: true, deliveredCount: 0, reason: 'user_not_found' });
                return;
            }
            const recipientOid = new mongoose_1.default.Types.ObjectId(String(recipient._id));
            const actorOid = new mongoose_1.default.Types.ObjectId(actorIdStr);
            const messageId = message?.id ? String(message.id) : undefined;
            const senderName = sender?.name || 'Mitrudu';
            const senderTeluguName = sender?.teluguName || senderName;
            const senderHandle = sender?.mitraId || sender?.handle || '';
            const senderAvatar = sender?.avatar || '';
            const rawBody = String(body || message?.text || 'You received a new message');
            const shortBody = rawBody.length > 80 ? `${rawBody.slice(0, 77)}...` : rawBody;
            const resolvedTitle = title || `💬 ${senderName}`;
            const resolvedTeluguTitle = teluguTitle || (senderTeluguName ? `${senderTeluguName} నుండి సందేశం` : resolvedTitle);
            const resolvedLink = link ||
                (senderHandle || actorIdStr
                    ? `/messages?user=${encodeURIComponent(String(senderHandle || actorIdStr))}`
                    : '/messages');
            // Avoid duplicating DB & socket notification if MessageService already created one for this messageId
            let alreadySaved = false;
            if (messageId) {
                const existing = await notification_model_1.default.findOne({
                    recipient: recipientOid,
                    'data.messageId': messageId,
                })
                    .select('_id')
                    .lean();
                alreadySaved = Boolean(existing);
            }
            if (!alreadySaved) {
                const notif = await notification_model_1.default.create({
                    recipient: recipientOid,
                    actor: actorOid,
                    type: 'message',
                    title: resolvedTitle,
                    teluguTitle: resolvedTeluguTitle,
                    body: shortBody,
                    teluguBody: teluguBody || shortBody,
                    data: {
                        ...(data || {}),
                        ...(messageId ? { messageId } : {}),
                        ...(actorIdStr ? { senderId: String(actorIdStr) } : {}),
                        ...(senderHandle ? { senderHandle } : {}),
                    },
                    link: resolvedLink,
                    isRead: false,
                });
                socket_manager_1.socketManager.emitToUser(String(recipientOid), 'notification:new', {
                    notification: {
                        id: notif._id.toString(),
                        type: 'message',
                        title: notif.title,
                        teluguTitle: notif.teluguTitle,
                        body: notif.body,
                        teluguBody: notif.teluguBody,
                        actor: actorIdStr
                            ? {
                                id: String(actorIdStr),
                                name: senderName,
                                teluguName: senderTeluguName,
                                handle: senderHandle,
                                avatar: senderAvatar,
                            }
                            : undefined,
                        link: notif.link,
                        createdAt: notif.createdAt,
                        isRead: false,
                    },
                });
            }
            let deliveredCount = 0;
            if (!(0, push_service_1.markPushDispatchedForMessage)(messageId)) {
                const pushRes = await (0, push_service_1.sendPushToUser)(String(recipientOid), {
                    type: 'message',
                    title: resolvedTitle,
                    body: shortBody,
                    image: senderAvatar || undefined,
                    link: resolvedLink,
                    tag: `mitrulu-dm-${actorIdStr || recipientOid}`,
                    priority: 'high',
                    data: {
                        type: 'message',
                        action: 'direct_message',
                        ...(messageId ? { messageId } : {}),
                        ...(actorIdStr ? { senderId: String(actorIdStr) } : {}),
                        senderName,
                    },
                });
                deliveredCount = pushRes.deliveredCount;
            }
            res.json({ success: true, deliveredCount });
        }
        catch (err) {
            console.warn('[NotificationController.dispatchDmPush error]:', err?.message || err);
            res.json({ success: true, deliveredCount: 0 });
        }
    }
}
exports.NotificationController = NotificationController;
exports.notificationController = new NotificationController();
exports.default = exports.notificationController;
