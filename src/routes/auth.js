const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const qrcode = require("qrcode");
const { authenticator } = require("otplib");
const { pool } = require("../db");
const { authenticate, setSessionCookie, clearSessionCookie } = require("../auth");
const { timingSafeHash, randomCode, randomToken, encryptSecret, decryptSecret, recoveryCode, strongPassword } = require("../security");
const { sendEmail, isEmailDeliveryAvailable } = require("../mail");

const router = express.Router();
const defaultCategories = ["Mercearia","Carnes bovinas","Ovos","Linguiça","Hortifruti","Café da manhã","Limpeza","Higiene"];

const emailValue = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const validPassword = value => Buffer.byteLength(value || "", "utf8") >= 8 && Buffer.byteLength(value || "", "utf8") <= 72;
const normalizeCategory = value => value.normalize("NFKC").trim().toLocaleLowerCase("pt-BR");

async function audit(client, userId, type, req, metadata = null) {
    await client.query(
        `INSERT INTO security_events (user_id,event_type,ip_address,user_agent,metadata)
         VALUES ($1,$2,$3,$4,$5)`,
        [userId, type, req.ip?.slice(0,100) || null, req.get("user-agent")?.slice(0,500) || null, metadata]
    );
}

async function invalidateChallenges(client, userId, purpose) {
    await client.query(
        `UPDATE security_challenges SET invalidated_at=NOW()
         WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [userId,purpose]
    );
}

async function createChallenge(client, userId, purpose, ttlMs, req) {
    await invalidateChallenges(client,userId,purpose);
    const code = randomCode();
    const id = crypto.randomUUID();
    await client.query(
        `INSERT INTO security_challenges
         (id,user_id,purpose,code_hash,expires_at,resend_available_at)
         VALUES ($1,$2,$3,$4,NOW()+($5*INTERVAL '1 millisecond'),NOW()+INTERVAL '60 seconds')`,
        [id,userId,purpose,timingSafeHash(code),ttlMs]
    );
    await audit(client,userId,`${purpose}_sent`,req);
    return { id, code };
}

async function verifyChallenge(client, userId, purpose, code, req) {
    if (!/^\d{6}$/.test(String(code || ""))) return { ok:false, reason:"invalid" };
    const result = await client.query(
        `SELECT * FROM security_challenges
         WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
        [userId,purpose]
    );
    const challenge = result.rows[0];
    if (!challenge) return { ok:false, reason:"invalid" };
    if (new Date(challenge.expires_at).getTime() <= Date.now()) return { ok:false, reason:"expired" };
    if (challenge.attempts >= 5) return { ok:false, reason:"attempts" };
    const candidate = timingSafeHash(code);
    if (!crypto.timingSafeEqual(Buffer.from(candidate),Buffer.from(challenge.code_hash))) {
        await client.query("UPDATE security_challenges SET attempts=attempts+1 WHERE id=$1",[challenge.id]);
        await audit(client,userId,`${purpose}_failed`,req,{reason:"incorrect"});
        return { ok:false, reason:"incorrect" };
    }
    await client.query("UPDATE security_challenges SET consumed_at=NOW() WHERE id=$1",[challenge.id]);
    return { ok:true };
}

async function revokeSessions(client,userId,exceptId=null) {
    await client.query(
        `UPDATE auth_sessions SET revoked_at=NOW()
         WHERE user_id=$1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id<>$2)`,
        [userId,exceptId]
    );
}

