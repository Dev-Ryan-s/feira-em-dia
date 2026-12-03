const express = require("express");
const { pool } = require("../db");
const { authenticate } = require("../auth");

const router = express.Router();
router.use(authenticate);

function normalizeName(name) {
    return name.normalize("NFKC").trim().toLocaleLowerCase("pt-BR");
}

router.get("/", async (req, res, next) => {
    try {
        const result = await pool.query(
            "SELECT id, name FROM categories WHERE user_id = $1 ORDER BY name",
            [req.user.id]
        );
        return res.json({ categories: result.rows });
    } catch (error) {
        return next(error);
    }
});

router.post("/", async (req, res, next) => {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 80) {
        return res.status(400).json({ error: "Informe uma categoria com ate 80 caracteres." });
    }

    try {
        const result = await pool.query(
            "INSERT INTO categories (user_id, name, name_key) VALUES ($1, $2, $3) RETURNING id, name",
            [req.user.id, name, normalizeName(name)]
        );
        return res.status(201).json({ category: result.rows[0] });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({ error: "Esta categoria ja existe." });
        }
        return next(error);
    }
});

router.delete("/:id", async (req, res, next) => {
    const categoryId = Number(req.params.id);
    if (!Number.isSafeInteger(categoryId) || categoryId < 1) {
        return res.status(400).json({ error: "Identificador de categoria invalido." });
    }

    try {
        const result = await pool.query(
            "DELETE FROM categories WHERE id = $1 AND user_id = $2 RETURNING id",
            [categoryId, req.user.id]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: "Categoria nao encontrada." });
        }
        return res.status(204).end();
    } catch (error) {
        return next(error);
    }
});

module.exports = router;
