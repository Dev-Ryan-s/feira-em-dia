const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateSecret, generateSync, verifySync } = require("otplib");
const {
    timingSafeHash,
    randomCode,
    encryptSecret,
    decryptSecret,
    recoveryCode,
    strongPassword
} = require("../src/security");

process.env.TOTP_ENCRYPTION_KEY ||= "test-only-totp-encryption-key-at-least-32-characters";

test("codigos numericos sao aleatorios e possuem seis digitos", () => {
    const codes = new Set(Array.from({ length: 50 }, () => randomCode()));
    assert.equal(codes.size, 50);
    for (const code of codes) assert.match(code, /^\d{6}$/);
});

test("hashes nao armazenam o valor original e a verificacao por timing-safe funciona", () => {
    const value = "123456";
    const hash = timingSafeHash(value);
    assert.notEqual(hash, value);
    assert.equal(timingSafeHash(value), hash);
    assert.notEqual(timingSafeHash("654321"), hash);
});

test("segredos TOTP usam AES-GCM autenticado", () => {
    const secret = generateSecret();
    const encrypted = encryptSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptSecret(encrypted), secret);
    assert.throws(() => decryptSecret(`${encrypted.slice(0, -3)}000`));
});

test("TOTP RFC 6238 valida codigo e rejeita codigo diferente", () => {
    const secret = generateSecret();
    const code = generateSync({ secret });
    assert.equal(verifySync({ secret, token: code, epochTolerance: 30 }).valid, true);
    assert.equal(verifySync({ secret, token: "000000", epochTolerance: 30 }).valid, false);
});

test("codigos de recuperacao tem entropia e formato legivel", () => {
    const first = recoveryCode();
    const second = recoveryCode();
    assert.notEqual(first, second);
    assert.match(first, /^[A-Z0-9]{6}-[A-Z0-9]{6}$/);
});

test("validacao de senha forte rejeita senhas fracas", () => {
    assert.equal(strongPassword("Abcdef123!XYZ"), true);
    assert.equal(strongPassword("abcdefghijk1"), false);
    assert.equal(strongPassword("ABCDEFGHIJK1!"), false);
    assert.equal(strongPassword("Ab1!"), false);
});
