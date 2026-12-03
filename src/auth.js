const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const { pool } = require("./db");

const COOKIE_NAME = "feira_session";
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

async function authenticate(req, res, next) {
    const authorization = req.get("authorization") || "";
    const bearerToken = authorization.startsWith("Bearer ")
        ? authorization.slice(7).trim()
        : "";
    const token = bearerToken || req.cookies[COOKIE_NAME];

    if (!token) {
        return res.status(401).json({ error: "Entre na sua conta para continuar." });
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        const userId = Number(payload.sub);
        if (!Number.isSafeInteger(userId) || userId < 1) {
            return res.status(401).json({ error: "Sessao invalida. Entre novamente." });
        }
        if (!payload.sid) return res.status(401).json({ error: "Sessao invalida. Entre novamente." });
        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
        const session = await pool.query(
            `SELECT s.id, s.user_id, s.revoked_at, s.expires_at
             FROM auth_sessions s WHERE s.token_hash = $1`,
            [tokenHash]
        );
        const active = session.rows[0];
        if (!active || Number(active.user_id) !== userId ||
            active.revoked_at || new Date(active.expires_at).getTime() <= Date.now()) {
            clearSessionCookie(res);
            return res.status(401).json({ error: "Sessao expirada. Entre novamente." });
        }
        await pool.query(
            "UPDATE auth_sessions SET last_seen_at = NOW() WHERE id = $1",
            [active.id]
        );
        req.user = { id: userId };
        return next();
    } catch (error) {
        if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
            return res.status(401).json({ error: "Sessao expirada. Entre novamente." });
        }
        return next(error);
    }
}

async function setSessionCookie(res, userId, req) {
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + COOKIE_MAX_AGE);
    const token = jwt.sign({ sid: sessionId }, process.env.JWT_SECRET, {
        subject: String(userId),
        expiresIn: "7d",
        jwtid: sessionId
    });
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    await pool.query(
        `INSERT INTO auth_sessions
         (id, user_id, token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
            sessionId,
            userId,
            tokenHash,
            req?.get?.("user-agent")?.slice(0, 500) || null,
            req?.ip?.slice(0, 100) || null,
            expiresAt
        ]
    );
    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: COOKIE_MAX_AGE
    });
}

function clearSessionCookie(res) {
    res.clearCookie(COOKIE_NAME, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/"
    });
}

module.exports = { authenticate, setSessionCookie, clearSessionCookie };
