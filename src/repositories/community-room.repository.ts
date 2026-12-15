import mongoose from 'mongoose';
import { CommunityRoomModel, ICommunityRoom } from '../models/community-room.model';

export interface ICommunityRoomRepository {
  findAll(): Promise<any[]>;
  findByRoomId(roomId: string): Promise<ICommunityRoom | null>;
  create(data: Partial<ICommunityRoom>): Promise<ICommunityRoom>;
  insertMany?(docs: Partial<ICommunityRoom>[]): Promise<void>;
  updateAvatarByRoomId?(roomId: string, avatar: string): Promise<void>;
}

export class CommunityRoomRepository implements ICommunityRoomRepository {
  async findAll(): Promise<any[]> {
    return CommunityRoomModel.find().sort({ createdAt: 1 }).lean();
  }

  async findByRoomId(roomId: string): Promise<ICommunityRoom | null> {
    if (mongoose.isValidObjectId(roomId)) {
      return CommunityRoomModel.findOne({
        $or: [{ roomId }, { _id: roomId }],
      });
    }
    return CommunityRoomModel.findOne({ roomId });
  }

  async create(data: Partial<ICommunityRoom>): Promise<ICommunityRoom> {
    return CommunityRoomModel.create(data);
  }

  async insertMany(docs: Partial<ICommunityRoom>[]): Promise<void> {
    if (!docs.length) return;
    await CommunityRoomModel.insertMany(docs, { ordered: false }).catch((err: any) => {
      if (err?.code !== 11000 && !err?.writeErrors) {
        throw err;
      }
    });
  }

  async updateAvatarByRoomId(roomId: string, avatar: string): Promise<void> {
    await CommunityRoomModel.updateOne({ roomId }, { $set: { avatar } });
  }
}

export const communityRoomRepository = new CommunityRoomRepository();