router.post("/register", async (req,res,next) => {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const email = emailValue(req.body.email);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!name || name.length > 100) return res.status(400).json({error:"Informe seu nome."});
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Informe um email valido."});
    if (!validPassword(password)) return res.status(400).json({error:"Senha invalida."});
    if (!isEmailDeliveryAvailable()) {
        return res.status(503).json({error:"Cadastro temporariamente indisponivel: envio de email nao configurado."});
    }
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const exists = await client.query("SELECT id FROM users WHERE email=$1",[email]);
        if (exists.rows[0]) {
            await client.query("COMMIT");
            return res.status(409).json({error:"Nao foi possivel concluir o cadastro."});
        }
        const hash = await bcrypt.hash(password,12);
        const inserted = await client.query(
            "INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3) RETURNING id,name,email",
            [name,email,hash]
        );
        const user = inserted.rows[0];
        for (const category of defaultCategories) {
            await client.query(
                "INSERT INTO categories (user_id,name,name_key) VALUES ($1,$2,$3)",
                [user.id,category,normalizeCategory(category)]
            );
        }
        const challenge = await createChallenge(client,user.id,"email_confirmation",10*60*1000,req);
        await client.query("COMMIT");
        try {
            await sendEmail({
                to:email,
                subject:"Confirme seu e-mail - Feira em Dia",
                text:`Seu codigo de confirmacao e ${challenge.code}. Ele expira em 10 minutos.`
            });
        } catch {
            await client.query("UPDATE security_challenges SET invalidated_at=NOW() WHERE id=$1",[challenge.id]);
            await audit(client,user.id,"email_delivery_failed",req);
            return res.status(503).json({
                error:"Conta criada, mas nao foi possivel enviar o codigo. Entre e solicite um novo codigo."
            });
        }
        try {
            await sendEmail({
                to:email,
                subject:"Bem-vindo ao Feira em Dia",
                text:`Ola, ${name}. Sua conta foi criada. Confirme seu e-mail com o codigo enviado nesta etapa.`
            });
        } catch {
            await audit(pool,user.id,"welcome_email_failed",req);
        }
        return res.status(201).json({requiresEmailConfirmation:true,email,challengeId:challenge.id});
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        if (error.code === "23505") return res.status(409).json({error:"Nao foi possivel concluir o cadastro."});
        return next(error);
    } finally {
        if (client) client.release();
    }
});

router.post("/2fa/totp/setup", authenticate, async (req,res,next) => {
    try {
        const found = await pool.query("SELECT email FROM users WHERE id=$1",[req.user.id]);
        if (!found.rows[0]) return res.status(404).json({error:"Conta nao encontrada."});
        const secret = authenticator.generateSecret();
        const uri = authenticator.keyuri(found.rows[0].email, "Feira em Dia", secret);
        const qrCode = await qrcode.toDataURL(uri);
        return res.json({secret,qrCode});
    } catch (error) { return next(error); }
});

router.post("/2fa/totp/enable", authenticate, async (req,res,next) => {
    const secret = typeof req.body.secret === "string" ? req.body.secret.trim() : "";
    const code = String(req.body.code || "");
    if (!secret || !/^\d{6}$/.test(code)) return res.status(400).json({error:"Informe o segredo e o codigo."});
    try {
        const verification = { valid: authenticator.check(code, secret) };
        if (!verification.valid) return res.status(400).json({error:"Codigo TOTP invalido."});
        await pool.query(
            `UPDATE users SET totp_secret_encrypted=$2,totp_enabled=TRUE,two_factor_method='totp' WHERE id=$1`,
            [req.user.id,encryptSecret(secret)]
        );
        await revokeSessions(pool,req.user.id);
        await audit(pool,req.user.id,"totp_enabled",req);
        clearSessionCookie(res);
        return res.json({enabled:true,method:"totp"});
    } catch (error) { return next(error); }
});

router.post("/2fa/email/enable", authenticate, async (req,res,next) => {
    const password = typeof req.body.password === "string" ? req.body.password : "";
    try {
        const found = await pool.query("SELECT password_hash FROM users WHERE id=$1",[req.user.id]);
        if (!found.rows[0] || !await bcrypt.compare(password,found.rows[0].password_hash)) {
            return res.status(401).json({error:"Reautenticacao necessaria."});
        }
        if (!isEmailDeliveryAvailable()) {
            return res.status(503).json({error:"Envio do codigo de verificacao por e-mail nao esta configurado."});
        }
        await pool.query("UPDATE users SET email_2fa_enabled=TRUE,two_factor_method='email' WHERE id=$1",[req.user.id]);
        await revokeSessions(pool,req.user.id);
        await audit(pool,req.user.id,"email_2fa_enabled",req);
        clearSessionCookie(res);
        return res.json({enabled:true,method:"email"});
    } catch (error) { return next(error); }
});

