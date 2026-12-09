const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
    shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' }, // Optional: link to a specific order
    amount: { type: Number, required: true },
    method: { type: String, enum: ['cash', 'bank_transfer', 'pos'], default: 'bank_transfer' },
    reference: { type: String }, // e.g., Bank transaction ref or receipt number
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // Admin who recorded it
    note: { type: String },
}, { timestamps: true });

module.exports = mongoose.model('Payment', paymentSchema);