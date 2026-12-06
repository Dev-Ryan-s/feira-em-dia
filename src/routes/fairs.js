const express = require("express");
const { pool } = require("../db");
const { authenticate } = require("../auth");
const { normalizeText } = require("../compare-utils");

const router = express.Router();
router.use(authenticate);

function validAmount(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateFair(body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) {
        return "O nome da feira e obrigatorio (ate 120 caracteres).";
    }
    if (!validAmount(body.budget)) {
        return "O orcamento deve ser um numero maior ou igual a zero.";
    }
    if (body.clientId !== undefined &&
        (typeof body.clientId !== "string" ||
         !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.clientId))) {
        return "O identificador local da feira e invalido.";
    }
    if (!Array.isArray(body.items) || body.items.length > 500) {
        return "A lista deve conter no maximo 500 produtos.";
    }

    for (const [index, item] of body.items.entries()) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            return `O produto ${index + 1} e invalido.`;
        }
        if (typeof item.name !== "string" || !item.name.trim() || item.name.trim().length > 120) {
            return `Informe um nome valido para o produto ${index + 1}.`;
        }
        if (typeof item.category !== "string" || !item.category.trim() || item.category.trim().length > 80) {
            return `Informe uma categoria valida para o produto ${index + 1}.`;
        }
        if (!validAmount(item.quantity)) {
            return `A quantidade do produto ${index + 1} e invalida.`;
        }
        if (typeof item.unit !== "string" || !item.unit.trim() || item.unit.trim().length > 24) {
            return `Informe uma unidade valida para o produto ${index + 1}.`;
        }
        if (!validAmount(item.unitPrice)) {
            return `O preco unitario do produto ${index + 1} e invalido.`;
        }
        if (typeof item.purchased !== "boolean") {
            return `O estado de compra do produto ${index + 1} e invalido.`;
        }
    }
    return null;
}

function mapItem(item) {
    return {
        id: item.id,
        name: item.name,
        category: item.category,
        quantity: Number(item.quantity),
        unit: item.unit,
        unitPrice: Number(item.unit_price),
        totalPrice: Number(item.quantity) * Number(item.unit_price),
        purchased: item.purchased
    };
}

function mapFair(fair, items) {
    const mappedItems = items.map(mapItem);
    return {
        id: fair.id,
        name: fair.name,
        budget: Number(fair.budget),
        createdAt: fair.created_at,
        total: mappedItems.reduce((sum, item) => sum + item.totalPrice, 0),
        purchasedTotal: mappedItems
            .filter(item => item.purchased)
            .reduce((sum, item) => sum + item.totalPrice, 0),
        items: mappedItems
    };
}

router.get("/", async (req, res, next) => {
    try {
        const result = await pool.query(
            `SELECT f.id, f.name, f.budget, f.created_at,
                    COALESCE(SUM(i.quantity * i.unit_price), 0) AS total,
                    COALESCE(SUM(i.quantity * i.unit_price) FILTER (WHERE i.purchased), 0) AS purchased_total,
                    COUNT(i.id)::int AS product_count,
                    COUNT(i.id) FILTER (WHERE i.purchased)::int AS purchased_count
             FROM fairs f
             LEFT JOIN fair_items i ON i.fair_id = f.id
             WHERE f.user_id = $1
             GROUP BY f.id
             ORDER BY f.created_at DESC, f.id DESC`,
            [req.user.id]
        );
        return res.json({
            fairs: result.rows.map(fair => ({
                id: fair.id,
                name: fair.name,
                budget: Number(fair.budget),
                createdAt: fair.created_at,
                total: Number(fair.total),
                purchasedTotal: Number(fair.purchased_total),
                productCount: fair.product_count,
                purchasedCount: fair.purchased_count
            }))
        });
    } catch (error) {
        return next(error);
    }
});

router.post("/", async (req, res, next) => {
    const validationError = validateFair(req.body);
    if (validationError) return res.status(400).json({ error: validationError });

    let client;
    let created = true;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const insertedFair = await client.query(
            `INSERT INTO fairs (user_id, client_id, name, budget)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, client_id) WHERE client_id IS NOT NULL DO NOTHING
             RETURNING id, name, budget, created_at`,
            [req.user.id, req.body.clientId || null, req.body.name.trim(), req.body.budget]
        );
        let fair = insertedFair.rows[0];
        if (!fair) {
            created = false;
            const existing = await client.query(
                `SELECT id, name, budget, created_at
                 FROM fairs WHERE user_id=$1 AND client_id=$2 FOR UPDATE`,
                [req.user.id, req.body.clientId]
            );
            fair = existing.rows[0];
            if (!fair) throw new Error("Feira sincronizada nao encontrada.");
        }

        if (created) {
            for (const item of req.body.items) {
                const name = item.name.trim().replace(/\s+/g, " ");
                await client.query(
                    `INSERT INTO fair_items
                        (fair_id, name, name_key, category, quantity, unit, unit_price, purchased)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                    [
                        fair.id,
                        name,
                        normalizeText(name),
                        item.category.trim(),
                        item.quantity,
                        item.unit.trim(),
                        item.unitPrice,
                        item.purchased
                    ]
                );
            }
        }

        await client.query("COMMIT");
        const items = await pool.query(
            "SELECT id, name, category, quantity, unit, unit_price, purchased FROM fair_items WHERE fair_id = $1 ORDER BY id",
            [fair.id]
        );
        return res.status(created ? 201 : 200).json({ fair: mapFair(fair, items.rows) });
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        return next(error);
    } finally {
        if (client) client.release();
    }
});

router.get("/:id", async (req, res, next) => {
    const fairId = Number(req.params.id);
    if (!Number.isSafeInteger(fairId) || fairId < 1) {
        return res.status(400).json({ error: "Identificador de feira invalido." });
    }

    try {
        const result = await pool.query(
            "SELECT id, user_id, name, budget, created_at FROM fairs WHERE id = $1 AND user_id = $2",
            [fairId, req.user.id]
        );
        const fair = result.rows[0];
        if (!fair) return res.status(404).json({ error: "Feira nao encontrada." });

        const items = await pool.query(
            "SELECT id, name, category, quantity, unit, unit_price, purchased FROM fair_items WHERE fair_id = $1 ORDER BY id",
            [fair.id]
        );
        return res.json({ fair: mapFair(fair, items.rows) });
    } catch (error) {
        return next(error);
    }
});

router.delete("/:id", async (req, res, next) => {
    const fairId = Number(req.params.id);
    if (!Number.isSafeInteger(fairId) || fairId < 1) {
        return res.status(400).json({ error: "Identificador de feira invalido." });
    }

    try {
        const result = await pool.query(
            "DELETE FROM fairs WHERE id = $1 AND user_id = $2 RETURNING id",
            [fairId, req.user.id]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: "Feira nao encontrada." });
        }
        return res.status(204).end();
    } catch (error) {
        return next(error);
    }
});

module.exports = router;