router.post("/2fa/disable", authenticate, async (req,res,next) => {
    const password = typeof req.body.password === "string" ? req.body.password : "";
    try {
        const found = await pool.query("SELECT password_hash FROM users WHERE id=$1",[req.user.id]);
        if (!found.rows[0] || !await bcrypt.compare(password,found.rows[0].password_hash)) {
            return res.status(401).json({error:"Reautenticacao necessaria."});
        }
        await pool.query(
            `UPDATE users SET totp_enabled=FALSE,email_2fa_enabled=FALSE,
             totp_secret_encrypted=NULL,two_factor_method=NULL WHERE id=$1`,
            [req.user.id]
        );
        await revokeSessions(pool,req.user.id);
        await audit(pool,req.user.id,"2fa_disabled",req);
        clearSessionCookie(res);
        return res.status(204).end();
    } catch (error) { return next(error); }
});

router.post("/recovery-codes", authenticate, async (req,res,next) => {
    const password = typeof req.body.password === "string" ? req.body.password : "";
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const found = await client.query("SELECT password_hash FROM users WHERE id=$1",[req.user.id]);
        if (!found.rows[0] || !await bcrypt.compare(password,found.rows[0].password_hash)) {
            await client.query("COMMIT");
            return res.status(401).json({error:"Reautenticacao necessaria."});
        }
        await client.query("DELETE FROM recovery_codes WHERE user_id=$1",[req.user.id]);
        const codes = [];
        for (let i=0;i<10;i++) {
            const code = recoveryCode();
            codes.push(code);
            await client.query(
                "INSERT INTO recovery_codes (user_id,code_hash) VALUES ($1,$2)",
                [req.user.id,timingSafeHash(code)]
            );
        }
        await audit(client,req.user.id,"recovery_codes_regenerated",req);
        await client.query("COMMIT");
        return res.json({codes,oneTimeDisplay:true});
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        return next(error);
    } finally { if (client) client.release(); }
});

router.post("/login/recovery", async (req,res,next) => {
    const email = emailValue(req.body.email);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    try {
        const found = await pool.query(
            "SELECT id,email_confirmed_at,password_hash,totp_enabled,email_2fa_enabled FROM users WHERE email=$1",
            [email]
        );
        const user = found.rows[0];
        if (!user || !user.email_confirmed_at || !await bcrypt.compare(password,user.password_hash)) {
            return res.status(401).json({error:"Nao foi possivel iniciar a recuperacao."});
        }
        if (!user.totp_enabled && !user.email_2fa_enabled) return res.status(400).json({error:"2FA nao esta ativo."});
        const id = crypto.randomUUID();
        await pool.query(
            "INSERT INTO login_challenges (id,user_id,method,expires_at) VALUES ($1,$2,'recovery',NOW()+INTERVAL '10 minutes')",
            [id,user.id]
        );
        await audit(pool,user.id,"recovery_challenge_started",req);
        return res.status(202).json({requiresRecoveryCode:true,challengeId:id});
    } catch (error) { return next(error); }
});

