const express = require('express');
const router = express.Router();
const Fuse = require('fuse.js');
const Distributor = require('../models/Distributor');

// GET /api/search?q=coco+pos
router.get('/', async (req, res) => {
    try {
        const query = req.query.q || '';
        if (!query.trim()) {
            return res.json({ success: true, products: [] });
        }

        // 1. Get all active distributors
        const distributors = await Distributor.find({ isActive: true }).lean();

        // 2. Flatten all products into one big list
        let allProducts = [];
        distributors.forEach(dist => {
            if (dist.products && dist.products.length > 0) {
                dist.products.forEach(prod => {
                    allProducts.push({
                        ...prod,
                        distributorId: dist._id,
                        distributorName: dist.businessName,
                        deliveryFee: dist.deliveryFee,
                        minOrder: dist.minOrder
                    });
                });
            }
        });

        const fuse = new Fuse(allProducts, {
          keys: ['name', 'brand', 'category'],
          threshold: 0.35,         
          distance: 100,
          minMatchCharLength: 2,
          includeScore: true,       
        });

        const result = fuse.search(query);

        
        const matchedProducts = result
          .filter(r => r.score !== undefined && r.score <= 0.4)
          .map(r => r.item);

        res.json({ success: true, products: matchedProducts });
    } catch (error) {
        console.error('Search error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;