require("dotenv").config();

process.env.EMAIL_MODE = "console";
process.env.NODE_ENV = "test";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const configured = Boolean(
    process.env.DATABASE_URL &&
    process.env.JWT_SECRET &&
    process.env.JWT_SECRET.length >= 32
);

test("API de feira, autenticacao, historico e isolamento entre contas", {
    skip: !configured && "Configure DATABASE_URL e JWT_SECRET para executar os testes de integracao."
}, async t => {
    const { app } = require("../src/server");
    const { pool, initializeDatabase } = require("../src/db");
    await initializeDatabase();

    const server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const userIds = [];

    async function request(path, { cookie = "", ...options } = {}) {
        const headers = { ...options.headers };
        if (cookie) headers.cookie = cookie;
        if (options.body) headers["content-type"] = "application/json";
        const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
        const body = response.status === 204 ? null : await response.json();
        return {
            response,
            body,
            cookie: response.headers.get("set-cookie")?.split(";")[0] || cookie
        };
    }

    async function register(label) {
        const suffix = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const email = `test-${Date.now()}-${suffix}@example.test`;
        const result = await request("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({ name: label, email, password: "Test-password-123" })
        });
        assert.equal(result.response.status, 201);
        const account = await pool.query("SELECT id FROM users WHERE email=$1", [email]);
        const userId = account.rows[0].id;
        userIds.push(userId);
        await pool.query("UPDATE users SET email_confirmed_at=NOW() WHERE id=$1", [userId]);
        const login = await request("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password: "Test-password-123" })
        });
        assert.equal(login.response.status, 200, JSON.stringify(login.body));
        return { cookie: login.cookie, email };
    }

    t.after(async () => {
        if (userIds.length) {
            await pool.query("DELETE FROM users WHERE id = ANY($1::bigint[])", [userIds]);
        }
        await new Promise(resolve => server.close(resolve));
        await pool.end();
    });

    const unauthorized = await request("/api/fairs");
    assert.equal(unauthorized.response.status, 401);

    const firstUser = await register("Conta de teste 1");
    const secondUser = await register("Conta de teste 2");
    const duplicate = await request("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
            name: "Duplicado",
            email: firstUser.email,
            password: "Test-password-123"
        })
    });
    assert.equal(duplicate.response.status, 409);

    const login = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
            email: firstUser.email,
            password: "Test-password-123"
        })
    });
    assert.equal(login.response.status, 200);
    assert.ok(login.cookie.includes("feira_session="));

    const firstUserRecord = await pool.query("SELECT id FROM users WHERE email=$1", [firstUser.email]);
    const legacyUserId = firstUserRecord.rows[0].id;
    await pool.query(
        `UPDATE users
         SET totp_secret_encrypted='legacy-secret',totp_enabled=TRUE,
             email_2fa_enabled=TRUE,two_factor_method='totp'
         WHERE id=$1`,
        [legacyUserId]
    );
    await pool.query(
        "INSERT INTO login_challenges (id,user_id,method,expires_at) VALUES ($1,$2,'totp',NOW()+INTERVAL '10 minutes')",
        [crypto.randomUUID(),legacyUserId]
    );
    await pool.query(
        `INSERT INTO security_challenges (id,user_id,purpose,code_hash,expires_at)
         VALUES ($1,$2,'login_2fa_email',$3,NOW()+INTERVAL '10 minutes')`,
        [crypto.randomUUID(),legacyUserId,crypto.randomBytes(32).toString("hex")]
    );
    await pool.query(
        "INSERT INTO recovery_codes (user_id,code_hash) VALUES ($1,$2)",
        [legacyUserId,crypto.randomBytes(32).toString("hex")]
    );
    await initializeDatabase();

    const migratedUser = await pool.query(
        `SELECT totp_secret_encrypted,totp_enabled,email_2fa_enabled,two_factor_method
         FROM users WHERE id=$1`,
        [legacyUserId]
    );
    assert.deepEqual(migratedUser.rows[0], {
        totp_secret_encrypted: null,
        totp_enabled: false,
        email_2fa_enabled: false,
        two_factor_method: null
    });
    const legacyChallenges = await pool.query(
        `SELECT
            (SELECT COUNT(*) FROM login_challenges WHERE user_id=$1 AND consumed_at IS NULL) AS login_count,
            (SELECT COUNT(*) FROM security_challenges WHERE user_id=$1 AND purpose='login_2fa_email'
             AND invalidated_at IS NULL) AS email_count,
            (SELECT COUNT(*) FROM recovery_codes WHERE user_id=$1) AS recovery_count`,
        [legacyUserId]
    );
    assert.deepEqual(legacyChallenges.rows[0], {
        login_count: "0",
        email_count: "0",
        recovery_count: "0"
    });
    const legacyLogin = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: firstUser.email, password: "Test-password-123" })
    });
    assert.equal(legacyLogin.response.status, 200);
    assert.equal(legacyLogin.body.requiresTwoFactor, undefined);
    const removedRoute = await request("/api/auth/2fa/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: crypto.randomUUID(), code: "123456" })
    });
    assert.equal(removedRoute.response.status, 404);

    const profile = await request("/api/auth/me", { cookie: login.cookie });
    assert.equal(profile.response.status, 200);
    assert.equal(profile.body.user.email, firstUser.email);

    const confirmationEmail = `confirm-${Date.now()}@example.test`;
    const confirmationRegister = await request("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
            name: "Conta confirmacao",
            email: confirmationEmail,
            password: "Test-password-123"
        })
    });
    assert.equal(confirmationRegister.response.status, 201);
    const confirmationAccount = await pool.query("SELECT id FROM users WHERE email=$1",[confirmationEmail]);
    userIds.push(confirmationAccount.rows[0].id);
    const blockedLogin = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: confirmationEmail, password: "Test-password-123" })
    });
    assert.equal(blockedLogin.response.status, 403);
    const knownCode = "482731";
    await pool.query(
        `UPDATE security_challenges SET code_hash=$2,expires_at=NOW()+INTERVAL '10 minutes'
         WHERE user_id=$1 AND purpose='email_confirmation' AND consumed_at IS NULL`,
        [confirmationAccount.rows[0].id,crypto.createHash("sha256").update(knownCode).digest("hex")]
    );
    const wrongConfirmation = await request("/api/auth/confirm-email", {
        method:"POST",
        body:JSON.stringify({ email:confirmationEmail, code:"111111" })
    });
    assert.equal(wrongConfirmation.response.status, 400);
    const goodConfirmation = await request("/api/auth/confirm-email", {
        method:"POST",
        body:JSON.stringify({ email:confirmationEmail, code:knownCode })
    });
    assert.equal(goodConfirmation.response.status, 200);
    const reusedConfirmation = await request("/api/auth/confirm-email", {
        method:"POST",
        body:JSON.stringify({ email:confirmationEmail, code:knownCode })
    });
    assert.equal(reusedConfirmation.response.status, 400);

    const unknownReset = await request("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: `unknown-${Date.now()}@example.test` })
    });
    assert.equal(unknownReset.response.status, 200);

    const firstAccount = await pool.query("SELECT id FROM users WHERE email=$1", [firstUser.email]);
    const resetToken = crypto.randomBytes(32).toString("base64url");
    await pool.query(
        `INSERT INTO password_reset_tokens
         (id,user_id,token_hash,expires_at)
         VALUES ($1,$2,$3,NOW()+INTERVAL '15 minutes')`,
        [crypto.randomUUID(), firstAccount.rows[0].id, crypto.createHash("sha256").update(resetToken).digest("hex")]
    );
    const verifyReset = await request(`/api/auth/password-reset/verify/${resetToken}`);
    assert.equal(verifyReset.response.status, 200);

    const mismatchReset = await request("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
            token: resetToken,
            password: "NovaSenha1!",
            passwordConfirm: "OutraSenha1!"
        })
    });
    assert.equal(mismatchReset.response.status, 400);

    const limitedToken = crypto.randomBytes(32).toString("base64url");
    await pool.query(
        `INSERT INTO password_reset_tokens
         (id,user_id,token_hash,expires_at)
         VALUES ($1,$2,$3,NOW()+INTERVAL '15 minutes')`,
        [crypto.randomUUID(), firstAccount.rows[0].id, crypto.createHash("sha256").update(limitedToken).digest("hex")]
    );
    for (let attempt = 0; attempt < 5; attempt++) {
        await request("/api/auth/reset-password", {
            method:"POST",
            body:JSON.stringify({
                token:limitedToken,
                password:"NovaSenha123!",
                passwordConfirm:"Diferente123!"
            })
        });
    }
    const limitedReset = await request("/api/auth/reset-password", {
        method:"POST",
        body:JSON.stringify({
            token:limitedToken,
            password:"NovaSenha123!",
            passwordConfirm:"NovaSenha123!"
        })
    });
    assert.equal(limitedReset.response.status, 429);

    const completeReset = await request("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
            token: resetToken,
            password: "NovaSenha123!",
            passwordConfirm: "NovaSenha123!"
        })
    });
    assert.equal(completeReset.response.status, 200);

    const reusedReset = await request("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
            token: resetToken,
            password: "OutraSenha123!",
            passwordConfirm: "OutraSenha123!"
        })
    });
    assert.equal(reusedReset.response.status, 400);

    const oldLogin = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: firstUser.email, password: "Test-password-123" })
    });
    assert.equal(oldLogin.response.status, 401);

    const newLogin = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: firstUser.email, password: "NovaSenha123!" })
    });
    assert.equal(newLogin.response.status, 200);
    firstUser.cookie = newLogin.cookie;

    const revokedProfile = await request("/api/auth/me", { cookie: login.cookie });
    assert.equal(revokedProfile.response.status, 401);

    const expiredToken = crypto.randomBytes(32).toString("base64url");
    await pool.query(
        `INSERT INTO password_reset_tokens
         (id,user_id,token_hash,expires_at)
         VALUES ($1,$2,$3,NOW()-INTERVAL '1 minute')`,
        [crypto.randomUUID(), firstAccount.rows[0].id, crypto.createHash("sha256").update(expiredToken).digest("hex")]
    );
    const expiredVerify = await request(`/api/auth/password-reset/verify/${expiredToken}`);
    assert.equal(expiredVerify.response.status, 400);

    const olderClientId = crypto.randomUUID();
    const olderPayload = {
        clientId: olderClientId,
        name: "Feira anterior",
        budget: 50,
        items: [{
            name: "Arroz",
            category: "Mercearia",
            quantity: 2,
            unit: "kg",
            unitPrice: 5,
            purchased: true
        }, {
            name: "Café",
            category: "Mercearia",
            quantity: 1,
            unit: "pacote",
            unitPrice: 8,
            purchased: false
        }]
    };
    const older = await request("/api/fairs", {
        method: "POST",
        cookie: firstUser.cookie,
        body: JSON.stringify(olderPayload)
    });
    assert.equal(older.response.status, 201);
    assert.equal(older.body.fair.total, 18);
    const retriedOlder = await request("/api/fairs", {
        method: "POST",
        cookie: firstUser.cookie,
        body: JSON.stringify(olderPayload)
    });
    assert.equal(retriedOlder.response.status, 200);
    assert.equal(retriedOlder.body.fair.id, older.body.fair.id);

    const newer = await request("/api/fairs", {
        method: "POST",
        cookie: firstUser.cookie,
        body: JSON.stringify({
            name: "Feira atual",
            budget: 70,
            items: [
                {
                    name: " ARROZ ",
                    category: "Mercearia",
                    quantity: 3,
                    unit: "kg",
                    unitPrice: 6,
                    purchased: false
                },
                {
                    name: "Cafe",
                    category: "Mercearia",
                    quantity: 1,
                    unit: "pacote",
                    unitPrice: 9,
                    purchased: false
                },
                {
                    name: "Leite",
                    category: "Café da manhã",
                    quantity: 2,
                    unit: "litros",
                    unitPrice: 4,
                    purchased: false
                }
            ]
        })
    });
    assert.equal(newer.response.status, 201);
    assert.equal(newer.body.fair.total, 35);

    const history = await request("/api/fairs", { cookie: firstUser.cookie });
    assert.equal(history.response.status, 200);
    assert.equal(history.body.fairs.length, 2);
    assert.equal(history.body.fairs[0].name, "Feira atual");

    const detail = await request(`/api/fairs/${older.body.fair.id}`, { cookie: firstUser.cookie });
    assert.equal(detail.response.status, 200);
    assert.equal(detail.body.fair.items[0].unit, "kg");

    const comparison = await request(
        `/api/compare/${older.body.fair.id}/${newer.body.fair.id}`,
        { cookie: firstUser.cookie }
    );
    assert.equal(comparison.response.status, 200);
    assert.equal(comparison.body.totalDifference, 17);
    assert.equal(comparison.body.products.find(item => item.name === "ARROZ").status, "more-expensive");
    assert.equal(comparison.body.products.find(item => item.name === "Cafe").status, "more-expensive");
    assert.equal(comparison.body.products.find(item => item.name === "Leite").status, "new");

    const otherAccountDetail = await request(
        `/api/fairs/${older.body.fair.id}`,
        { cookie: secondUser.cookie }
    );
    assert.equal(otherAccountDetail.response.status, 404);
    const otherAccountDelete = await request(
        `/api/fairs/${older.body.fair.id}`,
        { method: "DELETE", cookie: secondUser.cookie }
    );
    assert.equal(otherAccountDelete.response.status, 404);
    const otherAccountCompare = await request(
        `/api/compare/${older.body.fair.id}/${newer.body.fair.id}`,
        { cookie: secondUser.cookie }
    );
    assert.equal(otherAccountCompare.response.status, 404);

    const categories = await request("/api/categories", { cookie: firstUser.cookie });
    assert.ok(categories.body.categories.some(category => category.name === "Ovos"));
    const customCategory = await request("/api/categories", {
        method: "POST",
        cookie: firstUser.cookie,
        body: JSON.stringify({ name: "Padaria" })
    });
    assert.equal(customCategory.response.status, 201);
    const categoryDelete = await request(
        `/api/categories/${customCategory.body.category.id}`,
        { method: "DELETE", cookie: firstUser.cookie }
    );
    assert.equal(categoryDelete.response.status, 204);

    const deleted = await request(`/api/fairs/${older.body.fair.id}`, {
        method: "DELETE",
        cookie: firstUser.cookie
    });
    assert.equal(deleted.response.status, 204);
    const missing = await request(`/api/fairs/${older.body.fair.id}`, {
        cookie: firstUser.cookie
    });
    assert.equal(missing.response.status, 404);
});
