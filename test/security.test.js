const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
    timingSafeHash,
    randomCode,
    strongPassword
} = require("../src/security");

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

test("validacao de senha forte rejeita senhas fracas", () => {
    assert.equal(strongPassword("Abcdef123!XYZ"), true);
    assert.equal(strongPassword("abcdefghijk1"), false);
    assert.equal(strongPassword("ABCDEFGHIJK1!"), false);
    assert.equal(strongPassword("Ab1!"), false);
});