router.post("/forgot-password", async (req,res,next) => {
    const email = emailValue(req.body.email);
    try {
        const found = await pool.query("SELECT id,email FROM users WHERE email=$1",[email]);
        const user = found.rows[0];
        if (user) {
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const recent = await client.query(
                    `SELECT resend_available_at FROM password_reset_tokens
                     WHERE user_id=$1 AND used_at IS NULL AND invalidated_at IS NULL
                     ORDER BY created_at DESC LIMIT 1`,
                    [user.id]
                );
                if (!recent.rows[0] || new Date(recent.rows[0].resend_available_at).getTime() <= Date.now()) {
                    await client.query(
                        `UPDATE password_reset_tokens SET invalidated_at=NOW()
                         WHERE user_id=$1 AND used_at IS NULL AND invalidated_at IS NULL`,
                        [user.id]
                    );
                    const token = randomToken(32);
                    await client.query(
                        `INSERT INTO password_reset_tokens
                         (id,user_id,token_hash,expires_at,resend_available_at)
                         VALUES ($1,$2,$3,NOW()+INTERVAL '15 minutes',NOW()+INTERVAL '60 seconds')`,
                        [crypto.randomUUID(),user.id,timingSafeHash(token)]
                    );
                    await audit(client,user.id,"password_reset_requested",req);
                    await client.query("COMMIT");

                    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/,"");
                    const resetUrl = `${baseUrl}/reset-password.html?token=${encodeURIComponent(token)}`;
                    const html = `
                        <div style="font-family:Arial,sans-serif;background:#f5f8f6;padding:32px;color:#23332d">
                          <div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:32px">
                            <h1 style="color:#176b50">Redefinir sua senha</h1>
                            <p>Recebemos uma solicitação para redefinir a senha da sua conta no Feira em Dia.</p>
                            <p style="margin:24px 0">
                              <a href="${resetUrl}" style="display:inline-block;background:#176b50;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:bold">
                                Redefinir minha senha
                              </a>
                            </p>
                            <p>Este link expira em 15 minutos e só pode ser usado uma vez.</p>
                            <p>Se você não solicitou a alteração, ignore este e-mail.</p>
                          </div>
                        </div>`;
                    await sendEmail({
                        to:user.email,
                        subject:"Redefinir minha senha - Feira em Dia",
                        text:`Redefina sua senha neste link, válido por 15 minutos: ${resetUrl}`,
                        html
                    }).catch(() => audit(pool,user.id,"email_delivery_failed",req));
                    return;
                }
                await client.query("COMMIT");
            } finally { client.release(); }
        }
        return res.json({message:"Se a conta existir, enviaremos instrucoes por e-mail."});
    } catch (error) { return next(error); }
});

router.get("/password-reset/verify/:token", async (req,res,next) => {
    const token = String(req.params.token || "");
    if (!token || token.length > 256) return res.status(400).json({valid:false,error:"Link invalido."});
    try {
        const found = await pool.query(
            `SELECT expires_at,used_at,invalidated_at,attempts
             FROM password_reset_tokens WHERE token_hash=$1`,
            [timingSafeHash(token)]
        );
        const reset = found.rows[0];
        if (!reset) return res.status(400).json({valid:false,error:"Link invalido ou ja utilizado."});
        if (reset.used_at) return res.status(400).json({valid:false,error:"Este link ja foi utilizado."});
        if (reset.invalidated_at) return res.status(400).json({valid:false,error:"Este link foi invalidado."});
        if (reset.attempts >= 5) return res.status(429).json({valid:false,error:"Muitas tentativas. Solicite um novo link."});
        if (new Date(reset.expires_at).getTime() <= Date.now()) {
            return res.status(400).json({valid:false,error:"Link expirado. Solicite uma nova redefinicao."});
        }
        return res.json({valid:true});
    } catch (error) { return next(error); }
});

router.post("/reset-password", async (req,res,next) => {
    const token = typeof req.body.token === "string" ? req.body.token : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const passwordConfirm = typeof req.body.passwordConfirm === "string" ? req.body.passwordConfirm : "";
    if (!token || token.length > 256) return res.status(400).json({error:"Link invalido."});
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const found = await client.query(
            `SELECT id,user_id,expires_at,used_at,invalidated_at,attempts
             FROM password_reset_tokens WHERE token_hash=$1 FOR UPDATE`,
            [timingSafeHash(token)]
        );
        const reset = found.rows[0];
        if (!reset) {
            await client.query("COMMIT");
            return res.status(400).json({error:"Link invalido ou ja utilizado."});
        }
        if (reset.used_at || reset.invalidated_at) {
            await client.query("COMMIT");
            return res.status(400).json({error:"Este link nao pode mais ser utilizado."});
        }
        if (reset.attempts >= 5) {
            await client.query("COMMIT");
            return res.status(429).json({error:"Muitas tentativas. Solicite um novo link."});
        }
        if (new Date(reset.expires_at).getTime() <= Date.now()) {
            await client.query("UPDATE password_reset_tokens SET invalidated_at=NOW() WHERE id=$1",[reset.id]);
            await client.query("COMMIT");
            return res.status(400).json({error:"Link expirado. Solicite uma nova redefinicao."});
        }
        if (password !== passwordConfirm) {
            await client.query("UPDATE password_reset_tokens SET attempts=attempts+1 WHERE id=$1",[reset.id]);
            await audit(client,reset.user_id,"password_reset_validation_failed",req,{reason:"password_mismatch"});
            await client.query("COMMIT");
            return res.status(400).json({error:"As senhas nao coincidem."});
        }
        if (!strongPassword(password)) {
            await client.query("UPDATE password_reset_tokens SET attempts=attempts+1 WHERE id=$1",[reset.id]);
            await audit(client,reset.user_id,"password_reset_validation_failed",req,{reason:"weak_password"});
            await client.query("COMMIT");
            return res.status(400).json({error:"Use pelo menos 12 caracteres, com maiuscula, minuscula, numero e simbolo."});
        }
        const hash = await bcrypt.hash(password,12);
        await client.query(
            `UPDATE users SET password_hash=$2,password_changed_at=NOW(),
             security_failed_attempts=0,security_locked_until=NULL WHERE id=$1`,
            [reset.user_id,hash]
        );
        await client.query(
            `UPDATE password_reset_tokens SET used_at=NOW(),invalidated_at=NOW()
             WHERE user_id=$1 AND used_at IS NULL`,
            [reset.user_id]
        );
        await revokeSessions(client,reset.user_id);
        await audit(client,reset.user_id,"password_reset_succeeded",req);
        await client.query("COMMIT");
        clearSessionCookie(res);
        return res.json({reset:true});
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        return next(error);
    } finally { if (client) client.release(); }
});

