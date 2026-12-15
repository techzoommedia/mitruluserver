"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.communityRoomRepository = exports.CommunityRoomRepository = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const community_room_model_1 = require("../models/community-room.model");
class CommunityRoomRepository {
    async findAll() {
        return community_room_model_1.CommunityRoomModel.find().sort({ createdAt: 1 }).lean();
    }
    async findByRoomId(roomId) {
        if (mongoose_1.default.isValidObjectId(roomId)) {
            return community_room_model_1.CommunityRoomModel.findOne({
                $or: [{ roomId }, { _id: roomId }],
            });
        }
        return community_room_model_1.CommunityRoomModel.findOne({ roomId });
    }
    async create(data) {
        return community_room_model_1.CommunityRoomModel.create(data);
    }
    async insertMany(docs) {
        if (!docs.length)
            return;
        await community_room_model_1.CommunityRoomModel.insertMany(docs, { ordered: false }).catch((err) => {
            if (err?.code !== 11000 && !err?.writeErrors) {
                throw err;
            }
        });
    }
    async updateAvatarByRoomId(roomId, avatar) {
        await community_room_model_1.CommunityRoomModel.updateOne({ roomId }, { $set: { avatar } });
    }
}
exports.CommunityRoomRepository = CommunityRoomRepository;
exports.communityRoomRepository = new CommunityRoomRepository();
