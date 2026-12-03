import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { messageService } from '../src/services/message.service';
import { messageRepository } from '../src/repositories/message.repository';
import { groupMessageService } from '../src/services/group-message.service';
import { groupMessageRepository } from '../src/repositories/group-message.repository';
import { UserModel } from '../src/models/user.model';
import { ChatGroupModel } from '../src/models/chat-group.model';
import { walletController } from '../src/controllers/wallet.controller';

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
        text: 'Happy Birthday Mama!',
        type: 'custom_gift',
        giftId: 'telugu_heart',
        giftData: { id: 'telugu_heart', name: 'Telugu Premalu Heart', note: 'Happy Birthday Mama!' },
      });

      assert.equal(giftResult.type, 'custom_gift');
      assert.equal(giftResult.giftId, 'telugu_heart');
      assert.deepEqual(giftResult.giftData, {
        id: 'telugu_heart',
        name: 'Telugu Premalu Heart',
        note: 'Happy Birthday Mama!',
      });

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
      lean: async () => ({ id: 'telugu', isHold: false, members: ['user_a'] }),
    });
    (groupMessageRepository as any).findMessageById = async (id: string) => groupStore.get(id) || null;
    (groupMessageRepository as any).createMessage = async (doc: any) => {
      const saved = { ...doc, toObject: () => ({ ...doc }) };
      groupStore.set(doc.id, saved);
      return saved;
    };

    try {
      await assert.rejects(
        () =>
          groupMessageService.sendGroupMessage({
            id: 'gmsg_blocked_non_member',
            groupId: 'telugu',
            senderId: 'outsider_user',
            senderName: 'Outsider',
            text: 'Unauthorized send',
          }),
        /join this group/i
      );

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

  test('Wallet sendGift checks catalog cost, rejects insufficient coins, and deducts/credits atomically', async () => {
    const origFindById = UserModel.findById.bind(UserModel);
    const origFindOne = UserModel.findOne.bind(UserModel);
    const origFindOneAndUpdate = UserModel.findOneAndUpdate.bind(UserModel);

    const balances: Record<string, any> = {
      sender_1: { _id: 'sender_1', name: 'Sender', handle: 'sender', coins: 60, earnedCoins: 0 },
      peer_1: { _id: 'peer_1', name: 'Peer', handle: 'peer', coins: 10, earnedCoins: 10 },
    };

    (UserModel as any).findById = (id: string) => ({
      select: () => ({
        lean: async () => balances[String(id)] || null,
      }),
    });
    (UserModel as any).findOne = (query: any) => {
      const or = query?.$or || [];
      for (const cond of or) {
        for (const u of Object.values(balances)) {
          if (cond.handle && u.handle === cond.handle) return u;
          if (cond.mitraId && u.handle === cond.mitraId) return u;
        }
      }
      return null;
    };
    (UserModel as any).findOneAndUpdate = async (filter: any, update: any) => {
      const target = balances[String(filter._id)];
      if (!target) return null;
      const minRequired = filter?.coins?.$gte;
      if (typeof minRequired === 'number' && target.coins < minRequired) {
        return null;
      }
      if (typeof update?.$inc?.coins === 'number') {
        target.coins += update.$inc.coins;
      }
      if (typeof update?.$inc?.earnedCoins === 'number') {
        target.earnedCoins += update.$inc.earnedCoins;
      }
      return target;
    };

    const mockRes = () => {
      const out: { statusCode: number; body: any } = { statusCode: 200, body: null };
      return {
        out,
        res: {
          status(code: number) {
            out.statusCode = code;
            return this;
          },
          json(payload: any) {
            out.body = payload;
          },
        } as any,
      };
    };

    try {
      // 1. kasula_peru costs 100 coins -> sender has 60 -> 400 insufficientCoins
      const r1 = mockRes();
      await walletController.sendGift(
        { userId: 'sender_1', body: { giftId: 'kasula_peru', costCoins: 1, recipientId: 'peer' } } as any,
        r1.res
      );
      assert.equal(r1.out.statusCode, 400);
      assert.equal(r1.out.body.insufficientCoins, true);
      assert.equal(r1.out.body.requiredCoins, 100);
      assert.equal(r1.out.body.currentCoins, 60);
      assert.equal(balances.sender_1.coins, 60);

      // 2. telugu_heart costs 25 coins -> deducts 25 from sender and credits 25 to peer
      const r2 = mockRes();
      await walletController.sendGift(
        { userId: 'sender_1', body: { giftId: 'telugu_heart', recipientId: 'peer' } } as any,
        r2.res
      );
      assert.equal(r2.out.statusCode, 200);
      assert.equal(r2.out.body.success, true);
      assert.equal(r2.out.body.costCoins, 25);
      assert.equal(r2.out.body.senderCoins, 35);
      assert.equal(balances.sender_1.coins, 35);
      assert.equal(balances.peer_1.coins, 35);

      // 3. irani_chai in group -> deducts 20 from sender (leaving 15)
      const r3 = mockRes();
      await walletController.sendGift(
        { userId: 'sender_1', body: { giftId: 'irani_chai', groupId: 'telugu' } } as any,
        r3.res
      );
      assert.equal(r3.out.statusCode, 200);
      assert.equal(r3.out.body.costCoins, 20);
      assert.equal(r3.out.body.senderCoins, 15);
      assert.equal(balances.sender_1.coins, 15);
    } finally {
      (UserModel as any).findById = origFindById;
      (UserModel as any).findOne = origFindOne;
      (UserModel as any).findOneAndUpdate = origFindOneAndUpdate;
    }
  });
});
