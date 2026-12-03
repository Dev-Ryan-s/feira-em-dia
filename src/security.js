const crypto = require("node:crypto");

function timingSafeHash(value) {
    return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function randomCode() {
    return String(crypto.randomInt(100000, 1000000));
}

function randomToken(bytes = 32) {
    return crypto.randomBytes(bytes).toString("base64url");
}

function encryptionKey() {
    if (!process.env.TOTP_ENCRYPTION_KEY || process.env.TOTP_ENCRYPTION_KEY.length < 32) {
        throw new Error("TOTP_ENCRYPTION_KEY precisa conter pelo menos 32 caracteres.");
    }
    return crypto.createHash("sha256").update(process.env.TOTP_ENCRYPTION_KEY).digest();
}

function encryptSecret(secret) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

function decryptSecret(payload) {
    const [version, ivText, tagText, encryptedText] = String(payload).split(":");
    if (version !== "v1") throw new Error("Formato de segredo nao suportado.");
    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        encryptionKey(),
        Buffer.from(ivText, "base64url")
    );
    decipher.setAuthTag(Buffer.from(tagText, "base64url"));
    return Buffer.concat([
        decipher.update(Buffer.from(encryptedText, "base64url")),
        decipher.final()
    ]).toString("utf8");
}

function recoveryCode() {
    const part = () => crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
    return `${part()}-${part()}`;
}

function strongPassword(value) {
    return typeof value === "string"
        && value.length >= 12
        && /[a-z]/.test(value)
        && /[A-Z]/.test(value)
        && /\d/.test(value)
        && /[^A-Za-z0-9]/.test(value)
        && Buffer.byteLength(value, "utf8") <= 72;
}

module.exports = {
    timingSafeHash,
    randomCode,
    randomToken,
    encryptSecret,
    decryptSecret,
    recoveryCode,
    strongPassword
};