router.post("/logout", authenticate, async (req,res,next) => {
    try {
        const token = req.cookies.feira_session;
        if (token) {
            const hash = crypto.createHash("sha256").update(token).digest("hex");
            await pool.query("UPDATE auth_sessions SET revoked_at=NOW() WHERE token_hash=$1",[hash]);
        }
        await audit(pool,req.user.id,"logout",req);
        clearSessionCookie(res);
        return res.status(204).end();
    } catch (error) { return next(error); }
});

router.get("/me", authenticate, async (req,res,next) => {
    try {
        const found = await pool.query(
            `SELECT id,name,email,email_confirmed_at,totp_enabled,email_2fa_enabled,two_factor_method
             FROM users WHERE id=$1`,
            [req.user.id]
        );
        if (!found.rows[0]) {
            clearSessionCookie(res);
            return res.status(401).json({error:"Conta nao encontrada."});
        }
        return res.json({user:found.rows[0]});
    } catch (error) { return next(error); }
});

router.get("/2fa/status", authenticate, async (req,res,next) => {
    try {
        const found = await pool.query(
            "SELECT totp_enabled,email_2fa_enabled,two_factor_method FROM users WHERE id=$1",
            [req.user.id]
        );
        return res.json(found.rows[0] || {});
    } catch (error) { return next(error); }
});

router.get("/sessions", authenticate, async (req,res,next) => {
    try {
        const found = await pool.query(
            `SELECT id,user_agent,ip_address,last_seen_at,expires_at,created_at
             FROM auth_sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>NOW()
             ORDER BY last_seen_at DESC`,
            [req.user.id]
        );
        return res.json({sessions:found.rows});
    } catch (error) { return next(error); }
});

router.delete("/sessions/:id", authenticate, async (req,res,next) => {
    try {
        const result = await pool.query(
            "UPDATE auth_sessions SET revoked_at=NOW() WHERE id=$1 AND user_id=$2",
            [req.params.id,req.user.id]
        );
        await audit(pool,req.user.id,"session_revoked",req);
        return res.status(result.rowCount ? 204 : 404).end();
    } catch (error) { return next(error); }
});

router.post("/sessions/revoke-others", authenticate, async (req,res,next) => {
    try {
        const token = req.cookies.feira_session;
        let exceptId = null;
        if (token) {
            const hash = crypto.createHash("sha256").update(token).digest("hex");
            const found = await pool.query("SELECT id FROM auth_sessions WHERE token_hash=$1",[hash]);
            exceptId = found.rows[0]?.id || null;
        }
        await revokeSessions(pool,req.user.id,exceptId);
        await audit(pool,req.user.id,"other_sessions_revoked",req);
        return res.json({revoked:true});
    } catch (error) { return next(error); }
});

module.exports = router;

