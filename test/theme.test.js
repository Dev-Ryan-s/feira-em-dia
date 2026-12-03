const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const publicDirectory = path.resolve(__dirname, "..", "public");

test("interface expõe os tres temas e o controle persistente", () => {
    const html = fs.readFileSync(path.join(publicDirectory, "index.html"), "utf8");
    assert.match(html, /Sua feira mais organizada/);
    assert.match(html, /data-hub="products"/);
    assert.match(html, /data-hub="categories"/);
    assert.match(html, /data-hub="settings"/);
    assert.match(html, /id="themeToggle"/);
    assert.match(html, /id="themePreference"/);
    assert.match(html, /value="light"/);
    assert.match(html, /value="dark"/);
    assert.match(html, /value="auto"/);

    const app = fs.readFileSync(path.join(publicDirectory, "app.js"), "utf8");
    assert.match(app, /localStorage\.setItem\(themeKey, safePreference\)/);
    assert.match(app, /prefers-color-scheme/);
});

test("tema escuro usa paleta propria e respeita reducao de movimento", () => {
    const css = fs.readFileSync(path.join(publicDirectory, "style.css"), "utf8");
    assert.match(css, /data-theme="dark"/);
    assert.match(css, /--page: #101915/);
    assert.match(css, /prefers-reduced-motion: reduce/);
});

test("pagina de redefinicao aplica o tema antes da renderizacao", () => {
    const html = fs.readFileSync(path.join(publicDirectory, "reset-password.html"), "utf8");
    assert.match(html, /localStorage\.getItem\("feira-theme"\)/);
    assert.match(html, /dataset\.theme = resolved/);
});
