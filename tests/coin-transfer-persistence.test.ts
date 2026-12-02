import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { messageService } from '../src/services/message.service';
import { messageRepository } from '../src/repositories/message.repository';
import { groupMessageService } from '../src/services/group-message.service';
import { groupMessageRepository } from '../src/repositories/group-message.repository';
import { UserModel } from '../src/models/user.model';
import { ChatGroupModel } from '../src/models/chat-group.model';

describe('Message & Group Coin/Gift Metadata Persistence', () => {
  test('Direct message service saves and returns coin_transfer and custom_gift metadata', async () => {
    const origFindOneUser = UserModel.findOne.bind(UserModel);
    const origUpsert = messageRepository.upsertMessage.bind(messageRepository);
    const origFindMessages = messageRepository.findMessages.bind(messageRepository);
    const origFindById = messageRepository.findMessageById.bind(messageRepository);

    const dbStore = new Map<string, any>();

    (UserModel as any).findOne = () => ({
      lean: () => ({
        exec: async () => null,
      }),
    });
    (messageRepository as any).upsertMessage = async (doc: any) => {
      dbStore.set(doc.id, { ...doc });
      return dbStore.get(doc.id);
    };
    (messageRepository as any).findMessages = async () => Array.from(dbStore.values()).reverse();
    (messageRepository as any).findMessageById = async (id: string) => dbStore.get(id) || null;

    try {
      const coinResult = await messageService.sendMessage({
        id: 'dm_coin_test_1',
        senderId: 'user_a',
        targetUserId: 'user_b',
        text: 'Sent 100 Coins 🪙',
        type: 'coin_transfer',
        coinAmount: 100,
      });

      assert.equal(coinResult.type, 'coin_transfer');
      assert.equal(coinResult.coinAmount, 100);
      assert.equal(dbStore.get('dm_coin_test_1')?.type, 'coin_transfer');
      assert.equal(dbStore.get('dm_coin_test_1')?.coinAmount, 100);

      const giftResult = await messageService.sendMessage({
        id: 'dm_gift_test_1',
        senderId: 'user_a',
        targetUserId: 'user_b',
        text: 'Telugu Premalu Heart',
        type: 'custom_gift',
        giftId: 'telugu_heart',
        giftData: { id: 'telugu_heart', name: 'Telugu Premalu Heart' },
      });

      assert.equal(giftResult.type, 'custom_gift');
      assert.equal(giftResult.giftId, 'telugu_heart');
      assert.deepEqual(giftResult.giftData, { id: 'telugu_heart', name: 'Telugu Premalu Heart' });

      const fetched = await messageService.getMessages('user_a', 'user_b', 20);
      const reloadedCoin = fetched.messages.find((m) => m.id === 'dm_coin_test_1');
      assert.equal(reloadedCoin?.type, 'coin_transfer');
      assert.equal(reloadedCoin?.coinAmount, 100);

      await assert.rejects(
        () => messageService.editMessage('user_a', 'dm_coin_test_1', 'Hacked text'),
        /cannot be edited/i
      );
    } finally {
      (UserModel as any).findOne = origFindOneUser;
      (messageRepository as any).upsertMessage = origUpsert;
      (messageRepository as any).findMessages = origFindMessages;
      (messageRepository as any).findMessageById = origFindById;
    }
  });

  test('Group message service saves coin_transfer metadata and blocks edits', async () => {
    const origFindOneGroup = ChatGroupModel.findOne.bind(ChatGroupModel);
    const origFindById = groupMessageRepository.findMessageById.bind(groupMessageRepository);
    const origCreate = groupMessageRepository.createMessage.bind(groupMessageRepository);

    const groupStore = new Map<string, any>();

    (ChatGroupModel as any).findOne = () => ({
      lean: async () => ({ id: 'telugu', isHold: false }),
    });
    (groupMessageRepository as any).findMessageById = async (id: string) => groupStore.get(id) || null;
    (groupMessageRepository as any).createMessage = async (doc: any) => {
      const saved = { ...doc, toObject: () => ({ ...doc }) };
      groupStore.set(doc.id, saved);
      return saved;
    };

    try {
      const created = await groupMessageService.sendGroupMessage({
        id: 'gmsg_coin_test_1',
        groupId: 'telugu',
        senderId: 'user_a',
        senderName: 'Srikanth',
        text: 'Gifted 500 Coins to the community 🪙',
        type: 'coin_transfer',
        coinAmount: 500,
      });

      assert.equal(created.type, 'coin_transfer');
      assert.equal(created.coinAmount, 500);

      await assert.rejects(
        () => groupMessageService.editGroupMessage('user_a', 'gmsg_coin_test_1', 'Edited'),
        /cannot be edited/i
      );
    } finally {
      (ChatGroupModel as any).findOne = origFindOneGroup;
      (groupMessageRepository as any).findMessageById = origFindById;
      (groupMessageRepository as any).createMessage = origCreate;
    }
  });
});
