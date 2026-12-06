const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/feira_test";
process.env.JWT_SECRET = "test-jwt-secret-with-at-least-32-characters";
process.env.TOTP_ENCRYPTION_KEY = "test-totp-key-with-at-least-32-characters";
process.env.NODE_ENV = "production";
process.env.EMAIL_MODE = "console";
delete process.env.RESEND_API_KEY;
delete process.env.EMAIL_FROM;

const { app } = require("../src/server");
const { pool } = require("../src/db");

test("registration rejects missing production email delivery before database access", async t => {
    const server = app.listen(0);
    await once(server, "listening");
    t.after(async () => {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
        await pool.end();
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const validRegistration = {
        name: "Conta teste",
        email: "account@example.test",
        password: "Test-password-123"
    };
    const unavailable = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validRegistration)
    });
    assert.equal(unavailable.status, 503);
    assert.match((await unavailable.json()).error, /email nao configurado/i);

    const invalid = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...validRegistration, email: "invalid" })
    });
    assert.equal(invalid.status, 400);
});
