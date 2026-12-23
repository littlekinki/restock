const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const adminOnly = require('../middleware/adminOnly');
const Order = require('../models/Order');
const Distributor = require('../models/Distributor');
const Shop = require('../models/Shop');

// ============================================================
// GET /api/admin/earnings
// Returns overall platform cash flow + per-order breakdown
// ============================================================
router.get('/earnings', auth, adminOnly, async (req, res) => {
  try {
    const { range = 'all' } = req.query;

    // Date filter
    let dateFilter = {};
    const now = new Date();
    if (range === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      dateFilter = { createdAt: { $gte: start } };
    } else if (range === 'week') {
      const start = new Date(now);
      start.setDate(start.getDate() - 7);
      dateFilter = { createdAt: { $gte: start } };
    } else if (range === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      dateFilter = { createdAt: { $gte: start } };
    }

    const orders = await Order.find(dateFilter)
      .populate('shopId', 'businessName phone')
      .populate('distributorId', 'businessName phone')
      .sort({ createdAt: -1 });

    // ============================================================
    // Aggregates
    // ============================================================
    let totalOrders = orders.length;

    // Outgoing = what you've paid distributors (recorded manually)
    let totalPaidToDistributors = 0;
    let unpaidToDistributors = 0;

    // Incoming = what shops owe/paid you
    let totalIncomingDelivered = 0;
    let pendingIncoming = 0;

    // Counters
    let deliveredCount = 0;
    let pendingCount = 0;
    let confirmedCount = 0;
    let inTransitCount = 0;

    orders.forEach(o => {
      if (o.status === 'delivered') {
        deliveredCount++;
        totalIncomingDelivered += o.total || 0;
      } else if (o.status === 'pending') {
        pendingCount++;
        pendingIncoming += o.total || 0;
      } else if (o.status === 'confirmed') {
        confirmedCount++;
        pendingIncoming += o.total || 0;
      } else if (o.status === 'picked_up' || o.status === 'out_for_delivery') {
        inTransitCount++;
        pendingIncoming += o.total || 0;
      }

      // Outgoing tracking
      if (o.paidToDistributorAt) {
        totalPaidToDistributors += o.paidToDistributorAmount || 0;
      } else if (o.status !== 'cancelled') {
        // Not yet paid — you still owe this to the distributor
        unpaidToDistributors += o.total || 0;
      }
    });

    const netPosition = totalIncomingDelivered - totalPaidToDistributors;

    // ============================================================
    // Per-order breakdown (latest 100)
    // ============================================================
    const breakdown = orders.slice(0, 100).map(o => ({
      _id: o._id,
      orderId: `#${o._id.toString().slice(-6).toUpperCase()}`,
      status: o.status,
      createdAt: o.createdAt,
      shopName: o.shopId?.businessName || 'Unknown',
      distributorName: o.distributorId?.businessName || 'Unknown',
      total: o.total || 0,
      deliveryFee: o.deliveryFee || 0,
      paidToDistributor: !!o.paidToDistributorAt,
      paidAt: o.paidToDistributorAt,
      paidAmount: o.paidToDistributorAmount || 0,
    }));

    res.json({
      success: true,
      range,
      summary: {
        totalOrders,
        deliveredCount,
        pendingCount,
        confirmedCount,
        inTransitCount,
        totalIncomingDelivered,
        pendingIncoming,
        totalPaidToDistributors,
        unpaidToDistributors,
        netPosition,
      },
      breakdown,
    });
  } catch (error) {
    console.error('Admin earnings error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET DISTRIBUTOR'S PRODUCTS - GET /api/admin/distributors/:id/products
// ============================================================
router.get('/distributors/:id/products', auth, adminOnly, async (req, res) => {
  try {
    const distributor = await Distributor.findById(req.params.id);
    if (!distributor) {
      return res.status(404).json({ success: false, error: 'Distributor not found' });
    }

    res.json({
      success: true,
      distributorName: distributor.businessName,
      products: distributor.products || [],
    });
  } catch (error) {
    console.error('Admin get distributor products error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// ADD PRODUCT TO DISTRIBUTOR 
// ============================================================
router.post('/distributors/:id/products', auth, adminOnly, async (req, res) => {
  try {
    const { name, brand, category, price, unit, size, stock } = req.body;

    if (!name || price === undefined || stock === undefined) {
      return res.status(400).json({
        success: false,
        error: 'Name, price, and stock are required',
      });
    }

    const distributor = await Distributor.findById(req.params.id);
    if (!distributor) {
      return res.status(404).json({ success: false, error: 'Distributor not found' });
    }

    const newProduct = {
      name: String(name).trim(),
      brand: brand || '',
      category: category || 'Other',
      price: Number(price) || 0,
      unit: unit || 'carton',
      size: size || '',
      stock: Number(stock) || 0,
      image: req.body.image || null,
    };

    distributor.products = distributor.products || [];
    distributor.products.push(newProduct);
    await distributor.save();

    console.log(`✅ Admin added product "${newProduct.name}" to ${distributor.businessName}`);

    res.json({
      success: true,
      products: distributor.products,
      message: 'Product added',
    });
  } catch (error) {
    console.error('Admin add product error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// UPDATE PRODUCT - PUT /api/admin/distributors/:id/products/:index
// ============================================================
router.put('/distributors/:id/products/:index', auth, adminOnly, async (req, res) => {
  try {
    const index = parseInt(req.params.index);
    const { name, brand, category, price, unit, size, stock } = req.body;

    const distributor = await Distributor.findById(req.params.id);
    if (!distributor) {
      return res.status(404).json({ success: false, error: 'Distributor not found' });
    }

    if (!distributor.products || !distributor.products[index]) {
      return res.status(404).json({ success: false, error: 'Product index not found' });
    }

    distributor.products[index] = {
      name: String(name || distributor.products[index].name).trim(),
      brand: brand !== undefined ? brand : (distributor.products[index].brand || ''),
      category: category || distributor.products[index].category,
      price: Number(price !== undefined ? price : distributor.products[index].price),
      unit: unit || distributor.products[index].unit,
      size: size !== undefined ? size : distributor.products[index].size,
      stock: Number(stock !== undefined ? stock : distributor.products[index].stock),
      image: req.body.image !== undefined ? req.body.image : distributor.products[index].image,
    };

    await distributor.save();
    console.log(`✅ Admin updated product #${index} for ${distributor.businessName}`);

    res.json({
      success: true,
      products: distributor.products,
      message: 'Product updated',
    });
  } catch (error) {
    console.error('Admin update product error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE PRODUCT - DELETE /api/admin/distributors/:id/products/:index
// ============================================================
router.delete('/distributors/:id/products/:index', auth, adminOnly, async (req, res) => {
  try {
    const index = parseInt(req.params.index);

    const distributor = await Distributor.findById(req.params.id);
    if (!distributor) {
      return res.status(404).json({ success: false, error: 'Distributor not found' });
    }

    if (!distributor.products || !distributor.products[index]) {
      return res.status(404).json({ success: false, error: 'Product index not found' });
    }

    const removed = distributor.products.splice(index, 1)[0];
    await distributor.save();

    console.log(`✅ Admin deleted product "${removed.name}" from ${distributor.businessName}`);

    res.json({
      success: true,
      products: distributor.products,
      message: 'Product deleted',
    });
  } catch (error) {
    console.error('Admin delete product error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// FIX LOCATION FOR SHOP OR DISTRIBUTOR
// PATCH /api/admin/fix-location/:role/:id
// ============================================================
router.patch('/fix-location/:role/:id', auth, adminOnly, async (req, res) => {
    try {
        const { role, id } = req.params;
        let user;

        if (role === 'shop') {
            user = await Shop.findById(id);
        } else if (role === 'distributor') {
            user = await Distributor.findById(id);
        } else {
            return res.status(400).json({ success: false, error: 'Invalid role' });
        }

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        const { street, city, state } = user.address || {};

        if (!street && !city) {
            return res.status(400).json({ success: false, error: 'No address on file to geocode' });
        }

        const { geocodeAddress } = require('../services/geocodeService');
        const geo = await geocodeAddress(street, city, state);

        if (!geo.success) {
            return res.status(400).json({ success: false, error: 'Could not find coordinates for this address' });
        }

        user.address.lat = geo.lat;
        user.address.lng = geo.lng;
        await user.save();

        console.log(`✅ Fixed location for ${role} ${user.businessName || user.fullName}: ${geo.lat}, ${geo.lng}`);

        res.json({
            success: true,
            lat: geo.lat,
            lng: geo.lng,
            message: 'Location updated'
        });
    } catch (error) {
        console.error('Fix location error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// MARK DISTRIBUTOR AS PAID
// ============================================================
router.put('/distributors/:id/pay', auth, async (req, res) => {
    try {
        const distributorId = req.params.id;
        
        // Find all delivered orders for this distributor that haven't been paid yet
        const unpaidOrders = await Order.find({
            distributorId: distributorId,
            status: 'delivered',
            paidToDistributorAt: null
        });

        if (unpaidOrders.length === 0) {
            return res.json({ success: true, message: 'No unpaid orders found' });
        }

        const now = new Date();
        let totalPaid = 0;

        // Mark each as paid
        for (const order of unpaidOrders) {
            order.paidToDistributorAt = now;
            order.paidToDistributorAmount = order.total || 0;
            totalPaid += order.total || 0;
            await order.save();
        }

        res.json({ 
            success: true, 
            message: `Paid ₦${totalPaid.toLocaleString()} for ${unpaidOrders.length} orders`,
            totalPaid 
        });
    } catch (error) {
        console.error('Mark paid error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;