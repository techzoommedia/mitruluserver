import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_HTTP_URL } from '../config/env';

export class LiveKitService {
  private roomService: RoomServiceClient;
  private cachedCounts = new Map<string, number>();
  private lastFetchTime = 0;
  private inFlightFetch: Promise<Map<string, number>> | null = null;

  constructor() {
    this.roomService = new RoomServiceClient(LIVEKIT_HTTP_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  }

  /**
   * Resilient participant counts query from LiveKit Cloud with 2.5s in-memory caching
   * and shared in-flight promise deduplication so concurrent cold callers await the real result.
   */
  async getRoomParticipantCounts(force = false): Promise<Map<string, number>> {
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
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('LiveKit timeout')), 3500)
        );
        const rooms = await Promise.race([listPromise, timeoutPromise]);
        const newCounts = new Map<string, number>();
        for (const room of rooms) {
          newCounts.set(room.name, room.numParticipants);
        }
        this.cachedCounts = newCounts;
        this.lastFetchTime = Date.now();
      } catch {
        // Return previous cached counts silently without crashing or logging noise
      } finally {
        this.inFlightFetch = null;
      }

      return this.cachedCounts;
    })();

    return this.inFlightFetch;
  }

  /**
   * Generates a 2-hour LiveKit JWT AccessToken for 1-on-1 calls.
   */
  async generateToken(identity: string, name: string, roomName: string): Promise<string> {
    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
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
  async generateCommunityToken(
    identity: string,
    name: string,
    roomName: string,
    options?: { listenOnly?: boolean; disableVideo?: boolean }
  ): Promise<string> {
    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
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
      ...(disableVideo && !listenOnly ? { canPublishSources: [TrackSource.MICROPHONE] } : {}),
      canSubscribe: true,
      canPublishData: true,
    });
    return token.toJwt();
  }
}

export const liveKitService = new LiveKitService();
