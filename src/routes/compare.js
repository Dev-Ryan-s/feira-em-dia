const express = require("express");
const { pool } = require("../db");
const { authenticate } = require("../auth");
const { compareItems } = require("../compare-utils");

const router = express.Router();
router.use(authenticate);

function fairTotal(items) {
    return items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0);
}

router.get("/:older/:newer", async (req, res, next) => {
    const olderId = Number(req.params.older);
    const newerId = Number(req.params.newer);
    if (!Number.isSafeInteger(olderId) || olderId < 1 ||
        !Number.isSafeInteger(newerId) || newerId < 1 || olderId === newerId) {
        return res.status(400).json({ error: "Selecione duas feiras diferentes." });
    }

    try {
        const fairsResult = await pool.query(
            "SELECT id, name, budget, created_at FROM fairs WHERE user_id = $1 AND id = ANY($2::bigint[])",
            [req.user.id, [olderId, newerId]]
        );
        const fairsById = new Map(fairsResult.rows.map(fair => [String(fair.id), fair]));
        const older = fairsById.get(String(olderId));
        const newer = fairsById.get(String(newerId));
        if (!older || !newer) {
            return res.status(404).json({ error: "Uma ou ambas as feiras nao foram encontradas." });
        }

        const itemsResult = await pool.query(
            `SELECT i.id, i.fair_id, i.name, i.name_key, i.category, i.quantity, i.unit, i.unit_price
             FROM fair_items i JOIN fairs f ON f.id = i.fair_id
             WHERE f.user_id = $1 AND i.fair_id = ANY($2::bigint[])
             ORDER BY i.id`,
            [req.user.id, [olderId, newerId]]
        );
        const olderItems = itemsResult.rows.filter(item => String(item.fair_id) === String(olderId));
        const newerItems = itemsResult.rows.filter(item => String(item.fair_id) === String(newerId));

        const products = compareItems(olderItems, newerItems);

        const previousTotal = fairTotal(olderItems);
        const currentTotal = fairTotal(newerItems);
        const totalDifference = currentTotal - previousTotal;
        return res.json({
            older: { id: older.id, name: older.name, createdAt: older.created_at, total: previousTotal },
            newer: { id: newer.id, name: newer.name, createdAt: newer.created_at, total: currentTotal },
            totalDifference,
            totalPercentageChange: previousTotal !== 0 ? totalDifference / previousTotal * 100 : null,
            products
        });
    } catch (error) {
        return next(error);
    }
});

module.exports = router;
