"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.liveKitService = exports.LiveKitService = void 0;
const livekit_server_sdk_1 = require("livekit-server-sdk");
const env_1 = require("../config/env");
class LiveKitService {
    roomService;
    cachedCounts = new Map();
    lastFetchTime = 0;
    inFlightFetch = null;
    constructor() {
        this.roomService = new livekit_server_sdk_1.RoomServiceClient(env_1.LIVEKIT_HTTP_URL, env_1.LIVEKIT_API_KEY, env_1.LIVEKIT_API_SECRET);
    }
    /**
     * Resilient participant counts query from LiveKit Cloud with 2.5s in-memory caching
     * and shared in-flight promise deduplication so concurrent cold callers await the real result.
     */
    async getRoomParticipantCounts(force = false) {
        const now = Date.now();
        if (!force && now - this.lastFetchTime < 2500 && this.cachedCounts.size > 0) {
            return this.cachedCounts;
        }
        if (this.inFlightFetch) {
            return this.inFlightFetch;
        }
        this.inFlightFetch = (async () => {
            try {
                const listPromise = this.roomService.listRooms();
                const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('LiveKit timeout')), 3500));
                const rooms = await Promise.race([listPromise, timeoutPromise]);
                const newCounts = new Map();
                for (const room of rooms) {
                    newCounts.set(room.name, room.numParticipants);
                }
                this.cachedCounts = newCounts;
                this.lastFetchTime = Date.now();
            }
            catch {
                // Return previous cached counts silently without crashing or logging noise
            }
            finally {
                this.inFlightFetch = null;
            }
            return this.cachedCounts;
        })();
        return this.inFlightFetch;
    }
    /**
     * Generates a 2-hour LiveKit JWT AccessToken for 1-on-1 calls.
     */
    async generateToken(identity, name, roomName) {
        const token = new livekit_server_sdk_1.AccessToken(env_1.LIVEKIT_API_KEY, env_1.LIVEKIT_API_SECRET, {
            identity,
            name,
            ttl: '2h',
        });
        token.addGrant({
            roomJoin: true,
            room: roomName,
            canPublish: true,
            canSubscribe: true,
            canPublishData: true,
        });
        return token.toJwt();
    }
    /**
     * Generates a 4-hour LiveKit JWT AccessToken for community group rooms.
     */
    async generateCommunityToken(identity, name, roomName, options) {
        const token = new livekit_server_sdk_1.AccessToken(env_1.LIVEKIT_API_KEY, env_1.LIVEKIT_API_SECRET, {
            identity,
            name,
            ttl: '4h',
        });
        const listenOnly = Boolean(options?.listenOnly);
        const disableVideo = Boolean(options?.disableVideo);
        token.addGrant({
            roomJoin: true,
            room: roomName,
            canPublish: !listenOnly,
            ...(disableVideo && !listenOnly ? { canPublishSources: [livekit_server_sdk_1.TrackSource.MICROPHONE] } : {}),
            canSubscribe: true,
            canPublishData: true,
        });
        return token.toJwt();
    }
}
exports.LiveKitService = LiveKitService;
exports.liveKitService = new LiveKitService();
