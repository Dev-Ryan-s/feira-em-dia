const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL nao configurada. Defina-a no arquivo .env.");
}

let useSsl = process.env.NODE_ENV === "production";
try {
    const databaseHost = new URL(process.env.DATABASE_URL).hostname;
    useSsl = useSsl || databaseHost.endsWith(".neon.tech");
} catch {
    throw new Error("DATABASE_URL invalida.");
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: useSsl ? { rejectUnauthorized: true } : undefined,
    max: 10,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000
});

pool.on("error", error => {
    console.error("Erro inesperado em uma conexao PostgreSQL ociosa:", error);
});

async function initializeDatabase() {
    const schema = fs.readFileSync(
        path.resolve(__dirname, "..", "database", "schema.sql"),
        "utf8"
    );
    await pool.query(schema);
}

module.exports = { pool, initializeDatabase };
