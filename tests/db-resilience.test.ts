import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../src/config/env';
import { GroupMessageService } from '../src/services/group-message.service';
import { UserController } from '../src/controllers/user.controller';
import { CircleController } from '../src/controllers/circle.controller';
import { callSessionRepository } from '../src/repositories/call-session.repository';
import { healthController } from '../src/controllers/health.controller';

describe('Database Resilience & Offline Fast-Fail Guards', () => {
  test('1. HealthController explicitly reports db status (connected vs disconnected)', () => {
    const origDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    let payload: any = null;
    const res: any = {
      json: (body: any) => {
        payload = body;
      },
    };

    try {
      Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
      healthController.getHealth({} as any, res);
      assert.equal(payload.status, 'ok');
      assert.equal(payload.db, 'disconnected');

      Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
      healthController.getHealth({} as any, res);
      assert.equal(payload.db, 'connected');
    } finally {
      if (origDesc) {
        Object.defineProperty(mongoose.connection, 'readyState', origDesc);
      }
    }
  });

  test('2. UserController.getUsers returns fast 503 instead of 10s Mongoose buffering timeout when DB is disconnected', async () => {
    const origDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });

    const controller = new UserController();
    let statusCode = 200;
    let body: any = null;
    const res: any = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: any) {
        body = data;
      },
    };

    const start = Date.now();
    try {
      await controller.getUsers({ query: { q: 'kan', limit: '15' } } as any, res);
      const elapsed = Date.now() - start;

      assert.equal(statusCode, 503);
      assert.equal(body.code, 'DB_UNAVAILABLE');
      assert.deepEqual(body.users, []);
      assert.ok(elapsed < 500, `Expected instant fail (<500ms), got ${elapsed}ms`);
    } finally {
      if (origDesc) {
        Object.defineProperty(mongoose.connection, 'readyState', origDesc);
      }
    }
  });

  test('3. GroupMessageService falls back immediately to all 23 default groups when DB is disconnected', async () => {
    const svc = new GroupMessageService(() => false);
    const groups = await svc.getGroups();

    assert.equal(groups.length, 23);
    assert.equal(groups[0].id, 'telugu');
    assert.equal(groups[0].avatar, '/groups/telugu.webp');
    assert.equal(groups[1].id, 'english');
    assert.equal(groups[1].avatar, '/groups/english.webp');

    const members = await svc.getGroupMembers('telugu', { page: 1, limit: 20 });
    assert.deepEqual(members.members, []);
    assert.equal(members.totalMembers, 0);
  });

  test('4. CircleController.getCallHistory fast-fails with 503 DB_UNAVAILABLE when DB is disconnected and rejects x-mitrulu-userid spoofing', async () => {
    const origDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });

    const controller = new CircleController();
    let statusCode = 200;
    let body: any = null;
    const res: any = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: any) {
        body = data;
      },
    };

    const signedToken = jwt.sign({ userId: 'user-123' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });

    const start = Date.now();
    try {
      // Unauthenticated x-mitrulu-userid header alone must be rejected with 401
      await controller.getCallHistory(
        { query: { limit: '10' }, headers: { 'x-mitrulu-userid': 'user-123' } } as any,
        res
      );
      assert.equal(statusCode, 401);

      statusCode = 200;
      await controller.getCallHistory(
        { query: { limit: '10' }, headers: { authorization: `Bearer ${signedToken}` } } as any,
        res
      );
      const elapsed = Date.now() - start;

      assert.equal(statusCode, 503);
      assert.equal(body.code, 'DB_UNAVAILABLE');
      assert.deepEqual(body.calls, []);
      assert.ok(elapsed < 500, `Expected instant fail (<500ms), got ${elapsed}ms`);

      // When connected and findRecentCalls resolves, it returns formatted calls
      Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
      const origFind = callSessionRepository.findRecentCalls.bind(callSessionRepository);
      callSessionRepository.findRecentCalls = async (uid: string) => {
        assert.equal(uid, 'user-123');
        return [
          {
            _id: 'call_db_1',
            callId: 'c1',
            roomName: 'r1',
            callerId: 'user-123',
            targetUserId: 'user-456',
            targetUserName: 'Priya',
            callType: 'audio',
            status: 'ended',
            durationSeconds: 45,
            createdAt: new Date('2026-12-02T10:00:00Z'),
          },
        ];
      };
      try {
        statusCode = 200;
        await controller.getCallHistory(
          { query: { limit: '10' }, headers: { authorization: `Bearer ${signedToken}` } } as any,
          res
        );
        assert.equal(statusCode, 200);
        assert.equal(body.success, true);
        assert.equal(body.calls.length, 1);
        assert.equal(body.calls[0].direction, 'outgoing');
        assert.equal(body.calls[0].otherUser.name, 'Priya');
      } finally {
        callSessionRepository.findRecentCalls = origFind;
      }
    } finally {
      if (origDesc) {
        Object.defineProperty(mongoose.connection, 'readyState', origDesc);
      }
    }
  });
});
