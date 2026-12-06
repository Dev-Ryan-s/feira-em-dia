const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const publicDirectory = path.resolve(__dirname, "..", "public");

test("manifesto da PWA aponta para icones existentes nos tamanhos exigidos", () => {
    const manifest = JSON.parse(fs.readFileSync(
        path.join(publicDirectory, "manifest.webmanifest"),
        "utf8"
    ));

    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.start_url, "/");
    for (const icon of manifest.icons) {
        const iconPath = path.join(publicDirectory, icon.src.slice(1));
        const dimensions = fs.readFileSync(iconPath).readUInt32BE(16);
        assert.equal(dimensions, Number.parseInt(icon.sizes, 10));
        assert.equal(fs.readFileSync(iconPath).readUInt32BE(20), dimensions);
    }
});

test("botao de download do APK fica disponivel antes do login", () => {
    const html = fs.readFileSync(path.join(publicDirectory, "index.html"), "utf8");
    const app = fs.readFileSync(path.join(publicDirectory, "app.js"), "utf8");
    assert.ok(html.indexOf('id="downloadApkButton"') < html.indexOf('id="loginForm"'));
    assert.ok(html.indexOf('id="downloadApkButton"') < html.indexOf('id="themeToggle"'));
    assert.match(html, /class="topbar-actions"[\s\S]*id="downloadApkButton"[\s\S]*id="themeToggle"/);
    assert.match(fs.readFileSync(path.join(publicDirectory, "style.css"), "utf8"), /\.topbar-actions[\s\S]*margin-left: auto/);
    assert.match(html, /href="\/downloads\/feira-em-dia\.apk"/);
    assert.match(html, /download="feira-em-dia\.apk"/);
    assert.ok(fs.existsSync(path.join(publicDirectory, "downloads", "feira-em-dia.apk")));
    assert.match(app, /O APK do Feira em Dia pode ser instalado somente em celulares Android/);
});

test("service worker não intercepta nem armazena respostas da API", () => {
    const serviceWorker = fs.readFileSync(path.join(publicDirectory, "service-worker.js"), "utf8");
    assert.match(serviceWorker, /requestUrl\.pathname\.startsWith\("\/api\/"\)/);
    assert.match(serviceWorker, /requestUrl\.pathname\.endsWith\("\.apk"\)/);
    assert.match(serviceWorker, /requestUrl\.search/);
    assert.match(serviceWorker, /event\.request\.method !== "GET"/);
});