router.post("/confirm-email", async (req,res,next) => {
    const email = emailValue(req.body.email);
    const code = String(req.body.code || "");
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const found = await client.query("SELECT id FROM users WHERE email=$1",[email]);
        const user = found.rows[0];
        if (!user) {
            await client.query("COMMIT");
            return res.status(400).json({error:"Nao foi possivel confirmar o e-mail."});
        }
        const result = await verifyChallenge(client,user.id,"email_confirmation",code,req);
        if (!result.ok) {
            await client.query("COMMIT");
            return res.status(400).json({error:"Codigo invalido ou expirado."});
        }
        await client.query("UPDATE users SET email_confirmed_at=NOW() WHERE id=$1",[user.id]);
        await audit(client,user.id,"email_confirmed",req);
        await client.query("COMMIT");
        return res.json({confirmed:true});
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        return next(error);
    } finally {
        if (client) client.release();
    }
});

router.post("/resend-confirmation", async (req,res,next) => {
    const email = emailValue(req.body.email);
    if (!isEmailDeliveryAvailable()) {
        return res.status(503).json({error:"Envio de email temporariamente indisponivel."});
    }
    try {
        const found = await pool.query("SELECT id,email,email_confirmed_at FROM users WHERE email=$1",[email]);
        const user = found.rows[0];
        if (user && !user.email_confirmed_at) {
            const recent = await pool.query(
                `SELECT resend_available_at FROM security_challenges
                 WHERE user_id=$1 AND purpose='email_confirmation' AND invalidated_at IS NULL
                 ORDER BY created_at DESC LIMIT 1`,
                [user.id]
            );
            if (!recent.rows[0] || new Date(recent.rows[0].resend_available_at).getTime() <= Date.now()) {
                const client = await pool.connect();
                try {
                    await client.query("BEGIN");
                    const challenge = await createChallenge(client,user.id,"email_confirmation",10*60*1000,req);
                    await client.query("COMMIT");
                    try {
                        await sendEmail({
                            to:user.email,
                            subject:"Novo codigo de confirmacao - Feira em Dia",
                            text:`Seu codigo e ${challenge.code}. Ele expira em 10 minutos.`
                        });
                    } catch {
                        await client.query("UPDATE security_challenges SET invalidated_at=NOW() WHERE id=$1",[challenge.id]);
                        await audit(client,user.id,"email_delivery_failed",req);
                        return res.status(503).json({error:"Nao foi possivel enviar o codigo. Tente novamente mais tarde."});
                    }
                } finally { client.release(); }
            }
        }
        return res.json({message:"Se a conta existir, um novo codigo sera enviado."});
    } catch (error) { return next(error); }
});

