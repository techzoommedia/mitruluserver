"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.reportController = exports.ReportController = void 0;
const crypto_1 = __importDefault(require("crypto"));
const mongoose_1 = __importDefault(require("mongoose"));
const report_model_1 = __importDefault(require("../models/report.model"));
const post_model_1 = __importDefault(require("../models/post.model"));
const user_model_1 = __importDefault(require("../models/user.model"));
const ALLOWED_TARGET_TYPES = new Set(['post', 'comment', 'profile', 'message', 'call', 'story']);
const ALLOWED_SEVERITIES = new Set(['red', 'orange', 'yellow', 'blue', 'grey']);
const ALLOWED_STATUSES = new Set([
    'pending',
    'hidden_pending_review',
    'escalated',
    'resolved',
    'dismissed',
    'appealed',
]);
class ReportController {
    async createReport(req, res) {
        try {
            const reporterId = req.userId;
            if (!reporterId || !mongoose_1.default.Types.ObjectId.isValid(reporterId)) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            const { targetType = 'post', targetId, severity = 'blue', category, categoryLabel = '', categoryLabelTe = '', reasonDetails = '', } = req.body || {};
            if (!targetId || !category) {
                res.status(400).json({ error: 'Target ID and category are required' });
                return;
            }
            const cleanTargetType = ALLOWED_TARGET_TYPES.has(targetType) ? targetType : 'post';
            const cleanSeverity = ALLOWED_SEVERITIES.has(severity) ? severity : 'blue';
            const cleanTargetId = String(targetId).trim();
            const reporterOid = new mongoose_1.default.Types.ObjectId(reporterId);
            // Deduplicate repeat reports by same user on same target
            const existingReport = await report_model_1.default.findOne({
                reporterId: reporterOid,
                targetType: cleanTargetType,
                targetId: cleanTargetId,
            })
                .select('reportNumber status')
                .lean();
            if (existingReport) {
                res.status(200).json({
                    success: true,
                    reportNumber: existingReport.reportNumber,
                    status: existingReport.status,
                    alreadyReported: true,
                    message: 'మీరు ఇప్పటికే ఈ అంశాన్ని నివేదించారు (Already reported)',
                });
                return;
            }
            const u = await user_model_1.default.findById(reporterOid).select('name handle mitraId email').lean();
            if (!u) {
                res.status(401).json({ error: 'Reporter account not found' });
                return;
            }
            const reporterDetails = {
                name: u.name || 'Mitrulu Member',
                handle: u.handle || u.mitraId || 'user',
                mitraId: u.mitraId || '',
                email: u.email || '',
            };
            let reportedUserId = null;
            let reportedUserDetails = {
                name: 'Unknown Creator',
                handle: 'creator',
                mitraId: '',
                avatar: '',
            };
            if (cleanTargetType === 'post' && mongoose_1.default.Types.ObjectId.isValid(cleanTargetId)) {
                const targetPost = await post_model_1.default.findById(cleanTargetId).populate('author', 'name teluguName handle mitraId avatar').lean();
                if (targetPost?.author) {
                    const author = targetPost.author;
                    reportedUserId = author._id;
                    reportedUserDetails = {
                        name: author.name || author.teluguName || 'Creator',
                        handle: author.handle || author.mitraId || 'creator',
                        mitraId: author.mitraId || '',
                        avatar: author.avatar || '',
                    };
                }
            }
            else if (cleanTargetType === 'profile' && mongoose_1.default.Types.ObjectId.isValid(cleanTargetId)) {
                const targetUser = await user_model_1.default.findById(cleanTargetId).select('name teluguName handle mitraId avatar').lean();
                if (targetUser) {
                    reportedUserId = targetUser._id;
                    reportedUserDetails = {
                        name: targetUser.name || targetUser.teluguName || 'Creator',
                        handle: targetUser.handle || targetUser.mitraId || 'creator',
                        mitraId: targetUser.mitraId || '',
                        avatar: targetUser.avatar || '',
                    };
                }
            }
            const reportNumber = `REP-${Date.now()}-${crypto_1.default.randomBytes(3).toString('hex').toUpperCase()}`;
            const report = new report_model_1.default({
                reportNumber,
                targetType: cleanTargetType,
                targetId: cleanTargetId,
                reporterId: reporterOid,
                reporterDetails,
                reportedUserId: reportedUserId && mongoose_1.default.Types.ObjectId.isValid(reportedUserId) ? new mongoose_1.default.Types.ObjectId(reportedUserId) : undefined,
                reportedUserDetails,
                severity: cleanSeverity,
                category: String(category).slice(0, 120),
                reason: String(reasonDetails || categoryLabel || categoryLabelTe).slice(0, 1000),
                status: cleanSeverity === 'red' ? 'escalated' : 'pending',
            });
            await report.save();
            // Auto-hide posts only when >= 3 distinct severe reports accumulate, preventing 1-click grief censorship
            let isAutoHidden = false;
            if (cleanTargetType === 'post' && mongoose_1.default.Types.ObjectId.isValid(cleanTargetId)) {
                const updatedPost = await post_model_1.default.findByIdAndUpdate(cleanTargetId, { $inc: { reportsCount: 1 } }, { new: true }).select('reportsCount');
                if (cleanSeverity === 'red' && (updatedPost?.reportsCount || 0) >= 3) {
                    await post_model_1.default.findByIdAndUpdate(cleanTargetId, {
                        isModerationHidden: true,
                        moderationStatus: 'hidden_pending_review',
                    });
                    await report_model_1.default.updateOne({ _id: report._id }, { status: 'hidden_pending_review' });
                    isAutoHidden = true;
                }
            }
            res.status(201).json({
                success: true,
                reportNumber: report.reportNumber,
                reportId: report._id,
                isAutoHidden,
                status: isAutoHidden ? 'hidden_pending_review' : report.status,
                message: 'ఫిర్యాదు విజయవంతంగా నమోదు చేయబడింది (Report registered successfully)',
            });
        }
        catch (error) {
            console.error('Error in createReport:', error);
            res.status(500).json({ error: error.message || 'Failed to submit report' });
        }
    }
    async getReports(req, res) {
        try {
            const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
            const rawTargetType = typeof req.query.targetType === 'string' ? req.query.targetType.trim() : '';
            const page = Math.max(1, parseInt(req.query.page, 10) || 1);
            const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
            const filter = {};
            if (rawStatus && ALLOWED_STATUSES.has(rawStatus)) {
                filter.status = rawStatus;
            }
            if (rawTargetType && ALLOWED_TARGET_TYPES.has(rawTargetType)) {
                filter.targetType = rawTargetType;
            }
            const skip = (page - 1) * limit;
            const reports = await report_model_1.default.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean();
            res.json({ success: true, reports, page, limit });
        }
        catch (error) {
            console.error('Error in getReports:', error);
            res.status(500).json({ error: error.message || 'Failed to fetch reports' });
        }
    }
}
exports.ReportController = ReportController;
exports.reportController = new ReportController();
