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
    strongPassword
};