router.post("/login", async (req,res,next) => {
    const email = emailValue(req.body.email);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!email || !password) return res.status(400).json({error:"Informe email e senha."});
    try {
        const found = await pool.query(
            `SELECT id,name,email,password_hash,email_confirmed_at,totp_enabled,email_2fa_enabled,
                    security_failed_attempts,security_locked_until
             FROM users WHERE email=$1`,
            [email]
        );
        const user = found.rows[0];
        if (!user || (user.security_locked_until && new Date(user.security_locked_until).getTime()>Date.now())) {
            return res.status(401).json({error:"Email ou senha incorretos."});
        }
        if (!await bcrypt.compare(password,user.password_hash)) {
            const attempts = user.security_failed_attempts + 1;
            const seconds = Math.min(900,5*(2**Math.min(attempts-1,8)));
            await pool.query(
                `UPDATE users SET security_failed_attempts=$2,
                 security_locked_until=CASE WHEN $2>=8 THEN NOW()+($3*INTERVAL '1 second') ELSE NULL END
                 WHERE id=$1`,
                [user.id,attempts,seconds]
            );
            await audit(pool,user.id,"login_password_failed",req);
            return res.status(401).json({error:"Email ou senha incorretos."});
        }
        await pool.query("UPDATE users SET security_failed_attempts=0,security_locked_until=NULL WHERE id=$1",[user.id]);
        if (!user.email_confirmed_at) return res.status(403).json({error:"Confirme seu email antes de entrar."});
        if (user.totp_enabled || user.email_2fa_enabled) {
            const method = user.totp_enabled ? "totp" : "email";
            if (method === "email" && !isEmailDeliveryAvailable()) {
                await audit(pool,user.id,"login_2fa_email_unavailable",req);
                return res.status(503).json({error:"Envio do codigo de verificacao por e-mail nao esta configurado."});
            }
            const id = crypto.randomUUID();
            let emailChallenge = null;
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query(
                    "INSERT INTO login_challenges (id,user_id,method,expires_at) VALUES ($1,$2,$3,NOW()+INTERVAL '10 minutes')",
                    [id,user.id,method]
                );
                if (method === "email") {
                    emailChallenge = await createChallenge(client,user.id,"login_2fa_email",5*60*1000,req);
                }
                await client.query("COMMIT");
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            } finally {
                client.release();
            }
            if (method === "email") {
                try {
                    await sendEmail({
                        to:user.email,
                        subject:"Codigo de acesso - Feira em Dia",
                        text:`Seu codigo de segundo fator e ${emailChallenge.code}. Ele expira em 5 minutos.`
                    });
                } catch (error) {
                    console.error("Falha ao enviar o codigo de 2FA por e-mail:", error.message);
                    await pool.query("UPDATE login_challenges SET consumed_at=NOW() WHERE id=$1",[id]);
                    await pool.query("UPDATE security_challenges SET invalidated_at=NOW() WHERE id=$1",[emailChallenge.id]);
                    await audit(pool,user.id,"email_delivery_failed",req);
                    return res.status(503).json({error:"Nao foi possivel enviar o codigo para seu e-mail. Tente novamente mais tarde."});
                }
            }
            await audit(pool,user.id,"login_2fa_started",req);
            return res.status(202).json({requiresTwoFactor:true,challengeId:id,method});
        }
        await setSessionCookie(res,user.id,req);
        await audit(pool,user.id,"login_succeeded",req);
        return res.json({user:{id:user.id,name:user.name,email:user.email}});
    } catch (error) { return next(error); }
});

router.post("/2fa/verify", async (req,res,next) => {
    const challengeId = String(req.body.challengeId || "");
    const code = String(req.body.code || "");
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const found = await client.query(
            `SELECT lc.*,u.name,u.email,u.totp_secret_encrypted,u.totp_enabled,u.email_2fa_enabled
             FROM login_challenges lc JOIN users u ON u.id=lc.user_id
             WHERE lc.id=$1 AND lc.consumed_at IS NULL`,
            [challengeId]
        );
        const challenge = found.rows[0];
        if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now()) {
            await client.query("COMMIT");
            return res.status(401).json({error:"Desafio expirado. Entre novamente."});
        }
        let valid = false;
        if (challenge.method === "totp" && challenge.totp_enabled) {
            const secret = decryptSecret(challenge.totp_secret_encrypted);
            const verification = { valid: authenticator.check(code, secret) };
            if (verification.valid) {
                const window = Math.floor(Date.now()/30000);
                const used = await client.query(
                    "INSERT INTO totp_used_windows (user_id,time_window) VALUES ($1,$2) ON CONFLICT DO NOTHING",
                    [challenge.user_id,window]
                );
                valid = used.rowCount === 1;
            }
        } else if (challenge.method === "email") {
            valid = (await verifyChallenge(client,challenge.user_id,"login_2fa_email",code,req)).ok;
        } else if (challenge.method === "recovery") {
            const hash = timingSafeHash(code.trim().toUpperCase());
            const recovery = await client.query(
                "SELECT id FROM recovery_codes WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL",
                [challenge.user_id,hash]
            );
            if (recovery.rows[0]) {
                await client.query("UPDATE recovery_codes SET used_at=NOW() WHERE id=$1",[recovery.rows[0].id]);
                valid = true;
            }
        }
        if (!valid) {
            await audit(client,challenge.user_id,"login_2fa_failed",req);
            await client.query("COMMIT");
            return res.status(401).json({error:"Segundo fator invalido."});
        }
        await client.query("UPDATE login_challenges SET consumed_at=NOW() WHERE id=$1",[challengeId]);
        await audit(client,challenge.user_id,"login_2fa_succeeded",req);
        await client.query("COMMIT");
        await setSessionCookie(res,challenge.user_id,req);
        return res.json({user:{id:challenge.user_id,name:challenge.name,email:challenge.email}});
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        return next(error);
    } finally { if (client) client.release(); }
});

