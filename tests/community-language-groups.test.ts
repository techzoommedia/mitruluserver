import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  INDIAN_LANGUAGE_GROUPS,
  INDIAN_LANGUAGE_COMMUNITY_ROOMS,
  INDIAN_LANGUAGE_COMMUNITY_ORDER,
} from '../src/data/indianLanguageGroups';
import { CommunityRoomService } from '../src/services/community-room.service';
import { communityRoomStoreService } from '../src/services/room-store.service';
import { liveKitService } from '../src/services/livekit.service';

describe('Indian Language Community Groups Seeding, Ordering & Restrictions', () => {
  test('1. INDIAN_LANGUAGE_COMMUNITY_ROOMS mirrors all 23 Scheduled Indian Languages + English with WebP logos', () => {
    assert.equal(INDIAN_LANGUAGE_COMMUNITY_ROOMS.length, 23);
    assert.equal(INDIAN_LANGUAGE_COMMUNITY_ROOMS.length, INDIAN_LANGUAGE_GROUPS.length);

    INDIAN_LANGUAGE_COMMUNITY_ROOMS.forEach((room, idx) => {
      const lang = INDIAN_LANGUAGE_GROUPS[idx];
      assert.equal(room.roomId, `comm_${lang.id}`);
      assert.equal(room.language, lang.name);
      assert.equal(room.teluguTitle, lang.teluguName);
      assert.equal(room.avatar, `/groups/${lang.id}.webp`);
      assert.equal(room.costCoins, 0);
      assert.equal(room.isStopped, false);
      assert.equal(INDIAN_LANGUAGE_COMMUNITY_ORDER.get(room.roomId), idx);
    });
  });

  test('2. ensureDefaultCommunityRoomsSeeded seeds missing languages, upgrades legacy logos, and avoids duplicates', async () => {
    const dbDocs: any[] = [
      {
        roomId: 'legacy_telugu_lounge',
        name: 'Telugu Lounge',
        teluguTitle: 'తెలుగు',
        language: 'Telugu',
        type: 'audio',
        avatar: '/mitrulu-logo.webp',
        createdAt: new Date('2025-01-01T00:00:00Z'),
      },
      {
        ...INDIAN_LANGUAGE_COMMUNITY_ROOMS[2], // Hindi with custom uploaded avatar
        avatar: 'https://cdn.example.com/custom-hindi-community.webp',
        createdAt: new Date('2025-01-02T00:00:00Z'),
      },
    ];

    const insertedBatches: any[][] = [];
    const upgradedAvatars: Array<{ roomId: string; avatar: string }> = [];

    const mockRepo: any = {
      findAll: async () => [...dbDocs],
      findByRoomId: async (rid: string) => dbDocs.find((d) => d.roomId === rid) || null,
      create: async (doc: any) => {
        dbDocs.push(doc);
        return doc;
      },
      insertMany: async (docs: any[]) => {
        insertedBatches.push(docs);
        dbDocs.push(...docs);
      },
      updateAvatarByRoomId: async (roomId: string, avatar: string) => {
        upgradedAvatars.push({ roomId, avatar });
        const found = dbDocs.find((d) => d.roomId === roomId);
        if (found) found.avatar = avatar;
      },
    };

    const service = new CommunityRoomService(mockRepo, {} as any, () => true);
    const res1 = await service.ensureDefaultCommunityRoomsSeeded();

    // 23 total - 2 already present by language (Telugu + Hindi) = 21 inserted
    assert.equal(res1.added, 21);
    assert.equal(insertedBatches.length, 1);
    assert.equal(dbDocs.length, 23);

    // Telugu legacy /mitrulu-logo.webp upgraded while custom Hindi avatar stayed untouched
    assert.deepEqual(upgradedAvatars, [
      { roomId: 'legacy_telugu_lounge', avatar: '/groups/telugu.webp' },
    ]);
    const hindiDoc = dbDocs.find((d) => d.language === 'Hindi');
    assert.equal(hindiDoc.avatar, 'https://cdn.example.com/custom-hindi-community.webp');

    // Second call skips duplicate DB work unless force=true
    const res2 = await service.ensureDefaultCommunityRoomsSeeded();
    assert.equal(res2.added, 0);
    assert.equal(insertedBatches.length, 1);

    const resForced = await service.ensureDefaultCommunityRoomsSeeded(true);
    assert.equal(resForced.added, 0);
  });

  test('3. fetchCommunityRoomsWithCounts sorts all 23 language rooms before custom groups and supports offline fallback', async () => {
    const origGetCounts = liveKitService.getRoomParticipantCounts.bind(liveKitService);
    (liveKitService as any).getRoomParticipantCounts = async () => new Map<string, number>();

    try {
      const offlineService = new CommunityRoomService({} as any, {} as any, () => false);
      const offlineRooms = await offlineService.fetchCommunityRoomsWithCounts();
      assert.equal(offlineRooms.length, 23);
      assert.equal(offlineRooms[0].roomId, 'comm_telugu');
      assert.equal(offlineRooms[1].roomId, 'comm_english');
      assert.equal(offlineRooms[22].roomId, 'comm_santali');

      const docs: any[] = [
        {
          roomId: 'custom_music_jam',
          name: 'Weekend Music Jam',
          teluguTitle: 'సంగీత విభావరి',
          language: 'All Languages',
          type: 'video',
          avatar: 'https://cdn.example.com/music.webp',
          createdAt: new Date('2025-01-01T00:00:00Z'),
        },
        ...INDIAN_LANGUAGE_COMMUNITY_ROOMS.slice().reverse(),
      ];

      const mockRepo: any = {
        findAll: async () => [...docs],
        findByRoomId: async (rid: string) => docs.find((d) => d.roomId === rid) || null,
        create: async (d: any) => d,
        insertMany: async () => {},
      };

      const onlineService = new CommunityRoomService(mockRepo, {} as any, () => true);
      const sorted = await onlineService.fetchCommunityRoomsWithCounts(true);

      assert.equal(sorted.length, 24);
      assert.equal(sorted[0].roomId, 'comm_telugu');
      assert.equal(sorted[1].roomId, 'comm_english');
      assert.equal(sorted[2].roomId, 'comm_hindi');
      assert.equal(sorted[22].roomId, 'comm_santali');
      assert.equal(sorted[23].roomId, 'custom_music_jam');
    } finally {
      (liveKitService as any).getRoomParticipantCounts = origGetCounts;
    }
  });

  test('4. Community room restrictions enforce Hold, Blocked Users, Verified-Only, Listen-Only, and Disable-Video', () => {
    const service = new CommunityRoomService({} as any, {} as any, () => false);
    const roomId = 'test_restricted_comm';
    communityRoomStoreService.clearRoom(roomId);

    // On Hold blocks entry
    assert.throws(
      () =>
        service.assertUserCanEnterRoom(
          { roomId, isStopped: true, stoppedReason: 'Group on temporary hold' },
          'user_1',
          { id: 'user_1', isVerified: true }
        ),
      (err: any) => err.statusCode === 403 && err.isStopped === true
    );

    // Blocked user cannot enter
    assert.throws(
      () =>
        service.assertUserCanEnterRoom(
          { roomId, isStopped: false, blockedUsers: ['user_1'] },
          'user_1',
          { id: 'user_1', isVerified: true }
        ),
      (err: any) => err.statusCode === 403 && err.isBlocked === true
    );

    // Verified-only rejects unverified member, allows verified member
    assert.throws(
      () =>
        service.assertUserCanEnterRoom(
          { roomId, isStopped: false, restrictions: { verifiedOnly: true } },
          'user_unverified',
          { id: 'user_unverified', isVerified: false }
        ),
      (err: any) => err.statusCode === 403 && err.isVerifiedRestricted === true
    );

    const verifiedAccess = service.assertUserCanEnterRoom(
      {
        roomId,
        isStopped: false,
        restrictions: { listenOnly: true, disableVideo: true, verifiedOnly: true },
      },
      'user_verified',
      { id: 'user_verified', isVerified: true }
    );
    assert.equal(verifiedAccess.isAdmin, false);
    assert.equal(verifiedAccess.restrictions.listenOnly, true);
    assert.equal(verifiedAccess.restrictions.disableVideo, true);

    // Listen-Only & Disable-Video restrict non-admin actions while exempting room admin
    service.handleRoomAction({
      roomId,
      action: 'join',
      actorUserId: 'user_verified',
      actorIsVerified: true,
      dbRoomAdmins: ['admin_1'],
      dbRoomRestrictions: { listenOnly: true, disableVideo: true, verifiedOnly: true },
      participant: { id: 'user_verified', name: 'Member', handle: 'member' },
    });

    const pMember = communityRoomStoreService
      .getSortedParticipants(roomId)
      .find((p) => p.id === 'user_verified');
    assert.equal(pMember?.isMuted, true);
    assert.equal(pMember?.isVideoOff, true);
    assert.equal(pMember?.role, 'listener');

    assert.throws(
      () =>
        service.handleRoomAction({
          roomId,
          action: 'self_mute',
          actorUserId: 'user_verified',
          dbRoomAdmins: ['admin_1'],
          dbRoomRestrictions: { listenOnly: true, disableVideo: true },
        }),
      (err: any) => err.statusCode === 403
    );

    assert.throws(
      () =>
        service.handleRoomAction({
          roomId,
          action: 'self_video',
          actorUserId: 'user_verified',
          dbRoomAdmins: ['admin_1'],
          dbRoomRestrictions: { listenOnly: true, disableVideo: true },
        }),
      (err: any) => err.statusCode === 403
    );

    communityRoomStoreService.clearRoom(roomId);
  });
});
