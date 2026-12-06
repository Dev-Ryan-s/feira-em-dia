const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isEmailDeliveryAvailable } = require("../src/mail");

const variableNames = [
    "NODE_ENV",
    "EMAIL_MODE",
    "RESEND_API_KEY",
    "EMAIL_FROM"
];

function withEnvironment(values, callback) {
    const previous = Object.fromEntries(
        variableNames.map(name => [name, process.env[name]])
    );
    for (const name of variableNames) {
        if (Object.hasOwn(values, name)) process.env[name] = values[name];
        else delete process.env[name];
    }
    try {
        callback();
    } finally {
        for (const name of variableNames) {
            if (previous[name] === undefined) delete process.env[name];
            else process.env[name] = previous[name];
        }
    }
}

test("production rejects email delivery without a configured provider", () => {
    withEnvironment({
        NODE_ENV: "production",
        EMAIL_MODE: "console"
    }, () => {
        assert.equal(isEmailDeliveryAvailable(), false);
    });
});

test("production allows the existing provider only when its settings are present", () => {
    withEnvironment({
        NODE_ENV: "production",
        EMAIL_MODE: "api",
        RESEND_API_KEY: "configured-for-test",
        EMAIL_FROM: "verified@example.test"
    }, () => {
        assert.equal(isEmailDeliveryAvailable(), true);
        delete process.env.EMAIL_FROM;
        assert.equal(isEmailDeliveryAvailable(), false);
    });
});

test("console mode remains available outside production", () => {
    withEnvironment({
        NODE_ENV: "test",
        EMAIL_MODE: "console"
    }, () => {
        assert.equal(isEmailDeliveryAvailable(), true);
    });
});
