import { Router } from 'express';
import { adminController } from '../controllers/admin.controller';
import { adminGroupController } from '../controllers/admin-group.controller';
import { adminCommunityController } from '../controllers/admin-community.controller';
import { requireAuth, requireAdmin } from '../middleware/auth.middleware';

const router = Router();

// ── Admin Session & Authentication ──────────────────────────────────────────
router.get(['/api/admin/auth', '/api/admin/auth/', '/admin/auth', '/admin/auth/'], requireAuth, (req, res) =>
  adminController.checkAuth(req, res)
);
router.post(['/api/admin/auth', '/api/admin/auth/', '/admin/auth', '/admin/auth/'], requireAuth, (req, res) =>
  adminController.login(req, res)
);
router.delete(['/api/admin/auth', '/api/admin/auth/', '/admin/auth', '/admin/auth/'], requireAuth, (req, res) =>
  adminController.logout(req, res)
);

// ── Overview & Statistics ───────────────────────────────────────────────────
router.get(['/api/admin/stats', '/api/admin/stats/', '/admin/stats', '/admin/stats/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getStats(req, res)
);

// ── User Management & Coins ─────────────────────────────────────────────────
router.get(['/api/admin/users', '/api/admin/users/', '/admin/users', '/admin/users/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getUsers(req, res)
);
router.patch(['/api/admin/users', '/api/admin/users/', '/admin/users', '/admin/users/'], requireAuth, requireAdmin, (req, res) =>
  adminController.updateUser(req, res)
);
router.get(
  ['/api/admin/users/history', '/api/admin/users/history/', '/admin/users/history', '/admin/users/history/'],
  requireAuth,
  requireAdmin,
  (req, res) => adminController.getUserCoinHistory(req, res)
);

// ── Posts & Content Management ──────────────────────────────────────────────
router.get(['/api/admin/posts', '/api/admin/posts/', '/admin/posts', '/admin/posts/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getPosts(req, res)
);
router.delete(['/api/admin/posts', '/api/admin/posts/', '/admin/posts', '/admin/posts/'], requireAuth, requireAdmin, (req, res) =>
  adminController.deletePost(req, res)
);

// ── Moderation & Safety Reports ─────────────────────────────────────────────
router.get(['/api/admin/moderation', '/api/admin/moderation/', '/admin/moderation', '/admin/moderation/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getModerationQueue(req, res)
);
router.post(['/api/admin/moderation', '/api/admin/moderation/', '/admin/moderation', '/admin/moderation/'], requireAuth, requireAdmin, (req, res) =>
  adminController.resolveReport(req, res)
);

// ── Payouts & Creator Earnings ──────────────────────────────────────────────
router.get(['/api/admin/payouts', '/api/admin/payouts/', '/admin/payouts', '/admin/payouts/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getPayouts(req, res)
);
router.patch(['/api/admin/payouts', '/api/admin/payouts/', '/admin/payouts', '/admin/payouts/'], requireAuth, requireAdmin, (req, res) =>
  adminController.updatePayout(req, res)
);

// ── Algorithm Configuration ─────────────────────────────────────────────────
router.get(['/api/admin/algorithm', '/api/admin/algorithm/', '/admin/algorithm', '/admin/algorithm/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getAlgorithm(req, res)
);
router.post(['/api/admin/algorithm', '/api/admin/algorithm/', '/admin/algorithm', '/admin/algorithm/'], requireAuth, requireAdmin, (req, res) =>
  adminController.saveAlgorithm(req, res)
);

// ── Telemetry & System Health Logs ──────────────────────────────────────────
router.get(['/api/admin/logs', '/api/admin/logs/', '/admin/logs', '/admin/logs/'], requireAuth, requireAdmin, (req, res) =>
  adminController.getLogs(req, res)
);
router.post(['/api/admin/logs', '/api/admin/logs/', '/admin/logs', '/admin/logs/'], requireAuth, requireAdmin, (req, res) =>
  adminController.actionLogs(req, res)
);

// ── Community Circles Rooms Management ──────────────────────────────────────
router.get(['/api/admin/community', '/api/admin/community/', '/admin/community', '/admin/community/'], requireAuth, requireAdmin, (req, res) =>
  adminCommunityController.getCommunityRooms(req, res)
);
router.post(['/api/admin/community', '/api/admin/community/', '/admin/community', '/admin/community/'], requireAuth, requireAdmin, (req, res) =>
  adminCommunityController.createCommunityRoom(req, res)
);
router.patch(['/api/admin/community', '/api/admin/community/', '/admin/community', '/admin/community/'], requireAuth, requireAdmin, (req, res) =>
  adminCommunityController.updateCommunityRoom(req, res)
);
router.post(['/api/admin/community/seed', '/api/admin/community/seed/', '/admin/community/seed', '/admin/community/seed/'], requireAuth, requireAdmin, (req, res) =>
  adminCommunityController.seedIndianLanguageRooms(req, res)
);
router.delete(['/api/admin/community', '/api/admin/community/', '/api/admin/community/:roomId', '/admin/community', '/admin/community/:roomId'], requireAuth, requireAdmin, (req, res) =>
  adminCommunityController.deleteCommunityRoom(req, res)
);

// ── Chat Groups Management ──────────────────────────────────────────────────
router.get(['/api/admin/groups', '/api/admin/groups/', '/admin/groups', '/admin/groups/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.getGroups(req, res)
);
router.post(['/api/admin/groups', '/api/admin/groups/', '/admin/groups', '/admin/groups/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.createGroup(req, res)
);
router.patch(['/api/admin/groups/:groupId', '/api/admin/groups/:groupId/', '/admin/groups/:groupId', '/admin/groups/:groupId/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.updateGroup(req, res)
);
router.post(['/api/admin/groups/:groupId/admins', '/api/admin/groups/:groupId/admins/', '/admin/groups/:groupId/admins', '/admin/groups/:groupId/admins/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.promoteAdmin(req, res)
);
router.delete(['/api/admin/groups/:groupId/admins/:userId', '/api/admin/groups/:groupId/admins/:userId/', '/admin/groups/:groupId/admins/:userId', '/admin/groups/:groupId/admins/:userId/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.removeAdmin(req, res)
);
router.patch(['/api/admin/groups/:groupId/hold', '/api/admin/groups/:groupId/hold/', '/admin/groups/:groupId/hold', '/admin/groups/:groupId/hold/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.toggleHold(req, res)
);
router.delete(['/api/admin/groups/:groupId', '/api/admin/groups/:groupId/', '/admin/groups/:groupId', '/admin/groups/:groupId/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.deleteGroup(req, res)
);
router.get(['/api/admin/groups/:groupId/messages', '/api/admin/groups/:groupId/messages/', '/admin/groups/:groupId/messages', '/admin/groups/:groupId/messages/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.getGroupMessages(req, res)
);
router.delete(['/api/admin/groups/:groupId/messages', '/api/admin/groups/:groupId/messages/', '/admin/groups/:groupId/messages', '/admin/groups/:groupId/messages/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.clearMessages(req, res)
);
router.delete(['/api/admin/groups/:groupId/messages/:messageId', '/api/admin/groups/:groupId/messages/:messageId/', '/admin/groups/:groupId/messages/:messageId', '/admin/groups/:groupId/messages/:messageId/'], requireAuth, requireAdmin, (req, res) =>
  adminGroupController.deleteSingleMessage(req, res)
);

export default router;
