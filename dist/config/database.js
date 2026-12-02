"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDatabaseConnected = isDatabaseConnected;
exports.connectMongoDBWithRetry = connectMongoDBWithRetry;
const mongoose_1 = __importDefault(require("mongoose"));
const env_1 = require("./env");
let isConnectingLoopRunning = false;
let disconnectListenerAttached = false;
function isDatabaseConnected() {
    return mongoose_1.default.connection.readyState === 1;
}
async function connectMongoDBWithRetry(onConnected) {
    if (isConnectingLoopRunning)
        return;
    isConnectingLoopRunning = true;
    if (!disconnectListenerAttached) {
        disconnectListenerAttached = true;
        mongoose_1.default.connection.on('disconnected', () => {
            console.warn('[Mitrulu Server] MongoDB disconnected. Background reconnect loop active...');
            if (!isConnectingLoopRunning) {
                connectMongoDBWithRetry(onConnected).catch((err) => console.error('[Mitrulu Server] MongoDB reconnect loop error:', err));
            }
        });
        mongoose_1.default.connection.on('reconnected', () => {
            console.log('[Mitrulu Server] MongoDB reconnected successfully.');
        });
    }
    try {
        while (true) {
            try {
                console.log('[Mitrulu Server] Connecting to MongoDB...');
                await mongoose_1.default.connect(env_1.MONGO_URI, {
                    serverSelectionTimeoutMS: 8000,
                    connectTimeoutMS: 8000,
                    socketTimeoutMS: 30000,
                    family: 4,
                });
                console.log('[Mitrulu Server] MongoDB Connected successfully.');
                if (onConnected) {
                    await onConnected();
                }
                break;
            }
            catch (err) {
                console.warn('[Mitrulu Server] MongoDB connection failed, retrying in 3s...', err.message);
                await new Promise((resolve) => setTimeout(resolve, 3000));
            }
        }
    }
    finally {
        isConnectingLoopRunning = false;
    }
}
