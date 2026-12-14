import mongoose, { Schema, Document } from 'mongoose';

export interface IWalletOrder extends Document {
  orderId: string;
  userId: mongoose.Types.ObjectId;
  packageId: string;
  coins: number;
  amountPaise: number;
  currency: string;
  status: 'pending' | 'captured' | 'failed';
  paymentId?: string;
  signatureVerified?: boolean;
  capturedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export const WalletOrderSchema = new Schema<IWalletOrder>(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    packageId: { type: String, required: true },
    coins: { type: Number, required: true },
    amountPaise: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['pending', 'captured', 'failed'],
      default: 'pending',
      index: true,
    },
    paymentId: { type: String, sparse: true, unique: true },
    signatureVerified: { type: Boolean, default: false },
    capturedAt: { type: Date },
  },
  { collection: 'walletorders', timestamps: true }
);

WalletOrderSchema.index({ userId: 1, status: 1, createdAt: -1 });

export const WalletOrderModel: mongoose.Model<IWalletOrder> =
  (mongoose.models.WalletOrder as mongoose.Model<IWalletOrder>) ||
  mongoose.model<IWalletOrder>('WalletOrder', WalletOrderSchema);

export default WalletOrderModel;
