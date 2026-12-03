import { Request, Response } from 'express';
import { groupMessageService } from '../services/group-message.service';
import { getAuthUserId } from './message.controller';

export class GroupMessageController {
  async getGroups(req: Request, res: Response): Promise<void> {
    try {
      const viewerId = getAuthUserId(req) || undefined;
      const groups = await groupMessageService.getGroups(viewerId);
      res.status(200).json({
        success: true,
        groups,
      });
    } catch (err: any) {
      console.error('[GroupMessageController getGroups error]:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Failed to fetch groups',
      });
    }
  }

  async joinGroup(req: Request, res: Response): Promise<void> {
    try {
      const groupId = (req.params.groupId || req.body?.groupId || 'telugu').toLowerCase().trim();
      const userId = getAuthUserId(req);
      if (!userId) {
        res.status(401).json({
          success: false,
          error: 'Please log in to join this group.',
        });
        return;
      }

      const result = await groupMessageService.joinGroup(groupId, userId);
      res.status(200).json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      console.error('[GroupMessageController joinGroup error]:', err);
      const status = err?.statusCode || 500;
      res.status(status).json({
        success: false,
        code: err?.code,
        error: err.message || 'Failed to join group',
      });
    }
  }

  async leaveGroup(req: Request, res: Response): Promise<void> {
    try {
      const groupId = (req.params.groupId || req.body?.groupId || 'telugu').toLowerCase().trim();
      const userId = getAuthUserId(req);
      if (!userId) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
        });
        return;
      }

      const result = await groupMessageService.leaveGroup(groupId, userId);
      res.status(200).json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      console.error('[GroupMessageController leaveGroup error]:', err);
      const status = err?.statusCode || 500;
      res.status(status).json({
        success: false,
        code: err?.code,
        error: err.message || 'Failed to leave group',
      });
    }
  }

  async getMessages(req: Request, res: Response): Promise<void> {
    try {
      const groupId = (req.params.groupId || (req.query.groupId as string) || 'telugu').toLowerCase();
      const limit = Math.min(Math.max(parseInt(req.query.limit as string, 10) || 50, 5), 100);
      const before = req.query.before ? parseInt(req.query.before as string, 10) : undefined;
      const viewerId = getAuthUserId(req) || undefined;

      const messages = await groupMessageService.getMessages(groupId, limit, before, viewerId);

      res.status(200).json({
        success: true,
        groupId,
        messages,
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      if (status >= 500) {
        console.error('[GroupMessageController getMessages error]:', err);
      }
      res.status(status).json({
        success: false,
        code: err?.code,
        messages: [],
        error: err.message || 'Failed to fetch group messages',
      });
    }
  }

  async getMembers(req: Request, res: Response): Promise<void> {
    try {
      const groupId = (req.params.groupId || (req.query.groupId as string) || 'telugu').toLowerCase();
      const page = parseInt(req.query.page as string, 10) || 1;
      const limit = parseInt(req.query.limit as string, 10) || 20;
      const q = (req.query.q as string) || '';
      const viewerUserId = getAuthUserId(req) || undefined;

      const result = await groupMessageService.getGroupMembers(groupId, {
        page,
        limit,
        q,
        viewerUserId,
      });

      res.status(200).json({
        success: true,
        groupId,
        ...result,
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      if (status >= 500) {
        console.error('[GroupMessageController getMembers error]:', err);
      }
      res.status(status).json({
        success: false,
        code: err?.code,
        members: [],
        totalMembers: 0,
        hasMore: false,
        error: err.message || 'Failed to fetch group members',
      });
    }
  }

  async sendMessage(req: Request, res: Response): Promise<void> {
    try {
      const groupId = (req.params.groupId || req.body.groupId || 'telugu').toLowerCase();
      const {
        text,
        senderId,
        senderName,
        senderAvatar,
        senderHandle,
        senderTeluguName,
        mediaUrl,
        mediaType,
        id,
        timestamp,
        type,
        coinAmount,
        giftId,
        giftData,
      } = req.body;
      const resolvedSenderId = getAuthUserId(req) || senderId;

      const isRichMessage = type === 'coin_transfer' || type === 'custom_gift';
      if (!text && !mediaUrl && !isRichMessage) {
        res.status(400).json({ success: false, error: 'Text or media is required' });
        return;
      }

      if (!resolvedSenderId) {
        res.status(400).json({ success: false, error: 'senderId is required' });
        return;
      }

      const message = await groupMessageService.sendGroupMessage({
        id,
        groupId,
        senderId: resolvedSenderId,
        senderName: senderName || 'Mitrulu Member',
        senderAvatar,
        senderHandle,
        senderTeluguName,
        text: text || '',
        mediaUrl,
        mediaType,
        timestamp,
        type,
        coinAmount,
        giftId,
        giftData,
      });

      res.status(201).json({
        success: true,
        message,
      });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      if (status >= 500) {
        console.error('[GroupMessageController sendMessage error]:', err);
      }
      res.status(status).json({
        success: false,
        code: err?.code,
        error: err.message || 'Failed to send group message',
      });
    }
  }

  async editMessage(req: Request, res: Response): Promise<void> {
    try {
      const myId = getAuthUserId(req) || req.body?.senderId;
      if (!myId) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const messageId = req.params.messageId || req.body?.messageId;
      const { text } = req.body || {};
      if (!messageId || !text?.trim()) {
        res.status(400).json({ success: false, error: 'messageId and text are required' });
        return;
      }

      const message = await groupMessageService.editGroupMessage(String(myId), messageId, text);
      res.json({ success: true, message });
    } catch (err: any) {
      console.error('[GroupMessageController editMessage error]:', err);
      const status =
        err.message?.startsWith('Forbidden') ? 403 :
        err.message === 'Message not found' ? 404 : 500;
      res.status(status).json({ success: false, error: err.message || 'Failed to edit message' });
    }
  }

  async deleteSingleMessage(req: Request, res: Response): Promise<void> {
    try {
      const myId = getAuthUserId(req) || (req.query.userId as string) || req.body?.userId;
      if (!myId) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const messageId = req.params.messageId || req.body?.messageId;
      if (!messageId) {
        res.status(400).json({ success: false, error: 'messageId is required' });
        return;
      }

      const mode = String(req.query.mode || req.body?.mode || 'for_me').toLowerCase();
      if (mode === 'unsend' || mode === 'both') {
        const result = await groupMessageService.unsendGroupMessage(String(myId), messageId);
        res.json(result);
        return;
      }

      const result = await groupMessageService.deleteGroupMessageForMe(String(myId), messageId);
      res.json(result);
    } catch (err: any) {
      console.error('[GroupMessageController deleteSingleMessage error]:', err);
      const status =
        err.message?.startsWith('Forbidden') ? 403 :
        err.message === 'Message not found' ? 404 : 500;
      res.status(status).json({ success: false, error: err.message || 'Failed to delete message' });
    }
  }

  async unsendMessage(req: Request, res: Response): Promise<void> {
    try {
      const myId = getAuthUserId(req) || req.body?.userId;
      if (!myId) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const messageId = req.params.messageId || req.body?.messageId;
      if (!messageId) {
        res.status(400).json({ success: false, error: 'messageId is required' });
        return;
      }

      const result = await groupMessageService.unsendGroupMessage(String(myId), messageId);
      res.json(result);
    } catch (err: any) {
      console.error('[GroupMessageController unsendMessage error]:', err);
      const status =
        err.message?.startsWith('Forbidden') ? 403 :
        err.message === 'Message not found' ? 404 : 500;
      res.status(status).json({ success: false, error: err.message || 'Failed to unsend message' });
    }
  }

  async deleteMessageForMe(req: Request, res: Response): Promise<void> {
    try {
      const myId = getAuthUserId(req) || req.body?.userId;
      if (!myId) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const messageId = req.params.messageId || req.body?.messageId;
      if (!messageId) {
        res.status(400).json({ success: false, error: 'messageId is required' });
        return;
      }

      const result = await groupMessageService.deleteGroupMessageForMe(String(myId), messageId);
      res.json(result);
    } catch (err: any) {
      console.error('[GroupMessageController deleteMessageForMe error]:', err);
      const status =
        err.message?.startsWith('Forbidden') ? 403 :
        err.message === 'Message not found' ? 404 : 500;
      res.status(status).json({ success: false, error: err.message || 'Failed to delete message for me' });
    }
  }
}

export const groupMessageController = new GroupMessageController();

