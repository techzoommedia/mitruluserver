"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.messageController = exports.MessageController = void 0;
exports.getAuthUserId = getAuthUserId;
const auth_middleware_1 = require("../middleware/auth.middleware");
const message_service_1 = require("../services/message.service");
function getAuthUserId(req) {
    const token = (0, auth_middleware_1.extractAuthToken)(req);
    if (token) {
        const decoded = (0, auth_middleware_1.verifyAuthToken)(token);
        if (decoded) {
            const uid = decoded.userId || decoded.id || decoded._id;
            if (uid)
                return String(uid);
        }
    }
    return null;
}
class MessageController {
    async getMessages(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const partnerId = req.query.partnerId;
            if (!partnerId) {
                res.status(400).json({ error: 'partnerId is required' });
                return;
            }
            const limit = parseInt(req.query.limit, 10) || 30;
            const before = req.query.before ? parseInt(req.query.before, 10) : undefined;
            const result = await message_service_1.messageService.getMessages(myId, partnerId, limit, before);
            res.json(result);
        }
        catch (error) {
            console.error('[MessageController.getMessages error]:', error);
            res.status(500).json({ error: error.message || 'Failed to fetch messages' });
        }
    }
    async sendMessage(req, res) {
        try {
            const senderId = getAuthUserId(req);
            if (!senderId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const { id, targetUserId, text, senderName, senderAvatar, senderHandle, senderTeluguName, targetUserName, targetUserAvatar, targetUserHandle, targetUserTeluguName, mediaUrl, mediaType, audioDuration, timestamp, status, type, coinAmount, giftId, giftData, } = req.body;
            const isRichMessage = type === 'coin_transfer' || type === 'custom_gift';
            if (!targetUserId || (!text?.trim() && !mediaUrl && !isRichMessage)) {
                res.status(400).json({ error: 'targetUserId and text are required' });
                return;
            }
            const message = await message_service_1.messageService.sendMessage({
                id,
                senderId,
                senderName,
                senderAvatar,
                senderHandle,
                senderTeluguName,
                targetUserId,
                targetUserName,
                targetUserAvatar,
                targetUserHandle,
                targetUserTeluguName,
                text: text || '',
                mediaUrl,
                mediaType,
                audioDuration,
                timestamp,
                status,
                type,
                coinAmount,
                giftId,
                giftData,
            });
            res.json({ success: true, message });
        }
        catch (error) {
            console.error('[MessageController.sendMessage error]:', error);
            res.status(500).json({ error: error.message || 'Failed to send message' });
        }
    }
    async getConversations(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const conversations = await message_service_1.messageService.getConversations(myId);
            res.json({ success: true, conversations });
        }
        catch (error) {
            console.error('[MessageController.getConversations error]:', error);
            res.status(500).json({ error: error.message || 'Failed to fetch conversations' });
        }
    }
    async updateStatus(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const { partnerId, status, messageId } = req.body;
            if (!partnerId || !status || !['delivered', 'seen'].includes(status)) {
                res.status(400).json({ error: 'partnerId and valid status (delivered|seen) are required' });
                return;
            }
            const result = await message_service_1.messageService.updateStatus(myId, partnerId, status, messageId);
            res.json(result);
        }
        catch (error) {
            console.error('[MessageController.updateStatus error]:', error);
            res.status(500).json({ error: error.message || 'Failed to update message status' });
        }
    }
    async deleteConversation(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const partnerId = req.query.partnerId || req.body?.partnerId;
            if (!partnerId) {
                res.status(400).json({ error: 'partnerId is required' });
                return;
            }
            const scopeRaw = String(req.query.scope || req.body?.scope || 'both').toLowerCase();
            const scope = scopeRaw === 'me' ? 'me' : 'both';
            const result = await message_service_1.messageService.deleteConversation(myId, partnerId, scope);
            res.json(result);
        }
        catch (error) {
            console.error('[MessageController.deleteConversation error]:', error);
            res.status(500).json({ error: error.message || 'Failed to delete conversation' });
        }
    }
    async editMessage(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const messageId = req.params.messageId || req.body?.messageId;
            const { text } = req.body || {};
            if (!messageId || !text?.trim()) {
                res.status(400).json({ error: 'messageId and non-empty text are required' });
                return;
            }
            const message = await message_service_1.messageService.editMessage(myId, messageId, text);
            res.json({ success: true, message });
        }
        catch (error) {
            console.error('[MessageController.editMessage error]:', error);
            const status = error.message?.startsWith('Forbidden') ? 403 :
                error.message === 'Message not found' ? 404 : 500;
            res.status(status).json({ error: error.message || 'Failed to edit message' });
        }
    }
    async deleteSingleMessage(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const messageId = req.params.messageId || req.query.messageId || req.body?.messageId;
            if (!messageId) {
                res.status(400).json({ error: 'messageId is required' });
                return;
            }
            const mode = String(req.query.mode || req.body?.mode || 'for_me').toLowerCase();
            if (mode === 'unsend' || mode === 'both') {
                const result = await message_service_1.messageService.unsendMessage(myId, messageId);
                res.json(result);
                return;
            }
            const result = await message_service_1.messageService.deleteMessageForMe(myId, messageId);
            res.json(result);
        }
        catch (error) {
            console.error('[MessageController.deleteSingleMessage error]:', error);
            const status = error.message?.startsWith('Forbidden') ? 403 :
                error.message === 'Message not found' ? 404 : 500;
            res.status(status).json({ error: error.message || 'Failed to delete message' });
        }
    }
    async unsendMessage(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const messageId = req.params.messageId || req.body?.messageId;
            if (!messageId) {
                res.status(400).json({ error: 'messageId is required' });
                return;
            }
            const result = await message_service_1.messageService.unsendMessage(myId, messageId);
            res.json(result);
        }
        catch (error) {
            console.error('[MessageController.unsendMessage error]:', error);
            const status = error.message?.startsWith('Forbidden') ? 403 :
                error.message === 'Message not found' ? 404 : 500;
            res.status(status).json({ error: error.message || 'Failed to unsend message' });
        }
    }
    async deleteMessageForMe(req, res) {
        try {
            const myId = getAuthUserId(req);
            if (!myId) {
                res.status(401).json({ error: 'Unauthorized: Authentication required' });
                return;
            }
            const messageId = req.params.messageId || req.body?.messageId;
            if (!messageId) {
                res.status(400).json({ error: 'messageId is required' });
                return;
            }
            const result = await message_service_1.messageService.deleteMessageForMe(myId, messageId);
            res.json(result);
        }
        catch (error) {
            console.error('[MessageController.deleteMessageForMe error]:', error);
            const status = error.message?.startsWith('Forbidden') ? 403 :
                error.message === 'Message not found' ? 404 : 500;
            res.status(status).json({ error: error.message || 'Failed to delete message for me' });
        }
    }
}
exports.MessageController = MessageController;
exports.messageController = new MessageController();
