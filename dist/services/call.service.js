"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.callService = exports.CallService = void 0;
const call_session_repository_1 = require("../repositories/call-session.repository");
const user_repository_1 = require("../repositories/user.repository");
const livekit_service_1 = require("./livekit.service");
const env_1 = require("../config/env");
class CallService {
    callRepo;
    userRepo;
    constructor(callRepo = call_session_repository_1.callSessionRepository, userRepo = user_repository_1.userRepository) {
        this.callRepo = callRepo;
        this.userRepo = userRepo;
    }
    async startCall(callerId, targetUserId, callType = 'audio') {
        if (!targetUserId || targetUserId === callerId) {
            throw new Error('మీకు మీరే కాల్ చేసుకోలేరు (Cannot call yourself)');
        }
        const [caller, targetUser] = await Promise.all([
            this.userRepo.findById(callerId),
            this.userRepo.findById(targetUserId),
        ]);
        if (!caller || !targetUser) {
            throw new Error('User not found');
        }
        const rawRate = targetUser.callRateCoins ?? 500;
        const costCoins = Number.isFinite(Number(rawRate)) && Number(rawRate) >= 0 ? Math.floor(Number(rawRate)) : 500;
        if (!targetUser.isCallActive) {
            const err = new Error(`${targetUser.name} ప్రస్తుతం ఆఫ్‌లైన్‌లో ఉన్నారు (User is offline)`);
            err.isOffline = true;
            throw err;
        }
        // Atomically deduct coins from caller upfront (escrow) to prevent concurrent call race conditions
        if (costCoins > 0) {
            const debited = await this.userRepo.deductCoins(callerId, costCoins);
            if (!debited) {
                const err = new Error(`కాల్ చేయడానికి కనీసం ${costCoins} నాణేలు (coins) అవసరం. మీ బ్యాలెన్స్: ${caller.coins || 0}`);
                err.insufficientCoins = true;
                throw err;
            }
        }
        const callId = `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const roomName = `circle_call_${callId}`;
        let session;
        try {
            session = await this.callRepo.create({
                callId,
                roomName,
                callerId: caller._id.toString(),
                callerName: caller.name,
                callerTeluguName: caller.teluguName,
                callerHandle: caller.mitraId || caller.handle,
                callerAvatar: caller.avatar,
                targetUserId: targetUser._id.toString(),
                targetUserName: targetUser.name,
                targetUserTeluguName: targetUser.teluguName,
                targetUserAvatar: targetUser.avatar,
                callType,
                costCoins,
                status: 'ringing',
            });
        }
        catch (createErr) {
            if (costCoins > 0) {
                await this.userRepo.refundCoins(callerId, costCoins).catch(() => { });
            }
            throw createErr;
        }
        const incomingPayload = {
            callId,
            roomName,
            callType,
            costCoins,
            caller: {
                id: caller._id.toString(),
                name: caller.name,
                teluguName: caller.teluguName,
                handle: caller.mitraId || caller.handle,
                avatar: caller.avatar,
                location: caller.location,
            },
        };
        const callerResponse = {
            success: true,
            callId,
            roomName,
            callType,
            targetUser: {
                id: targetUser._id.toString(),
                name: targetUser.name,
                teluguName: targetUser.teluguName,
                handle: targetUser.mitraId || targetUser.handle,
                avatar: targetUser.avatar,
                callRating: targetUser.callRating ?? 5.0,
            },
        };
        return { session, costCoins, incomingPayload, callerResponse };
    }
    async respondToCall(callId, action, responderId) {
        const existing = await this.callRepo.findByCallId(callId);
        if (!existing) {
            throw new Error('Call session not found');
        }
        if (responderId && String(existing.targetUserId) !== String(responderId)) {
            const err = new Error('Forbidden: Only the call recipient can respond to this call');
            err.statusCode = 403;
            throw err;
        }
        const nextStatus = action === 'accept' ? 'accepted' : 'declined';
        const session = await this.callRepo.claimRingingSession(callId, nextStatus);
        if (!session) {
            throw new Error(`Call already ${existing.status}`);
        }
        if (action === 'accept') {
            const [callerToken, receiverToken] = await Promise.all([
                livekit_service_1.liveKitService.generateToken(session.callerId, session.callerName, session.roomName),
                livekit_service_1.liveKitService.generateToken(session.targetUserId, session.targetUserName || 'Receiver', session.roomName),
            ]);
            return {
                action: 'accept',
                session,
                callerToken,
                receiverToken,
                serverUrl: env_1.LIVEKIT_URL,
            };
        }
        const fallbackRate = (await this.userRepo.findByIdLean(session.targetUserId, 'callRateCoins'))?.callRateCoins ?? 500;
        const refundCoins = session.costCoins ?? fallbackRate;
        if (refundCoins > 0) {
            await this.userRepo.refundCoins(session.callerId, refundCoins);
        }
        return {
            action: 'decline',
            session,
            message: 'సదరు మిత్రులు కాల్‌ను తిరస్కరించారు. మీ నాణెం రీఫండ్ చేయబడింది (Call declined, coins refunded).',
        };
    }
    async endCall(callId, roomName, durationSeconds, rating, feedback, actorUserId) {
        const existing = await this.callRepo.findByCallOrRoom(callId, roomName);
        if (!existing)
            return null;
        if (actorUserId &&
            String(existing.callerId) !== String(actorUserId) &&
            String(existing.targetUserId) !== String(actorUserId)) {
            const err = new Error('Forbidden: Not a participant of this call');
            err.statusCode = 403;
            throw err;
        }
        const session = await this.callRepo.claimEndSession(callId, roomName, durationSeconds);
        return this.applyCallRating(session, rating, feedback, actorUserId);
    }
    async rateCall(callId, roomName, rating, feedback, actorUserId) {
        const existing = await this.callRepo.findByCallOrRoom(callId, roomName);
        if (!existing)
            return null;
        if (actorUserId && String(existing.callerId) !== String(actorUserId)) {
            const err = new Error('Forbidden: Only the caller can rate this call');
            err.statusCode = 403;
            throw err;
        }
        return this.applyCallRating(existing, rating, feedback, actorUserId);
    }
    async applyCallRating(session, rating, feedback, actorUserId) {
        if (session &&
            (session.rating === undefined || session.rating === null) &&
            typeof rating === 'number' &&
            Number.isFinite(rating) &&
            rating >= 1 &&
            rating <= 5 &&
            (!actorUserId || String(session.callerId) === String(actorUserId))) {
            session.rating = Math.round(rating);
            if (typeof feedback === 'string') {
                session.feedback = feedback.slice(0, 500);
            }
            await session.save().catch(() => { });
        }
        return session;
    }
    async handleTimeout(callId, fallbackCostCoins = 0) {
        const claimed = await this.callRepo.claimRingingSession(callId, 'timeout');
        if (!claimed)
            return null;
        const refundCoins = claimed.costCoins ?? fallbackCostCoins;
        if (refundCoins > 0) {
            await this.userRepo.refundCoins(claimed.callerId, refundCoins);
        }
        return claimed;
    }
}
exports.CallService = CallService;
exports.callService = new CallService();
