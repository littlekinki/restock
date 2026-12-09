const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Payment = require('../models/Payment');
const Shop = require('../models/Shop');
const Order = require('../models/Order');

// 1. Admin records a manual payment
router.post('/shops/:id/payments', auth, async (req, res) => {
    try {
        const { amount, method, reference, note } = req.body;
        const shopId = req.params.id;

        const shop = await Shop.findById(shopId);
        if (!shop) return res.status(404).json({ success: false, error: 'Shop not found' });

        // Create the payment record
        const payment = new Payment({
            shopId,
            amount: Number(amount),
            method,
            reference,
            note,
            recordedBy: req.user.id
        });
        await payment.save();

        // Reduce the shop's outstanding balance
        shop.totalOutstanding = Math.max(0, (shop.totalOutstanding || 0) - Number(amount));
        await shop.save();

        // Optional: If you want to mark specific orders as paid, you can do that here.

        res.json({ success: true, payment, newBalance: shop.totalOutstanding });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// 2. Shop views their payment history
router.get('/shops/:id/payments', auth, async (req, res) => {
    try {
        const shopId = req.params.id;
        
        // Security check: Shop owners can only view their own payments
        if (req.user.role === 'shop' && req.user.id !== shopId) {
            return res.status(403).json({ success: false, error: 'Unauthorized' });
        }

        const payments = await Payment.find({ shopId }).sort({ createdAt: -1 });
        const shop = await Shop.findById(shopId);

        res.json({ 
            success: true, 
            payments, 
            totalOutstanding: shop.totalOutstanding || 0 
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});
module.exports = router;