import crypto from 'crypto';
import { Response } from 'express';
import mongoose from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { IS_PRODUCTION, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } from '../config/env';
import InstitutionModel from '../models/institution.model';
import DonationModel from '../models/donation.model';

export class SevaController {
  async getInstitutions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';
      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 30));

      const filter: any = {};
      if (type && type !== 'all') {
        filter.type = type;
      }

      const institutions = await InstitutionModel.find(filter)
        .select('-bankAccount.accountNumber')
        .sort({ residentsCount: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();
      res.json({ success: true, institutions, page, limit });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to fetch institutions' });
    }
  }

  async getInstitutionBySlug(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { slug } = req.params;
      const institution = await InstitutionModel.findOne({ slug })
        .select('-bankAccount.accountNumber')
        .lean();
      if (!institution) {
        res.status(404).json({ error: 'Institution not found' });
        return;
      }
      res.json({ success: true, institution });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }

  async createDonationOrder(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { institutionId, amount, donorName, donorEmail, donorPhone, purpose = 'general', isAnonymous = false } = req.body || {};
      const grossAmount = Number(amount);
      if (!Number.isFinite(grossAmount) || grossAmount <= 0 || grossAmount > 10_000_000) {
        res.status(400).json({ error: 'Valid donation amount is required' });
        return;
      }
      if (!institutionId || !mongoose.Types.ObjectId.isValid(String(institutionId))) {
        res.status(400).json({ error: 'Valid institutionId is required' });
        return;
      }

      const trackingId = `SEVA-TXN-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      let razorpayOrderId: string | undefined;
      if (RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET) {
        try {
          const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
          const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              amount: Math.round(grossAmount * 100),
              currency: 'INR',
              receipt: trackingId,
            }),
          });
          const rzpData: any = await rzpResp.json();
          if (rzpResp.ok && rzpData?.id) {
            razorpayOrderId = String(rzpData.id);
          }
        } catch {
          // handled below
        }
      }

      if (!razorpayOrderId && IS_PRODUCTION) {
        res.status(502).json({ error: 'Unable to create Razorpay donation order' });
        return;
      }

      const donation = await DonationModel.create({
        trackingId,
        donorId: req.userId && mongoose.Types.ObjectId.isValid(req.userId) ? new mongoose.Types.ObjectId(req.userId) : undefined,
        donorName: donorName || 'Anonymous Donor',
        donorEmail: donorEmail || '',
        donorPhone: donorPhone || '',
        institutionId: new mongoose.Types.ObjectId(String(institutionId)),
        purpose,
        isAnonymous: Boolean(isAnonymous),
        grossAmount,
        paymentGatewayFee: 0,
        cloudPlatformFee: 0,
        platformTipAmount: 0,
        netSettlementAmount: grossAmount,
        paymentStatus: 'pending',
        ...(razorpayOrderId ? { razorpayOrderId } : {}),
      });

      res.json({
        success: true,
        trackingId,
        orderId: razorpayOrderId,
        keyId: RAZORPAY_KEY_ID || undefined,
        amount: grossAmount,
        donationId: donation._id.toString(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to create donation order' });
    }
  }

  async verifyDonation(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { trackingId, razorpayPaymentId, razorpayOrderId, razorpaySignature } = req.body || {};
      const cleanTrackingId = String(trackingId || '').trim();
      const cleanPaymentId = String(razorpayPaymentId || '').trim();
      const cleanOrderId = String(razorpayOrderId || '').trim();
      const cleanSignature = String(razorpaySignature || '').trim();

      if (!cleanTrackingId || !cleanPaymentId || !cleanOrderId || !cleanSignature) {
        res.status(400).json({ error: 'trackingId, razorpayOrderId, razorpayPaymentId, and razorpaySignature are required' });
        return;
      }

      if (!RAZORPAY_KEY_SECRET) {
        res.status(503).json({ error: 'Payment verification secret not configured' });
        return;
      }

      const expected = crypto.createHmac('sha256', RAZORPAY_KEY_SECRET).update(`${cleanOrderId}|${cleanPaymentId}`).digest('hex');
      const bufA = Buffer.from(expected, 'utf8');
      const bufB = Buffer.from(cleanSignature, 'utf8');
      if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
        res.status(400).json({ error: 'Invalid payment signature' });
        return;
      }

      const claimed = await DonationModel.findOneAndUpdate(
        {
          trackingId: cleanTrackingId,
          paymentStatus: 'pending',
        },
        {
          $set: {
            paymentStatus: 'captured',
            razorpayPaymentId: cleanPaymentId,
            razorpayOrderId: cleanOrderId,
            razorpaySignature: cleanSignature,
          },
        },
        { new: true }
      );

      if (!claimed) {
        res.status(409).json({ error: 'Donation not found or already verified' });
        return;
      }

      // Atomic increment happens strictly once on the pending -> captured transition
      await InstitutionModel.findByIdAndUpdate(claimed.institutionId, {
        $inc: { currentMonthRaised: claimed.netSettlementAmount },
      });

      res.json({ success: true, trackingId: cleanTrackingId, donation: claimed });
    } catch (err: any) {
      if (err?.code === 11000) {
        res.status(409).json({ error: 'Donation payment already verified' });
        return;
      }
      res.status(500).json({ error: err.message });
    }
  }

  async trackDonation(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { trackingId } = req.params;
      const donation: any = await DonationModel.findOne({ trackingId })
        .populate('institutionId', 'name teluguName coverImage address')
        .lean();

      if (!donation) {
        res.status(404).json({ error: 'Donation not found' });
        return;
      }

      res.json({ success: true, donation });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
}

export const sevaController = new SevaController();
export default sevaController;

