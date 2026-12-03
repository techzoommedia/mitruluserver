import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { GroupMessageService } from '../src/services/group-message.service';
import { INDIAN_LANGUAGE_GROUPS, INDIAN_LANGUAGE_GROUP_ORDER } from '../src/data/indianLanguageGroups';
import { ChatGroupModel } from '../src/models/chat-group.model';
import { UserModel } from '../src/models/user.model';
import { groupMessageRepository } from '../src/repositories/group-message.repository';

const EXPECTED_23_IDS = [
  'telugu',
  'english',
  'hindi',
  'tamil',
  'kannada',
  'malayalam',
  'marathi',
  'bengali',
  'gujarati',
  'punjabi',
  'odia',
  'urdu',
  'assamese',
  'konkani',
  'kashmiri',
  'maithili',
  'manipuri',
  'nepali',
  'sanskrit',
  'sindhi',
  'bodo',
  'dogri',
  'santali',
];

describe('All 23 Language Groups (22 Indian Languages + English) Seeding & Ordering', () => {
  test('1. Catalog contains all 22 Official Scheduled Indian Languages + English with dedicated WebP logos', () => {
    assert.equal(INDIAN_LANGUAGE_GROUPS.length, 23);
    assert.deepEqual(
      INDIAN_LANGUAGE_GROUPS.map((g) => g.id),
      EXPECTED_23_IDS
    );
    assert.equal(INDIAN_LANGUAGE_GROUPS[0].id, 'telugu');
    assert.equal(INDIAN_LANGUAGE_GROUPS[0].name, 'Telugu');
    assert.equal(INDIAN_LANGUAGE_GROUPS[0].teluguName, 'మన తెలుగు');
    assert.equal(INDIAN_LANGUAGE_GROUPS[1].id, 'english');
    assert.equal(INDIAN_LANGUAGE_GROUPS[1].name, 'English');
    assert.equal(INDIAN_LANGUAGE_GROUPS[1].teluguName, 'Global');

    for (const group of INDIAN_LANGUAGE_GROUPS) {
      assert.equal(group.isPublic, true);
      assert.equal(group.isHold, false);
      assert.equal(group.avatar, `/groups/${group.id}.webp`);
      assert.ok(group.name.trim().length > 0);
      assert.ok(group.teluguName.trim().length > 0);
      assert.ok(group.description.trim().length > 0);
      assert.equal(INDIAN_LANGUAGE_GROUP_ORDER.has(group.id), true);
    }
  });

  test('2. ensureDefaultGroupSeeded inserts missing groups, upgrades legacy logo paths, and preserves custom avatars', async () => {
    const origFind = ChatGroupModel.find.bind(ChatGroupModel);
    const origInsertMany = ChatGroupModel.insertMany.bind(ChatGroupModel);
    const origBulkWrite = ChatGroupModel.bulkWrite.bind(ChatGroupModel);

    let findCalls = 0;
    const insertedBatches: any[][] = [];
    const bulkOpsList: any[][] = [];
    const dbDocs: any[] = [
      { ...INDIAN_LANGUAGE_GROUPS[0], avatar: '/mitrulu-logo.webp' },
      { ...INDIAN_LANGUAGE_GROUPS[2], avatar: 'https://cdn.example.com/custom-hindi.png' },
    ];

    (ChatGroupModel as any).find = (filter: any) => {
      findCalls += 1;
      const docs = filter?.id?.$in
        ? dbDocs.filter((d) => filter.id.$in.includes(d.id))
        : [...dbDocs];
      return {
        select: () => ({
          lean: async () => docs,
        }),
        sort: () => ({
          lean: async () => docs,
        }),
        lean: async () => docs,
      };
    };

    (ChatGroupModel as any).insertMany = async (docs: any[]) => {
      insertedBatches.push(docs);
      dbDocs.push(...docs);
      return docs;
    };

    (ChatGroupModel as any).bulkWrite = async (ops: any[]) => {
      bulkOpsList.push(ops);
      for (const op of ops) {
        const doc = dbDocs.find((d) => d.id === op.updateOne.filter.id);
        if (doc) doc.avatar = op.updateOne.update.$set.avatar;
      }
      return { modifiedCount: ops.length };
    };

    try {
      const svc = new GroupMessageService(() => true);
      await svc.ensureDefaultGroupSeeded();

      assert.equal(findCalls, 1);
      assert.equal(insertedBatches.length, 1);
      assert.equal(insertedBatches[0].length, 21);
      assert.equal(
        insertedBatches[0].some((d) => d.id === 'english'),
        true,
        'Missing english group should be inserted automatically'
      );
      assert.equal(dbDocs.length, 23);

      // Only the legacy /mitrulu-logo.webp doc ('telugu') is upgraded; custom Hindi avatar is preserved
      assert.equal(bulkOpsList.length, 1);
      assert.equal(bulkOpsList[0].length, 1);
      assert.equal(bulkOpsList[0][0].updateOne.filter.id, 'telugu');
      assert.equal(bulkOpsList[0][0].updateOne.update.$set.avatar, '/groups/telugu.webp');
      assert.equal(
        dbDocs.find((d) => d.id === 'hindi')?.avatar,
        'https://cdn.example.com/custom-hindi.png'
      );

      // Second call uses in-memory cached completion flag without re-querying DB
      await svc.ensureDefaultGroupSeeded();
      assert.equal(findCalls, 1);
    } finally {
      (ChatGroupModel as any).find = origFind;
      (ChatGroupModel as any).insertMany = origInsertMany;
      (ChatGroupModel as any).bulkWrite = origBulkWrite;
    }
  });

  test('3. getGroups returns Telugu, English, remaining 21 Indian languages, then custom admin groups', async () => {
    const origFind = ChatGroupModel.find.bind(ChatGroupModel);
    const origInsertMany = ChatGroupModel.insertMany.bind(ChatGroupModel);
    const origBulkWrite = ChatGroupModel.bulkWrite.bind(ChatGroupModel);
    const origCountDocuments = UserModel.countDocuments.bind(UserModel);
    const origGetLatestMessage = groupMessageRepository.getLatestMessage.bind(groupMessageRepository);

    const customGroup = {
      id: 'cinema_club',
      name: 'Cinema Club',
      teluguName: 'సినిమా క్లబ్',
      description: 'Custom admin community',
      avatar: '/mitrulu-logo.webp',
      isPublic: true,
      category: 'Community',
      customMemberCount: 12,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };

    // Intentionally shuffled DB order
    const shuffledDocs = [
      customGroup,
      ...INDIAN_LANGUAGE_GROUPS.slice().reverse().map((g, idx) => ({
        ...g,
        customMemberCount: idx + 5,
        createdAt: new Date(2025, 0, idx + 1),
      })),
    ];

    (ChatGroupModel as any).find = (filter: any) => {
      const docs = filter?.id?.$in
        ? shuffledDocs.filter((d) => filter.id.$in.includes(d.id))
        : [...shuffledDocs];
      return {
        select: () => ({
          lean: async () => docs,
        }),
        sort: () => ({
          lean: async () => docs,
        }),
        lean: async () => docs,
      };
    };
    (ChatGroupModel as any).insertMany = async () => [];
    (ChatGroupModel as any).bulkWrite = async () => ({ modifiedCount: 0 });
    (UserModel as any).countDocuments = async () => 100;
    (groupMessageRepository as any).getLatestMessage = async () => null;

    try {
      const svc = new GroupMessageService(() => true);
      const result = await svc.getGroups();

      assert.equal(result.length, 24);
      assert.deepEqual(
        result.slice(0, 23).map((g) => g.id),
        EXPECTED_23_IDS
      );
      assert.equal(result[23].id, 'cinema_club');
      assert.equal(result[0].name, 'Telugu');
      assert.equal(result[0].teluguName, 'మన తెలుగు');
      assert.equal(result[0].avatar, '/groups/telugu.webp');
      assert.equal(result[0].memberCount, 0);
      assert.equal(result[0].isMember, false);
      assert.equal(result[1].id, 'english');
      assert.equal(result[1].avatar, '/groups/english.webp');
    } finally {
      (ChatGroupModel as any).find = origFind;
      (ChatGroupModel as any).insertMany = origInsertMany;
      (ChatGroupModel as any).bulkWrite = origBulkWrite;
      (UserModel as any).countDocuments = origCountDocuments;
      (groupMessageRepository as any).getLatestMessage = origGetLatestMessage;
    }
  });

  test('4. Empty groups show 0 members (never 1) and require explicit Join before reading/sending/viewing members', async () => {
    const origFindOneGroup = ChatGroupModel.findOne.bind(ChatGroupModel);
    const origFindOneAndUpdate = ChatGroupModel.findOneAndUpdate.bind(ChatGroupModel);
    const origFindGroup = ChatGroupModel.find.bind(ChatGroupModel);
    const origInsertMany = ChatGroupModel.insertMany.bind(ChatGroupModel);
    const origBulkWrite = ChatGroupModel.bulkWrite.bind(ChatGroupModel);
    const origFindOneUser = UserModel.findOne.bind(UserModel);
    const origFindUsers = UserModel.find.bind(UserModel);
    const origCountUsers = UserModel.countDocuments.bind(UserModel);
    const origFindMsgs = groupMessageRepository.findMessagesByGroup.bind(groupMessageRepository);
    const origGetLatest = groupMessageRepository.getLatestMessage.bind(groupMessageRepository);

    const groupDoc: any = {
      ...INDIAN_LANGUAGE_GROUPS.find((g) => g.id === 'malayalam')!,
      members: [] as string[],
      admins: [] as string[],
    };

    (ChatGroupModel as any).find = () => ({
      select: () => ({ lean: async () => [groupDoc] }),
      sort: () => ({ lean: async () => [groupDoc] }),
      lean: async () => [groupDoc],
    });
    (ChatGroupModel as any).insertMany = async () => [];
    (ChatGroupModel as any).bulkWrite = async () => ({ modifiedCount: 0 });
    (ChatGroupModel as any).findOne = (filter: any) => ({
      select: () => ({
        lean: async () => (filter?.id === 'malayalam' ? { ...groupDoc } : null),
      }),
      lean: async () => (filter?.id === 'malayalam' ? { ...groupDoc } : null),
    });
    (ChatGroupModel as any).findOneAndUpdate = (filter: any, update: any) => ({
      lean: async () => {
        if (filter?.id !== 'malayalam') return null;
        if (update?.$addToSet?.members) {
          const val = String(update.$addToSet.members);
          if (!groupDoc.members.includes(val)) groupDoc.members.push(val);
        }
        if (update?.$pull?.members?.$in) {
          const rm = new Set(update.$pull.members.$in.map(String));
          groupDoc.members = groupDoc.members.filter((m: string) => !rm.has(m));
        }
        return { ...groupDoc };
      },
    });
    (UserModel as any).findOne = () => ({
      lean: () => ({
        exec: async () => null,
      }),
    });
    (UserModel as any).countDocuments = async () => groupDoc.members.length;
    (UserModel as any).find = () => ({
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () =>
                groupDoc.members.map((id: string) => ({
                  _id: id,
                  name: 'Joined Friend',
                  handle: id,
                  mitraId: id,
                })),
            }),
          }),
        }),
      }),
    });
    (groupMessageRepository as any).findMessagesByGroup = async () => [
      { id: 'msg_1', groupId: 'malayalam', senderId: 'other', text: 'Secret hello' },
    ];
    (groupMessageRepository as any).getLatestMessage = async () => ({
      text: 'Latest chat text',
      senderName: 'Other',
      timestamp: Date.now(),
    });

    try {
      const svc = new GroupMessageService(() => true);

      // Before joining: memberCount is 0, isMember is false, lastMessage is hidden
      const beforeGroups = await svc.getGroups('new_user_1');
      assert.equal(beforeGroups[0].memberCount, 0);
      assert.equal(beforeGroups[0].isMember, false);
      assert.equal(beforeGroups[0].lastMessage, undefined);

      // Non-member cannot read messages or view members
      await assert.rejects(
        () => svc.getMessages('malayalam', 20, undefined, 'new_user_1'),
        (err: any) => err?.statusCode === 403 && err?.code === 'GROUP_MEMBERSHIP_REQUIRED'
      );
      await assert.rejects(
        () => svc.getGroupMembers('malayalam', { viewerUserId: 'new_user_1' }),
        (err: any) => err?.statusCode === 403 && err?.code === 'GROUP_MEMBERSHIP_REQUIRED'
      );

      // Explicit Join
      const joined = await svc.joinGroup('malayalam', 'new_user_1');
      assert.equal(joined.isMember, true);
      assert.equal(joined.memberCount, 1);

      const afterGroups = await svc.getGroups('new_user_1');
      assert.equal(afterGroups[0].memberCount, 1);
      assert.equal(afterGroups[0].isMember, true);
      assert.equal(afterGroups[0].lastMessage?.text, 'Latest chat text');

      // Member can now read messages and list actual joined members
      const msgs = await svc.getMessages('malayalam', 20, undefined, 'new_user_1');
      assert.equal(msgs.length, 1);
      const mems = await svc.getGroupMembers('malayalam', { viewerUserId: 'new_user_1' });
      assert.equal(mems.totalMembers, 1);
      assert.equal(mems.members.length, 1);

      // Leave returns group back to 0 members & revokes access
      const left = await svc.leaveGroup('malayalam', 'new_user_1');
      assert.equal(left.isMember, false);
      assert.equal(left.memberCount, 0);

      await assert.rejects(
        () => svc.getMessages('malayalam', 20, undefined, 'new_user_1'),
        (err: any) => err?.statusCode === 403
      );
    } finally {
      (ChatGroupModel as any).findOne = origFindOneGroup;
      (ChatGroupModel as any).findOneAndUpdate = origFindOneAndUpdate;
      (ChatGroupModel as any).find = origFindGroup;
      (ChatGroupModel as any).insertMany = origInsertMany;
      (ChatGroupModel as any).bulkWrite = origBulkWrite;
      (UserModel as any).findOne = origFindOneUser;
      (UserModel as any).find = origFindUsers;
      (UserModel as any).countDocuments = origCountUsers;
      (groupMessageRepository as any).findMessagesByGroup = origFindMsgs;
      (groupMessageRepository as any).getLatestMessage = origGetLatest;
    }
  });

  test('5. Orphaned/deleted member IDs are reconciled and pruned so getGroups count always matches getGroupMembers', async () => {
    const origFindOneGroup = ChatGroupModel.findOne.bind(ChatGroupModel);
    const origFindGroup = ChatGroupModel.find.bind(ChatGroupModel);
    const origUpdateOne = ChatGroupModel.updateOne.bind(ChatGroupModel);
    const origInsertMany = ChatGroupModel.insertMany.bind(ChatGroupModel);
    const origBulkWrite = ChatGroupModel.bulkWrite.bind(ChatGroupModel);
    const origFindOneUser = UserModel.findOne.bind(UserModel);
    const origFindUsers = UserModel.find.bind(UserModel);
    const origCountUsers = UserModel.countDocuments.bind(UserModel);
    const origGetLatest = groupMessageRepository.getLatestMessage.bind(groupMessageRepository);

    const realUserId = '6b11626605d10448de85600c';
    const deletedUserId = '6b0fc9315374a82646da53b7';
    const teluguDoc: any = {
      ...INDIAN_LANGUAGE_GROUPS[0],
      members: [deletedUserId, realUserId],
      admins: [],
    };
    const hindiDoc: any = {
      ...INDIAN_LANGUAGE_GROUPS[2],
      members: [deletedUserId],
      admins: [],
    };
    const docs = [teluguDoc, hindiDoc];
    const prunedUpdates: Array<{ id: string; removed: string[] }> = [];

    (ChatGroupModel as any).find = () => ({
      select: () => ({ lean: async () => docs.map((d) => ({ ...d, members: [...d.members] })) }),
      sort: () => ({ lean: async () => docs.map((d) => ({ ...d, members: [...d.members] })) }),
      lean: async () => docs.map((d) => ({ ...d, members: [...d.members] })),
    });
    (ChatGroupModel as any).findOne = (filter: any) => {
      const match = docs.find((d) => d.id === filter?.id);
      return {
        select: () => ({ lean: async () => (match ? { ...match, members: [...match.members] } : null) }),
        lean: async () => (match ? { ...match, members: [...match.members] } : null),
      };
    };
    (ChatGroupModel as any).updateOne = async (filter: any, update: any) => {
      const removed = update?.$pull?.members?.$in || [];
      prunedUpdates.push({ id: filter?.id, removed });
      const target = docs.find((d) => d.id === filter?.id);
      if (target) {
        target.members = target.members.filter((m: string) => !removed.includes(m));
      }
      return { modifiedCount: 1 };
    };
    (ChatGroupModel as any).insertMany = async () => [];
    (ChatGroupModel as any).bulkWrite = async () => ({ modifiedCount: 0 });
    (groupMessageRepository as any).getLatestMessage = async () => null;

    const realUserRecord = {
      _id: realUserId,
      name: 'mitruluapp',
      teluguName: 'mitruluapp',
      handle: 'mitruluapp',
      mitraId: 'mitruluapp',
      moderationStatus: 'normal',
    };

    (UserModel as any).findOne = () => ({
      lean: () => ({ exec: async () => realUserRecord }),
    });
    (UserModel as any).countDocuments = async () => 1;
    (UserModel as any).find = () => ({
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () => [realUserRecord],
            }),
          }),
        }),
      }),
    });

    try {
      const svc = new GroupMessageService(() => true);
      const groups = await svc.getGroups(realUserId);

      // Telugu had 1 deleted + 1 real user -> accurately counts 1 (matching modal)
      const telugu = groups.find((g) => g.id === 'telugu')!;
      assert.equal(telugu.memberCount, 1);
      assert.equal(telugu.isMember, true);

      // Hindi had only 1 deleted user -> accurately counts 0 (no ghost "1 members")
      const hindi = groups.find((g) => g.id === 'hindi')!;
      assert.equal(hindi.memberCount, 0);
      assert.equal(hindi.isMember, false);

      // Orphaned deleted ID was queued for cleanup
      assert.equal(prunedUpdates.some((u) => u.id === 'telugu' && u.removed.includes(deletedUserId)), true);
      assert.equal(prunedUpdates.some((u) => u.id === 'hindi' && u.removed.includes(deletedUserId)), true);

      const modalRes = await svc.getGroupMembers('telugu', { viewerUserId: realUserId });
      assert.equal(modalRes.totalMembers, telugu.memberCount);
      assert.equal(modalRes.members.length, 1);
      assert.equal(modalRes.members[0].handle, 'mitruluapp');
    } finally {
      (ChatGroupModel as any).findOne = origFindOneGroup;
      (ChatGroupModel as any).find = origFindGroup;
      (ChatGroupModel as any).updateOne = origUpdateOne;
      (ChatGroupModel as any).insertMany = origInsertMany;
      (ChatGroupModel as any).bulkWrite = origBulkWrite;
      (UserModel as any).findOne = origFindOneUser;
      (UserModel as any).find = origFindUsers;
      (UserModel as any).countDocuments = origCountUsers;
      (groupMessageRepository as any).getLatestMessage = origGetLatest;
    }
  });
});
