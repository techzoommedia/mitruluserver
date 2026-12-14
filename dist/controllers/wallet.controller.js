"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletController = exports.WalletController = void 0;
const crypto_1 = __importDefault(require("crypto"));
const mongoose_1 = __importDefault(require("mongoose"));
const env_1 = require("../config/env");
const user_model_1 = __importDefault(require("../models/user.model"));
const wallet_order_model_1 = __importDefault(require("../models/wallet-order.model"));
const socket_manager_1 = require("../sockets/socket.manager");
const PACKAGE_RATES = {
    '1': { coins: 1, rupees: 1 },
    '100': { coins: 100, rupees: 170 },
    '500': { coins: 500, rupees: 800 },
    '2000': { coins: 2000, rupees: 3000 },
    '5000': { coins: 5000, rupees: 7000 },
    '10000': { coins: 10000, rupees: 13000 },
};
function verifyRazorpayHmac(orderId, paymentId, signature, secret) {
    const expected = crypto_1.default.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    const bufExpected = Buffer.from(expected, 'utf8');
    const bufSupplied = Buffer.from(signature, 'utf8');
    if (bufExpected.length !== bufSupplied.length)
        return false;
    return crypto_1.default.timingSafeEqual(bufExpected, bufSupplied);
}
class WalletController {
    async createOrder(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId || !mongoose_1.default.Types.ObjectId.isValid(currentUserId)) {
                res.status(401).json({ error: 'లాగిన్ అవ్వండి (Authentication required)' });
                return;
            }
            if (!env_1.RAZORPAY_KEY_ID || !env_1.RAZORPAY_KEY_SECRET) {
                res.status(503).json({ error: 'Payment gateway is not configured on server' });
                return;
            }
            const { packageId, customCoins } = req.body || {};
            let resolvedPackageId = '';
            let coins = 0;
            let rupees = 0;
            if (customCoins !== undefined && customCoins !== null && customCoins !== '') {
                const parsedCustom = Number(customCoins);
                if (!Number.isInteger(parsedCustom) || parsedCustom <= 0 || parsedCustom > 100000) {
                    res.status(400).json({ error: 'సరైన నాణేల సంఖ్యను ఎంచుకోండి (Valid integer 1-100000 required)' });
                    return;
                }
                coins = parsedCustom;
                rupees = Math.max(1, Math.round(coins * 1.5));
                resolvedPackageId = `custom_${coins}`;
            }
            else {
                const pkgKey = String(packageId ?? '').trim();
                const pkg = PACKAGE_RATES[pkgKey];
                if (!pkg) {
                    res.status(400).json({ error: 'చెల్లని నాణేల ప్యాకేజీ (Invalid coin package selected)' });
                    return;
                }
                coins = pkg.coins;
                rupees = pkg.rupees;
                resolvedPackageId = pkgKey;
            }
            const amountPaise = rupees * 100;
            let realOrderId = '';
            const auth = Buffer.from(`${env_1.RAZORPAY_KEY_ID}:${env_1.RAZORPAY_KEY_SECRET}`).toString('base64');
            try {
                const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
                    method: 'POST',
                    headers: {
                        Authorization: `Basic ${auth}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        amount: amountPaise,
                        currency: 'INR',
                        receipt: `rcpt_${currentUserId.slice(-6)}_${Date.now()}`,
                        notes: {
                            userId: currentUserId,
                            coins,
                            rupees,
                        },
                    }),
                });
                const rzpData = await rzpResp.json();
                if (rzpResp.ok && rzpData?.id) {
                    realOrderId = String(rzpData.id);
                }
                else {
                    console.warn('[WalletController.createOrder] Razorpay API rejected order:', rzpData);
                }
            }
            catch (apiErr) {
                console.warn('[WalletController.createOrder] Razorpay API unreachable:', apiErr.message);
            }
            if (!realOrderId) {
                if (env_1.IS_PRODUCTION) {
                    res.status(502).json({ error: 'పేమెంట్ గేట్‌వే ఆర్డర్ సృష్టించలేకపోయాము (Unable to create Razorpay order)' });
                    return;
                }
                realOrderId = `order_dev_${Date.now()}_${crypto_1.default.randomBytes(4).toString('hex')}`;
            }
            await wallet_order_model_1.default.create({
                orderId: realOrderId,
                userId: new mongoose_1.default.Types.ObjectId(currentUserId),
                packageId: resolvedPackageId,
                coins,
                amountPaise,
                currency: 'INR',
                status: 'pending',
            });
            res.json({
                success: true,
                orderId: realOrderId,
                amount: amountPaise,
                currency: 'INR',
                coins,
                rupees,
                keyId: env_1.RAZORPAY_KEY_ID,
            });
        }
        catch (err) {
            res.status(500).json({ error: err.message || 'Failed to create wallet order' });
        }
    }
    async verifyPayment(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId || !mongoose_1.default.Types.ObjectId.isValid(currentUserId)) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            if (!env_1.RAZORPAY_KEY_SECRET) {
                res.status(503).json({ error: 'Payment gateway secret is not configured' });
                return;
            }
            const { orderId, paymentId, signature, razorpay_order_id, razorpay_payment_id, razorpay_signature, } = req.body || {};
            const finalOrderId = String(razorpay_order_id || orderId || '').trim();
            const finalPaymentId = String(razorpay_payment_id || paymentId || '').trim();
            const finalSignature = String(razorpay_signature || signature || '').trim();
            if (!finalOrderId || !finalPaymentId || !finalSignature) {
                res.status(400).json({ error: 'orderId, paymentId, and signature are required' });
                return;
            }
            if (req.checkoutOrderId && req.checkoutOrderId !== finalOrderId) {
                res.status(403).json({ error: 'Checkout token does not match orderId' });
                return;
            }
            if (!verifyRazorpayHmac(finalOrderId, finalPaymentId, finalSignature, env_1.RAZORPAY_KEY_SECRET)) {
                res.status(400).json({ error: 'చెల్లింపు సంతకం సరిపోలలేదు (Invalid payment signature)' });
                return;
            }
            const claimedOrder = await wallet_order_model_1.default.findOneAndUpdate({
                orderId: finalOrderId,
                userId: new mongoose_1.default.Types.ObjectId(currentUserId),
                status: 'pending',
            }, {
                $set: {
                    status: 'captured',
                    paymentId: finalPaymentId,
                    signatureVerified: true,
                    capturedAt: new Date(),
                },
            }, { new: true });
            if (!claimedOrder) {
                res.status(409).json({ error: 'ఆర్డర్ ఇప్పటికే ప్రాసెస్ చేయబడింది లేదా కనుగొనబడలేదు (Order already captured or invalid)' });
                return;
            }
            const coinsToCredit = claimedOrder.coins;
            const updatedUser = await user_model_1.default.findOneAndUpdate({ _id: currentUserId }, {
                $inc: { coins: coinsToCredit },
                $push: {
                    coinHistory: {
                        $each: [
                            {
                                type: 'credit',
                                action: 'deposit',
                                amount: coinsToCredit,
                                description: `Purchased ${coinsToCredit} coins`,
                                teluguDescription: `${coinsToCredit} నాణేలు కొనుగోలు చేసారు`,
                                orderId: finalOrderId,
                                paymentId: finalPaymentId,
                                createdAt: new Date(),
                            },
                        ],
                        $slice: -200,
                    },
                },
            }, { new: true });
            if (!updatedUser) {
                res.status(404).json({ error: 'User not found' });
                return;
            }
            socket_manager_1.socketManager.emitToUser(currentUserId, 'coins:updated', { coins: updatedUser.coins });
            res.json({ success: true, coins: updatedUser.coins, newBalance: updatedUser.coins });
        }
        catch (err) {
            if (err?.code === 11000) {
                res.status(409).json({ error: 'Duplicate payment detected (Payment already processed)' });
                return;
            }
            res.status(500).json({ error: err.message });
        }
    }
    async requestPayout(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId || !mongoose_1.default.Types.ObjectId.isValid(currentUserId)) {
                res.status(401).json({ error: 'Authentication required' });
                return;
            }
            const { amountCoins, upiId } = req.body || {};
            const coinsNum = Number(amountCoins);
            const cleanUpi = typeof upiId === 'string' ? upiId.trim() : '';
            if (!Number.isInteger(coinsNum) || coinsNum < 100 || coinsNum > 1_000_000 || !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(cleanUpi)) {
                res.status(400).json({ error: 'కనీసం 100 నాణేలు మరియు చెల్లుబాటు అయ్యే UPI ID అవసరం (Min 100 integer coins and valid UPI required)' });
                return;
            }
            const amountRupees = Math.round(coinsNum * 0.7); // payout rate
            const updatedUser = await user_model_1.default.findOneAndUpdate({ _id: currentUserId, coins: { $gte: coinsNum } }, {
                $inc: { coins: -coinsNum, coinsWithdrawn: coinsNum },
                $push: {
                    payoutRequests: {
                        $each: [
                            {
                                amountCoins: coinsNum,
                                amountRupees,
                                upiId: cleanUpi,
                                status: 'pending',
                                requestedAt: new Date(),
                            },
                        ],
                        $slice: -100,
                    },
                },
            }, { new: true });
            if (!updatedUser) {
                res.status(400).json({ error: 'నాణేల నిల్వ సరిపోదు (Insufficient balance)' });
                return;
            }
            res.json({ success: true, remainingCoins: updatedUser.coins, amountRupees });
        }
        catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
    /**
     * Secure Peer-to-Peer Coin Transfer
     * Features:
     * - Strict integer & bounds validation (1 to 50,000 coins)
     * - Atomic conditional balance deduction ({ coins: { $gte: amount } })
     * - Race-condition immunity & zero-negative balance guarantee
     * - Automatic rollback if recipient credit fails
     * - Full audit log in coinHistory for both sender and receiver
     * - Realtime WebSocket push notifications to both parties
     */
    async transferCoins(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId) {
                res.status(401).json({ error: 'లాగిన్ అవ్వండి (Authentication required)' });
                return;
            }
            const { recipientId, amount, note } = req.body;
            const cleanRecipientId = String(recipientId || '').trim();
            if (!cleanRecipientId) {
                res.status(400).json({ error: 'గ్రహీత ID తప్పనిసరి (Recipient identifier is required)' });
                return;
            }
            // Input validation: positive integer only
            const parsedAmount = Number(amount);
            if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
                res.status(400).json({
                    error: 'దయచేసి సరైన పూర్ణాంక నాణేల సంఖ్యను నమోదు చేయండి (Valid positive integer coins required)',
                });
                return;
            }
            if (parsedAmount > 50000) {
                res.status(400).json({
                    error: 'ఒక లావాదేవీకి గరిష్టంగా 50,000 నాణేలు మాత్రమే పంపగలరు (Max 50,000 coins per transfer)',
                });
                return;
            }
            // Find recipient user
            let recipient = null;
            if (mongoose_1.default.Types.ObjectId.isValid(cleanRecipientId)) {
                recipient = await user_model_1.default.findById(cleanRecipientId);
            }
            if (!recipient) {
                recipient = await user_model_1.default.findOne({
                    $or: [
                        { handle: cleanRecipientId.replace(/^@/, '') },
                        { mitraId: cleanRecipientId.replace(/^@/, '') },
                    ],
                });
            }
            if (!recipient) {
                res.status(404).json({ error: 'గ్రహీత ఖాతా కనుగొనబడలేదు (Recipient user not found)' });
                return;
            }
            // Prevent self-transfer
            const recipientOidStr = recipient._id.toString();
            const senderOidStr = String(currentUserId);
            if (recipientOidStr === senderOidStr) {
                res.status(400).json({
                    error: 'మీకు మీరే నాణేలు పంపుకోలేరు (Cannot transfer coins to yourself)',
                });
                return;
            }
            // Atomic conditional deduction from sender (prevents race condition & double spending)
            const senderTransaction = {
                type: 'debit',
                action: 'transfer_sent',
                amount: parsedAmount,
                recipientId: recipientOidStr,
                recipientName: recipient.name,
                recipientHandle: recipient.mitraId || recipient.handle || 'mitrudu',
                description: `Sent ${parsedAmount} coins to ${recipient.name}${note ? `: "${note}"` : ''}`,
                teluguDescription: `${recipient.teluguName || recipient.name} కి ${parsedAmount} నాణేలు పంపారు${note ? `: "${note}"` : ''}`,
                createdAt: new Date(),
            };
            const updatedSender = await user_model_1.default.findOneAndUpdate({ _id: currentUserId, coins: { $gte: parsedAmount } }, {
                $inc: { coins: -parsedAmount },
                $push: { coinHistory: { $each: [senderTransaction], $slice: -200 } },
            }, { new: true });
            if (!updatedSender) {
                res.status(400).json({
                    error: 'మీ ఖాతాలో తగినంత నాణేల నిల్వ లేదు (Insufficient coin balance in your account)',
                });
                return;
            }
            // Atomic credit to recipient
            const recipientTransaction = {
                type: 'credit',
                action: 'transfer_received',
                amount: parsedAmount,
                senderId: senderOidStr,
                senderName: updatedSender.name,
                senderHandle: updatedSender.mitraId || updatedSender.handle || 'mitrudu',
                description: `Received ${parsedAmount} coins from ${updatedSender.name}${note ? `: "${note}"` : ''}`,
                teluguDescription: `${updatedSender.teluguName || updatedSender.name} నుండి ${parsedAmount} నాణేలు అందాయి${note ? `: "${note}"` : ''}`,
                createdAt: new Date(),
            };
            let updatedRecipient;
            try {
                updatedRecipient = await user_model_1.default.findOneAndUpdate({ _id: recipient._id }, {
                    $inc: { coins: parsedAmount, earnedCoins: parsedAmount },
                    $push: { coinHistory: { $each: [recipientTransaction], $slice: -200 } },
                }, { new: true });
            }
            catch (creditErr) {
                // Rollback sender deduction on rare recipient failure
                await user_model_1.default.findOneAndUpdate({ _id: currentUserId }, {
                    $inc: { coins: parsedAmount },
                    $push: {
                        coinHistory: {
                            $each: [
                                {
                                    type: 'credit',
                                    action: 'transfer_rollback',
                                    amount: parsedAmount,
                                    description: `Rollback ${parsedAmount} coins due to transfer failure`,
                                    teluguDescription: `లావాదేవీ విఫలమైనందున ${parsedAmount} నాణేలు తిరిగి జమ చేయబడ్డాయి`,
                                    createdAt: new Date(),
                                },
                            ],
                            $slice: -200,
                        },
                    },
                });
                res.status(500).json({ error: 'లావాదేవీ విఫలమైంది, నాణేలు రీఫండ్ అయ్యాయి (Transfer failed, coins refunded)' });
                return;
            }
            // Realtime notification via WebSockets
            try {
                socket_manager_1.socketManager.emitToUser(senderOidStr, 'coins:updated', {
                    coins: updatedSender.coins,
                });
                socket_manager_1.socketManager.emitToUser(recipientOidStr, 'coins:updated', {
                    coins: updatedRecipient?.coins,
                });
                socket_manager_1.socketManager.emitToUser(recipientOidStr, 'coins:received', {
                    senderId: senderOidStr,
                    senderName: updatedSender.name,
                    senderAvatar: updatedSender.avatar,
                    amount: parsedAmount,
                    newBalance: updatedRecipient?.coins,
                    note,
                });
            }
            catch (wsErr) {
                console.warn('[Wallet] Non-fatal WS emit warning on transfer:', wsErr);
            }
            res.json({
                success: true,
                amount: parsedAmount,
                senderCoins: updatedSender.coins,
                recipient: {
                    id: recipientOidStr,
                    name: recipient.name,
                    teluguName: recipient.teluguName,
                    handle: recipient.mitraId || recipient.handle,
                    avatar: recipient.avatar,
                },
            });
        }
        catch (err) {
            console.error('[Wallet] transferCoins error:', err);
            res.status(500).json({ error: err.message || 'Coin transfer processing failed' });
        }
    }
    /**
     * Spend / Gift coins when sending an animated Telugu gift sticker
     */
    async sendGift(req, res) {
        try {
            const currentUserId = req.userId;
            if (!currentUserId) {
                res.status(401).json({ error: 'లాగిన్ అవ్వండి (Authentication required)' });
                return;
            }
            const GIFT_CATALOG_COSTS = {
                telugu_heart: { coins: 25, name: 'Telugu Premalu Heart', teluguName: 'తెలుగు ప్రేమ హృదయం' },
                subha_diya: { coins: 50, name: 'Subhakankshalu Diya', teluguName: 'శుభాకాంక్షల దివ్య దీపం' },
                kasula_peru: { coins: 100, name: 'Auspicious Gold Kasulu', teluguName: 'బంగారు కాసుల వర్షం' },
                irani_chai: { coins: 20, name: 'Hyderabad Irani Chai', teluguName: 'ఇరానీ చాయ్ & బిస్కెట్' },
                mallepula_dhanda: { coins: 35, name: 'Fresh Jasmine Garland', teluguName: 'మల్లెపూల మాల' },
                nemali_pincham: { coins: 40, name: 'Krishna Peacock Feather', teluguName: 'నెమలి పించం' },
                sankranti_kite: { coins: 30, name: 'Sankranti Festive Kite', teluguName: 'సంక్రాంతి గాలిపటం' },
                telugu_namaskaram: { coins: 15, name: 'Golden Namaskaram', teluguName: 'హృదయపూర్వక నమస్కారం' },
            };
            const { giftId, recipientId, groupId, costCoins, giftName } = req.body || {};
            const cleanGiftId = String(giftId || '').trim();
            const catalogEntry = GIFT_CATALOG_COSTS[cleanGiftId];
            const parsedCost = catalogEntry ? catalogEntry.coins : Math.floor(Number(costCoins));
            if (!Number.isInteger(parsedCost) || parsedCost <= 0 || parsedCost > 50000) {
                res.status(400).json({
                    error: 'సరైన కానుక నాణేల విలువ అవసరం (Valid gift coin cost is required)',
                });
                return;
            }
            const displayGiftName = catalogEntry?.name || String(giftName || 'Telugu Gift').trim() || 'Telugu Gift';
            const displayGiftTe = catalogEntry?.teluguName || displayGiftName;
            const cleanRecipientId = String(recipientId || '').trim();
            let recipient = null;
            if (cleanRecipientId && !groupId) {
                if (mongoose_1.default.Types.ObjectId.isValid(cleanRecipientId)) {
                    recipient = await user_model_1.default.findById(cleanRecipientId);
                }
                if (!recipient) {
                    recipient = await user_model_1.default.findOne({
                        $or: [
                            { handle: cleanRecipientId.replace(/^@/, '') },
                            { mitraId: cleanRecipientId.replace(/^@/, '') },
                        ],
                    });
                }
            }
            const senderOidStr = String(currentUserId);
            const recipientOidStr = recipient ? recipient._id.toString() : '';
            if (recipient && recipientOidStr === senderOidStr) {
                recipient = null;
            }
            const senderTransaction = {
                type: 'debit',
                action: recipient ? 'gift_sent' : 'gift_sent_group',
                amount: parsedCost,
                ...(recipient
                    ? {
                        recipientId: recipientOidStr,
                        recipientName: recipient.name,
                        recipientHandle: recipient.mitraId || recipient.handle || 'mitrudu',
                        description: `Sent gift "${displayGiftName}" (${parsedCost} coins) to ${recipient.name}`,
                        teluguDescription: `${recipient.teluguName || recipient.name} కి "${displayGiftTe}" కానుక పంపారు (${parsedCost} నాణేలు)`,
                    }
                    : {
                        description: `Shared gift "${displayGiftName}" (${parsedCost} coins) in group chat`,
                        teluguDescription: `గ్రూప్‌లో "${displayGiftTe}" కానుక పంపారు (${parsedCost} నాణేలు)`,
                    }),
                createdAt: new Date(),
            };
            const updatedSender = await user_model_1.default.findOneAndUpdate({ _id: currentUserId, coins: { $gte: parsedCost } }, {
                $inc: { coins: -parsedCost },
                $push: { coinHistory: { $each: [senderTransaction], $slice: -200 } },
            }, { new: true });
            if (!updatedSender) {
                const currentUserDoc = await user_model_1.default.findById(currentUserId).select('coins').lean();
                const availableCoins = Number(currentUserDoc?.coins) || 0;
                res.status(400).json({
                    error: `ఈ కానుక పంపడానికి ${parsedCost} నాణేలు అవసరం. మీ వద్ద ${availableCoins} నాణేలు ఉన్నాయి (Need ${parsedCost} coins, you have ${availableCoins}).`,
                    insufficientCoins: true,
                    requiredCoins: parsedCost,
                    currentCoins: availableCoins,
                });
                return;
            }
            let updatedRecipient = null;
            if (recipient) {
                try {
                    updatedRecipient = await user_model_1.default.findOneAndUpdate({ _id: recipient._id }, {
                        $inc: { coins: parsedCost, earnedCoins: parsedCost },
                        $push: {
                            coinHistory: {
                                $each: [
                                    {
                                        type: 'credit',
                                        action: 'gift_received',
                                        amount: parsedCost,
                                        senderId: senderOidStr,
                                        senderName: updatedSender.name,
                                        senderHandle: updatedSender.mitraId || updatedSender.handle || 'mitrudu',
                                        description: `Received "${displayGiftName}" gift (${parsedCost} coins) from ${updatedSender.name}`,
                                        teluguDescription: `${updatedSender.teluguName || updatedSender.name} నుండి "${displayGiftTe}" కానుక అందింది (${parsedCost} నాణేలు)`,
                                        createdAt: new Date(),
                                    },
                                ],
                                $slice: -200,
                            },
                        },
                    }, { new: true });
                }
                catch (creditErr) {
                    await user_model_1.default.findOneAndUpdate({ _id: currentUserId }, {
                        $inc: { coins: parsedCost },
                        $push: {
                            coinHistory: {
                                $each: [
                                    {
                                        type: 'credit',
                                        action: 'gift_rollback',
                                        amount: parsedCost,
                                        description: `Refunded ${parsedCost} coins after gift failure`,
                                        teluguDescription: `కానుక పంపడంలో లోపం వల్ల ${parsedCost} నాణేలు వాపసు చేయబడ్డాయి`,
                                        createdAt: new Date(),
                                    },
                                ],
                                $slice: -200,
                            },
                        },
                    });
                    res.status(500).json({ error: 'Failed to credit recipient for gift, coins refunded' });
                    return;
                }
            }
            try {
                socket_manager_1.socketManager.emitToUser(senderOidStr, 'coins:updated', { coins: updatedSender.coins });
                if (recipient && updatedRecipient) {
                    socket_manager_1.socketManager.emitToUser(recipientOidStr, 'coins:updated', { coins: updatedRecipient.coins });
                    socket_manager_1.socketManager.emitToUser(recipientOidStr, 'coins:received', {
                        senderId: senderOidStr,
                        senderName: updatedSender.name,
                        senderAvatar: updatedSender.avatar,
                        amount: parsedCost,
                        newBalance: updatedRecipient.coins,
                        note: displayGiftName,
                    });
                }
            }
            catch (wsErr) {
                console.warn('[Wallet] Non-fatal WS emit warning on sendGift:', wsErr);
            }
            res.json({
                success: true,
                giftId: cleanGiftId || undefined,
                costCoins: parsedCost,
                senderCoins: updatedSender.coins,
                recipientCoins: updatedRecipient?.coins,
            });
        }
        catch (err) {
            console.error('[Wallet] sendGift error:', err);
            res.status(500).json({ error: err.message || 'Gift coin processing failed' });
        }
    }
}
exports.WalletController = WalletController;
exports.walletController = new WalletController();
exports.default = exports.walletController;
