import mongoose from 'mongoose';
import { MONGO_URI } from './env';

let isConnectingLoopRunning = false;
let disconnectListenerAttached = false;

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export async function connectMongoDBWithRetry(onConnected?: () => Promise<void>): Promise<void> {
  if (isConnectingLoopRunning) return;
  isConnectingLoopRunning = true;

  if (!disconnectListenerAttached) {
    disconnectListenerAttached = true;
    mongoose.connection.on('disconnected', () => {
      console.warn('[Mitrulu Server] MongoDB disconnected. Background reconnect loop active...');
      if (!isConnectingLoopRunning) {
        connectMongoDBWithRetry(onConnected).catch((err) =>
          console.error('[Mitrulu Server] MongoDB reconnect loop error:', err)
        );
      }
    });
    mongoose.connection.on('reconnected', () => {
      console.log('[Mitrulu Server] MongoDB reconnected successfully.');
    });
  }

  try {
    while (true) {
      try {
        console.log('[Mitrulu Server] Connecting to MongoDB...');
        await mongoose.connect(MONGO_URI, {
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
      } catch (err: any) {
        console.warn('[Mitrulu Server] MongoDB connection failed, retrying in 3s...', err.message);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  } finally {
    isConnectingLoopRunning = false;
  }
}
