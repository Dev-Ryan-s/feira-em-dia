const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET precisa conter pelo menos 32 caracteres.");
}
if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL nao configurada. Defina-a no arquivo .env.");
}
if (!process.env.TOTP_ENCRYPTION_KEY || process.env.TOTP_ENCRYPTION_KEY.length < 32) {
    throw new Error("TOTP_ENCRYPTION_KEY precisa conter pelo menos 32 caracteres.");
}

const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const { pool, initializeDatabase } = require("./db");
const authRoutes = require("./routes/auth");
const fairRoutes = require("./routes/fairs");
const compareRoutes = require("./routes/compare");
const categoryRoutes = require("./routes/categories");

const app = express();
app.set("trust proxy", 1);
const port = Number(process.env.PORT) || 3000;
const publicDirectory = path.resolve(__dirname, "..", "public");
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 1000 : 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Muitas tentativas. Tente novamente mais tarde." }
});

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "256kb" }));
app.use(cookieParser());
app.use((req, res, next) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (!origin) return next();
    const host = `${req.protocol}://${req.get("host")}`;
    if (origin === host) return next();
    return res.status(403).json({ error: "Requisicao invalida." });
});
app.use((req, res, next) => {
    if (["POST", "PUT", "PATCH"].includes(req.method) &&
        (!req.body || typeof req.body !== "object" || Array.isArray(req.body))) {
        return res.status(400).json({ error: "Envie um objeto JSON valido." });
    }
    return next();
});

app.get("/api/health", async (req, res, next) => {
    try {
        await pool.query("SELECT 1");
        return res.json({ status: "ok", database: "connected" });
    } catch (error) {
        return next(error);
    }
});
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/confirm-email", authLimiter);
app.use("/api/auth/resend-confirmation", authLimiter);
app.use("/api/auth/2fa/verify", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/reset-password", authLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/fairs", fairRoutes);
app.use("/api/compare", compareRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api", (req, res) => res.status(404).json({ error: "Rota da API nao encontrada." }));
app.use(express.static(publicDirectory));
app.get("*", (req, res, next) => {
    if (!req.accepts("html")) return next();
    return res.sendFile(path.join(publicDirectory, "index.html"), error => {
        if (error) next(error);
    });
});
app.use((error, req, res, next) => {
    console.error(error);
    if (res.headersSent) return next(error);
    const status = Number.isInteger(error.status) ? error.status : 500;
    const message = status >= 500 ? "Erro interno do servidor." : error.message;
    return res.status(status).json({ error: message });
});

async function start() {
    await initializeDatabase();
    const server = app.listen(port, () => {
        console.log(`Feira em Dia disponivel em http://localhost:${port}`);
    });
    let closing = false;
    const shutdown = () => {
        if (closing) return;
        closing = true;
        server.close(async () => {
            await pool.end();
            process.exit(0);
        });
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return server;
}

if (require.main === module) {
    start().catch(error => {
        console.error("Nao foi possivel iniciar o servidor:", error);
        process.exitCode = 1;
    });
}

module.exports = { app, start };
