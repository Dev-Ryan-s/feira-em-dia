const initialProducts = [
    ["Arroz", "Mercearia", 5, "kg"],
    ["Feijão", "Mercearia", 2, "kg"],
    ["Macarrão", "Mercearia", 2, "pacotes"],
    ["Molho de tomate", "Mercearia", 3, "sachês"],
    ["Óleo", "Mercearia", 1, "unidade"],
    ["Açúcar", "Mercearia", 2, "kg"],
    ["Farinha de mandioca", "Mercearia", 1, "kg"],
    ["Café", "Mercearia", 50, "g"],
    ["Temperos variados", "Mercearia", 1, "unidade"],
    ["Carne moída", "Carnes bovinas", 1, "kg"],
    ["Carne de panela", "Carnes bovinas", 1, "kg"],
    ["Bife bovino", "Carnes bovinas", 1, "kg"],
    ["Ovos", "Ovos", 30, "unidades"],
    ["Batata", "Hortifruti", 2, "kg"],
    ["Cenoura", "Hortifruti", 1, "kg"],
    ["Cebola", "Hortifruti", 1, "kg"],
    ["Tomate", "Hortifruti", 1, "kg"],
    ["Repolho", "Hortifruti", 1, "unidade"],
    ["Abóbora", "Hortifruti", 1, "kg"],
    ["Banana", "Hortifruti", 1, "kg"],
    ["Fruta da estação", "Hortifruti", 1, "kg"],
    ["Leite", "Café da manhã", 4, "litros"],
    ["Pão de forma", "Café da manhã", 1, "pacote"],
    ["Margarina", "Café da manhã", 1, "pote"],
    ["Biscoito", "Café da manhã", 2, "pacotes"],
    ["Sabão em pó", "Limpeza", 1, "kg"],
    ["Detergente", "Limpeza", 2, "unidades"],
    ["Água sanitária", "Limpeza", 2, "litros"],
    ["Desinfetante", "Limpeza", 1, "litro"],
    ["Esponjas", "Limpeza", 2, "unidades"],
    ["Papel higiênico", "Higiene", 12, "rolos"],
    ["Sabonete", "Higiene", 4, "unidades"],
    ["Creme dental", "Higiene", 2, "unidades"],
    ["Shampoo", "Higiene", 1, "unidade"],
    ["Desodorante", "Higiene", 1, "unidade"]
];

const byId = id => document.getElementById(id);
let categories = [];
let history = [];
let draft = null;
let draftSaved = false;
let toastTimer;
let localProductId = 0;

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

const themeKey = "feira-theme";
const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");

function resolveTheme(preference) {
    if (preference === "light" || preference === "dark") return preference;
    return themeMedia.matches ? "dark" : "light";
}

function applyTheme(preference, persist = true) {
    const safePreference = ["light", "dark", "auto"].includes(preference) ? preference : "auto";
    const resolved = resolveTheme(safePreference);
    document.documentElement.dataset.themePreference = safePreference;
    document.documentElement.dataset.theme = resolved;
    if (persist) localStorage.setItem(themeKey, safePreference);

    const toggle = byId("themeToggle");
    const icon = toggle?.querySelector(".theme-icon");
    if (toggle && icon) {
        icon.textContent = resolved === "dark" ? "☾" : "☀";
        toggle.setAttribute("aria-label",
            resolved === "dark" ? "Ativar modo claro" : "Ativar modo escuro");
        toggle.title = resolved === "dark" ? "Modo claro" : "Modo escuro";
    }
    const select = byId("themePreference");
    if (select) select.value = safePreference;
    const metaThemeColor = document.querySelector("meta[name='theme-color']");
    if (metaThemeColor) {
        metaThemeColor.setAttribute("content", resolved === "dark" ? "#102d24" : "#176b50");
    }
}

class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

async function api(url, options = {}) {
    const request = { ...options, credentials: "same-origin" };
    if (request.body !== undefined) {
        request.headers = { ...request.headers, "Content-Type": "application/json" };
    }

    const response = await fetch(url, request);
    if (response.status === 204) {
        if (!response.ok) throw new ApiError("Não foi possível concluir a solicitação.", response.status);
        return null;
    }

    const contentType = response.headers.get("content-type") || "";
    const result = contentType.includes("application/json") ? await response.json() : null;
    if (!response.ok) {
        throw new ApiError(result?.error || "O servidor não conseguiu concluir a solicitação.", response.status);
    }
    return result;
}

function showToast(message, isError = false) {
    const toast = byId("toast");
    toast.textContent = message;
    toast.classList.toggle("is-error", isError);
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 3600);
}

function formatMoney(value) {
    return Number(value || 0).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });
}

function formatNumber(value) {
    return Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

function formatDate(value) {
    return new Date(value).toLocaleString("pt-BR", {
        dateStyle: "short",
        timeStyle: "short"
    });
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function makeDefaultDraft() {
    localProductId = 0;
    return {
        name: `Minha feira - ${new Date().toLocaleDateString("pt-BR")}`,
        budget: 0,
        items: initialProducts.map(([name, category, quantity, unit]) => ({
            id: `draft-${localProductId++}`,
            name,
            category,
            quantity,
            unit,
            unitPrice: 0,
            purchased: false
        }))
    };
}

function markDraftChanged() {
    draftSaved = false;
    const button = byId("saveFairButton");
    button.disabled = false;
    button.textContent = "Finalizar e salvar feira";
    byId("fairName").closest(".fair-title-row").querySelector(".draft-badge").innerHTML =
        "<span></span> Rascunho";
}

function switchHub(hubName) {
    const isFairSection = hubName === "fair" || hubName === "products";
    document.querySelectorAll(".hub-tab").forEach(button => {
        const active = button.dataset.hub === hubName;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-current", active ? "page" : "false");
    });
    byId("fairHub").hidden = !isFairSection;
    byId("categoryHub").hidden = hubName !== "categories";
    byId("historyHub").hidden = hubName !== "history";
    byId("compareHub").hidden = hubName !== "compare";
    byId("securityHub").hidden = hubName !== "settings";

    if (hubName === "history") loadHistory().catch(error => showToast(error.message, true));
    if (hubName === "compare") loadComparisonOptions().catch(error => showToast(error.message, true));
    if (hubName === "settings") openSecurity().catch(error => showToast(error.message, true));
    if (hubName === "products") {
        byId("fairHub").querySelector(".product-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

function renderCategorySelect() {
    const select = byId("productCategory");
    const current = select.value;
    select.innerHTML = categories.map(category =>
        `<option value="${escapeHTML(category.name)}">${escapeHTML(category.name)}</option>`
    ).join("");
    if (categories.some(category => category.name === current)) select.value = current;
}

function renderCategories() {
    byId("categoryList").innerHTML = categories.map(category => `
        <span class="category-chip">
            ${escapeHTML(category.name)}
            <button type="button" data-delete-category="${escapeHTML(category.id)}" aria-label="Excluir categoria ${escapeHTML(category.name)}">×</button>
        </span>
    `).join("");
    renderCategorySelect();
}

function renderSummary() {
    const total = draft.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const purchased = draft.items.filter(item => item.purchased);
    const purchasedTotal = purchased.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const balance = draft.budget - total;
    const percent = draft.items.length ? purchased.length / draft.items.length * 100 : 0;

    byId("estimatedTotal").textContent = formatMoney(total);
    byId("purchasedTotal").textContent = formatMoney(purchasedTotal);
    byId("budgetBalance").textContent = formatMoney(balance);
    byId("budgetBalance").classList.toggle("price-up", balance < 0);
    byId("productCount").textContent = `${draft.items.length} ${draft.items.length === 1 ? "produto" : "produtos"} na lista`;
    byId("progressLabel").textContent = `${purchased.length} de ${draft.items.length} produtos`;
    byId("progressFill").style.width = `${percent}%`;
    byId("emptyProducts").hidden = draft.items.length > 0;
}

function renderProducts() {
    const search = byId("productSearch").value.trim().toLocaleLowerCase("pt-BR");
    const matchingItems = draft.items.filter(item =>
        item.name.toLocaleLowerCase("pt-BR").includes(search) ||
        item.category.toLocaleLowerCase("pt-BR").includes(search)
    );
    const grouped = new Map();
    for (const item of matchingItems) {
        const group = grouped.get(item.category) || [];
        group.push(item);
        grouped.set(item.category, group);
    }

    byId("productList").innerHTML = [...grouped.entries()].map(([category, items]) => `
        <section class="category-block">
            <div class="category-heading">
                <span>${escapeHTML(category)}</span>
                <small>${items.filter(item => item.purchased).length}/${items.length} comprados</small>
            </div>
            <div class="product-columns" aria-hidden="true">
                <span></span><span>Produto</span><span>Categoria</span><span>Qtd.</span>
                <span>Unidade</span><span>Preço unitário</span><span>Total</span><span></span>
            </div>
            ${items.map(item => {
                const options = new Set(categories.map(categoryItem => categoryItem.name));
                options.add(item.category);
                return `
                    <div class="product-row" data-product-id="${escapeHTML(item.id)}">
                        <input type="checkbox" data-field="purchased" aria-label="Marcar ${escapeHTML(item.name)} como comprado" ${item.purchased ? "checked" : ""}>
                        <input class="product-name ${item.purchased ? "checked" : ""}" type="text" maxlength="120" data-field="name" value="${escapeHTML(item.name)}" placeholder="Produto" aria-label="Nome do produto">
                        <select class="product-category" data-field="category" aria-label="Categoria">
                            ${[...options].map(option => `<option value="${escapeHTML(option)}" ${option === item.category ? "selected" : ""}>${escapeHTML(option)}</option>`).join("")}
                        </select>
                        <input class="product-quantity" type="number" min="0" step="any" data-field="quantity" value="${escapeHTML(item.quantity)}" placeholder="Qtd." aria-label="Quantidade">
                        <input class="product-unit" type="text" maxlength="24" data-field="unit" value="${escapeHTML(item.unit)}" placeholder="Unidade" aria-label="Unidade">
                        <input class="product-price" type="number" min="0" step="0.01" data-field="unitPrice" value="${escapeHTML(item.unitPrice)}" placeholder="Preço" aria-label="Preço unitário">
                        <span class="product-total">${formatMoney(item.quantity * item.unitPrice)}</span>
                        <button class="delete-product" type="button" data-delete-product="${escapeHTML(item.id)}" aria-label="Excluir ${escapeHTML(item.name)}">×</button>
                    </div>
                `;
            }).join("")}
        </section>
    `).join("");

    byId("emptyProducts").hidden = matchingItems.length > 0;
}

function renderProductsKeepingFocus() {
    const activeElement = document.activeElement;
    const row = activeElement?.closest("[data-product-id]");
    const productId = row?.dataset.productId;
    const field = activeElement?.dataset.field;
    const selectionStart = typeof activeElement?.selectionStart === "number"
        ? activeElement.selectionStart
        : null;
    const selectionEnd = typeof activeElement?.selectionEnd === "number"
        ? activeElement.selectionEnd
        : null;

    renderProducts();

    if (!productId || !field) return;
    const nextRow = [...byId("productList").querySelectorAll("[data-product-id]")]
        .find(item => item.dataset.productId === productId);
    const nextElement = nextRow?.querySelector(`[data-field="${field}"]`);
    if (!nextElement) return;
    nextElement.focus({ preventScroll: true });
    if (selectionStart !== null && typeof nextElement.setSelectionRange === "function") {
        nextElement.setSelectionRange(selectionStart, selectionEnd);
    }
}

function renderDraft() {
    byId("fairName").value = draft.name;
    byId("fairBudget").value = draft.budget;
    byId("saveFairButton").disabled = false;
    byId("saveFairButton").textContent = "Finalizar e salvar feira";
    byId("fairName").closest(".fair-title-row").querySelector(".draft-badge").innerHTML =
        "<span></span> Rascunho";
    renderSummary();
    renderProducts();
}

function showAuth() {
    draft = null;
    byId("authView").hidden = false;
    byId("appView").hidden = true;
    byId("accountBar").hidden = true;
    byId("downloadApkButton").hidden = false;
    byId("confirmEmailForm").hidden = true;
    byId("twoFactorForm").hidden = true;
    byId("resetPasswordForm").hidden = true;
    byId("loginForm").hidden = false;
    byId("registerForm").hidden = true;
    showAuthTab("login");
}

function showAuthTab(tab) {
    const isLogin = tab === "login";
    byId("loginForm").hidden = !isLogin;
    byId("registerForm").hidden = isLogin;
    byId("confirmEmailForm").hidden = true;
    byId("twoFactorForm").hidden = true;
    byId("resetPasswordForm").hidden = true;
    byId("loginTab").classList.toggle("is-active", isLogin);
    byId("registerTab").classList.toggle("is-active", !isLogin);
    byId("loginTab").setAttribute("aria-selected", String(isLogin));
    byId("registerTab").setAttribute("aria-selected", String(!isLogin));
}

async function enterApplication(user) {
    byId("userGreeting").textContent = `Olá, ${user.name}`;
    byId("authView").hidden = true;
    byId("appView").hidden = false;
    byId("accountBar").hidden = false;
    byId("downloadApkButton").hidden = true;

    const result = await api("/api/categories");
    categories = result.categories;
    renderCategories();
    draft = makeDefaultDraft();
    draftSaved = false;
    renderDraft();
    switchHub("fair");
}

async function loadHistory() {
    const result = await api("/api/fairs");
    history = result.fairs;
    renderHistory();
}

function renderHistory() {
    byId("emptyHistory").hidden = history.length > 0;
    byId("historyList").innerHTML = history.map(fair => `
        <article class="history-card">
            <div class="history-title">
                <strong>${escapeHTML(fair.name)}</strong>
                <small>${formatDate(fair.createdAt)}</small>
            </div>
            <div class="history-metric"><span>Total estimado</span><strong>${formatMoney(fair.total)}</strong></div>
            <div class="history-metric"><span>Orçamento</span><strong>${formatMoney(fair.budget)}</strong></div>
            <div class="history-metric"><span>Produtos comprados</span><strong>${fair.purchasedCount}/${fair.productCount}</strong></div>
            <div class="history-actions">
                <button class="button button-secondary" type="button" data-open-fair="${escapeHTML(fair.id)}">Detalhes</button>
                <button class="button button-danger" type="button" data-delete-fair="${escapeHTML(fair.id)}">Excluir</button>
            </div>
        </article>
    `).join("");
}

function renderFairDetails(fair) {
    byId("fairDetails").hidden = false;
    byId("fairDetails").innerHTML = `
        <div class="details-header">
            <div>
                <h3>${escapeHTML(fair.name)}</h3>
                <p>${formatDate(fair.createdAt)} · Orçamento ${formatMoney(fair.budget)} · Total ${formatMoney(fair.total)}</p>
            </div>
            <button class="button button-quiet details-close" type="button">Fechar</button>
        </div>
        <div class="details-table-wrap">
            <table class="details-table">
                <thead><tr><th>Produto</th><th>Categoria</th><th>Quantidade</th><th>Preço unitário</th><th>Total</th><th>Estado</th></tr></thead>
                <tbody>${fair.items.map(item => `
                    <tr>
                        <td>${escapeHTML(item.name)}</td>
                        <td>${escapeHTML(item.category)}</td>
                        <td>${formatNumber(item.quantity)} ${escapeHTML(item.unit)}</td>
                        <td>${formatMoney(item.unitPrice)}</td>
                        <td>${formatMoney(item.totalPrice)}</td>
                        <td class="${item.purchased ? "purchased-mark" : "not-purchased-mark"}">${item.purchased ? "Comprado" : "Pendente"}</td>
                    </tr>
                `).join("") || '<tr><td colspan="6">Esta feira não tem produtos.</td></tr>'}</tbody>
            </table>
        </div>
    `;
    byId("fairDetails").querySelector(".details-close").addEventListener("click", () => {
        byId("fairDetails").hidden = true;
    });
}

async function loadComparisonOptions() {
    const result = await api("/api/fairs");
    history = result.fairs;
    renderHistory();
    const olderSelect = byId("olderFair");
    const newerSelect = byId("newerFair");
    const options = history.map(fair =>
        `<option value="${escapeHTML(fair.id)}">${escapeHTML(fair.name)} — ${formatDate(fair.createdAt)}</option>`
    ).join("");
    olderSelect.innerHTML = options;
    newerSelect.innerHTML = options;
    byId("emptyComparison").hidden = history.length >= 2;
    byId("compareButton").disabled = history.length < 2;
    byId("comparisonResult").innerHTML = "";

    if (history.length >= 2) {
        olderSelect.value = String(history[1].id);
        newerSelect.value = String(history[0].id);
    }
}

function statusLabel(status) {
    return {
        "more-expensive": "Mais caro",
        cheaper: "Mais barato",
        unchanged: "Sem alteração",
        new: "Novo",
        removed: "Saiu da lista",
        "unit-changed": "Unidade diferente"
    }[status] || status;
}

function renderComparison(result) {
    const percentage = result.totalPercentageChange;
    const percentageLabel = percentage === null
        ? "—"
        : `${percentage > 0 ? "+" : ""}${percentage.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
    const rows = result.products.map(product => {
        const difference = product.priceDifference;
        const differenceLabel = difference === null ? "—" : formatMoney(difference);
        const differenceClass = difference > 0 ? "price-up" : difference < 0 ? "price-down" : "";
        const previousQuantity = product.previous
            ? `${formatNumber(product.previous.quantity)} ${escapeHTML(product.previous.unit)}`
            : "—";
        const currentQuantity = product.current
            ? `${formatNumber(product.current.quantity)} ${escapeHTML(product.current.unit)}`
            : "—";
        const quantityDifference = product.quantityDifference === null
            ? "—"
            : `${product.quantityDifference > 0 ? "+" : ""}${formatNumber(product.quantityDifference)}`;
        const changeLabel = product.percentageChange === null
            ? "—"
            : `${product.percentageChange > 0 ? "+" : ""}${product.percentageChange.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
        const previousPrice = product.previous
            ? `${formatMoney(product.previous.unitPrice)} / ${escapeHTML(product.previous.unit)}`
            : "—";
        const currentPrice = product.current
            ? `${formatMoney(product.current.unitPrice)} / ${escapeHTML(product.current.unit)}`
            : "—";

        return `
            <tr>
                <td>${escapeHTML(product.name)}<br><span class="product-status status-${escapeHTML(product.status)}">${statusLabel(product.status)}</span></td>
                <td>${previousPrice}</td>
                <td>${currentPrice}</td>
                <td class="${differenceClass}">${differenceLabel}<br><small>${changeLabel}</small></td>
                <td>${previousQuantity}</td>
                <td>${currentQuantity}</td>
                <td>${quantityDifference}</td>
            </tr>
        `;
    }).join("");

    byId("comparisonResult").innerHTML = `
        <div class="compare-summary">
            <article class="compare-total-card"><span>${escapeHTML(result.older.name)}</span><strong>${formatMoney(result.older.total)}</strong></article>
            <article class="compare-total-card"><span>${escapeHTML(result.newer.name)}</span><strong>${formatMoney(result.newer.total)}</strong></article>
            <article class="compare-total-card"><span>Diferença total (${percentageLabel})</span><strong class="${result.totalDifference > 0 ? "price-up" : result.totalDifference < 0 ? "price-down" : ""}">${result.totalDifference > 0 ? "+" : ""}${formatMoney(result.totalDifference)}</strong></article>
        </div>
        <div class="compare-results">
            <div class="details-table-wrap">
                <table class="comparison-table">
                    <thead><tr><th>Produto</th><th>Preço unitário anterior</th><th>Preço unitário atual</th><th>Diferença / variação</th><th>Qtd. anterior</th><th>Qtd. atual</th><th>Dif. quantidade</th></tr></thead>
                    <tbody>${rows || '<tr><td colspan="7">Não há produtos para comparar.</td></tr>'}</tbody>
                </table>
            </div>
        </div>
    `;
}

async function confirmEmail(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
        await api("/api/auth/confirm-email", { method: "POST", body: JSON.stringify(data) });
        showToast("E-mail confirmado. Entre na sua conta.");
        byId("confirmEmailForm").hidden = true;
        showAuthTab("login");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function resendConfirmation() {
    try {
        await api("/api/auth/resend-confirmation", {
            method: "POST",
            body: JSON.stringify({ email: byId("confirmEmail").value })
        });
        showToast("Se a conta existir, um novo código será enviado.");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function verifyTwoFactor(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
        const result = await api("/api/auth/2fa/verify", { method: "POST", body: JSON.stringify(data) });
        await enterApplication(result.user);
        showToast("Você entrou na sua conta.");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function resetPassword(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
        await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify(data) });
        byId("resetPasswordForm").hidden = true;
        showAuthTab("login");
        showToast("Se a conta existir, enviaremos instruções por e-mail.");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function handleLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
        const data = Object.fromEntries(new FormData(form));
        const result = await api("/api/auth/login", { method: "POST", body: JSON.stringify(data) });
        if (result.requiresTwoFactor) {
            byId("loginForm").hidden = true;
            byId("twoFactorForm").hidden = false;
            byId("twoFactorChallenge").value = result.challengeId;
            byId("twoFactorMessage").textContent =
                result.method === "email"
                    ? "Digite o código enviado para seu e-mail."
                    : "Digite o código do seu aplicativo autenticador.";
            byId("twoFactorCode").focus();
            return;
        }
        if (result.requiresEmailConfirmation) {
            byId("confirmEmail").value = data.email;
            byId("loginForm").hidden = true;
            byId("confirmEmailForm").hidden = false;
            return;
        }
        await enterApplication(result.user);
        showToast("Você entrou na sua conta.");
    } catch (error) {
        if (error.status === 403) {
            const data = Object.fromEntries(new FormData(form));
            byId("confirmEmail").value = data.email;
            byId("loginForm").hidden = true;
            byId("confirmEmailForm").hidden = false;
            showToast("Confirme seu e-mail antes de entrar.");
            return;
        }
        showToast(error.message, true);
    } finally {
        submit.disabled = false;
    }
}

async function handleRegister(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (data.password !== data.passwordConfirm) {
        showToast("As senhas não coincidem.", true);
        return;
    }
    if (new TextEncoder().encode(data.password).length < 8) {
        showToast("A senha deve ter pelo menos 8 caracteres.", true);
        return;
    }
    delete data.passwordConfirm;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
        const result = await api("/api/auth/register", { method: "POST", body: JSON.stringify(data) });
        if (result.requiresEmailConfirmation) {
            byId("confirmEmail").value = result.email;
            byId("registerForm").hidden = true;
            byId("confirmEmailForm").hidden = false;
            showToast("Conta criada. Confirme o código enviado ao seu e-mail.");
            return;
        }
        await enterApplication(result.user);
    } catch (error) {
        showToast(error.message, true);
    } finally {
        submit.disabled = false;
    }
}

async function saveFair() {
    if (draftSaved) return;
    const button = byId("saveFairButton");
    button.disabled = true;
    button.textContent = "Salvando...";
    try {
        const body = {
            name: draft.name.trim(),
            budget: Number(draft.budget),
            items: draft.items.map(item => ({
                name: item.name.trim(),
                category: item.category,
                quantity: Number(item.quantity),
                unit: item.unit.trim(),
                unitPrice: Number(item.unitPrice),
                purchased: Boolean(item.purchased)
            }))
        };
        if (!body.name) throw new Error("Dê um nome para esta feira antes de salvá-la.");
        await api("/api/fairs", { method: "POST", body: JSON.stringify(body) });
        draftSaved = true;
        button.textContent = "Feira salva";
        byId("fairName").closest(".fair-title-row").querySelector(".draft-badge").innerHTML =
            "<span></span> Salva no histórico";
        showToast("Feira salva no seu histórico.");
        loadHistory().catch(error => showToast(error.message, true));
    } catch (error) {
        showToast(error.message, true);
        button.textContent = "Finalizar e salvar feira";
    } finally {
        button.disabled = draftSaved;
    }
}

async function createCategory(event) {
    event.preventDefault();
    const input = byId("categoryName");
    const name = input.value.trim();
    if (!name) return;
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
        const result = await api("/api/categories", {
            method: "POST",
            body: JSON.stringify({ name })
        });
        categories.push(result.category);
        categories.sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
        input.value = "";
        renderCategories();
        renderProducts();
        showToast("Categoria adicionada.");
    } catch (error) {
        showToast(error.message, true);
    } finally {
        button.disabled = false;
    }
}

async function deleteCategory(categoryId) {
    const category = categories.find(item => String(item.id) === String(categoryId));
    if (!category || !confirm(`Excluir a categoria "${category.name}"? Os produtos e feiras já salvas serão mantidos.`)) return;
    try {
        await api(`/api/categories/${encodeURIComponent(categoryId)}`, { method: "DELETE" });
        categories = categories.filter(item => String(item.id) !== String(categoryId));
        renderCategories();
        renderProducts();
        showToast("Categoria excluída.");
    } catch (error) {
        showToast(error.message, true);
    }
}

function startNewFair() {
    if (!confirm("Começar uma nova feira? O rascunho atual não será salvo; as feiras já salvas continuam no histórico.")) return;
    draft = makeDefaultDraft();
    draftSaved = false;
    byId("productSearch").value = "";
    renderDraft();
    showToast("Nova feira pronta para organizar.");
    switchHub("fair");
}

async function showFairDetails(fairId) {
    try {
        const result = await api(`/api/fairs/${encodeURIComponent(fairId)}`);
        renderFairDetails(result.fair);
        byId("fairDetails").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
        showToast(error.message, true);
    }
}

async function deleteFair(fairId) {
    const fair = history.find(item => String(item.id) === String(fairId));
    if (!fair || !confirm(`Excluir a feira "${fair.name}" do histórico? Esta ação não pode ser desfeita.`)) return;
    try {
        await api(`/api/fairs/${encodeURIComponent(fairId)}`, { method: "DELETE" });
        byId("fairDetails").hidden = true;
        await loadHistory();
        showToast("Feira excluída do histórico.");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function runComparison() {
    const older = byId("olderFair").value;
    const newer = byId("newerFair").value;
    if (!older || !newer || older === newer) {
        showToast("Escolha duas feiras diferentes para comparar.", true);
        return;
    }
    const button = byId("compareButton");
    button.disabled = true;
    try {
        const result = await api(`/api/compare/${encodeURIComponent(older)}/${encodeURIComponent(newer)}`);
        renderComparison(result);
    } catch (error) {
        showToast(error.message, true);
    } finally {
        button.disabled = false;
    }
}

function addProduct(event) {
    event.preventDefault();
    const name = byId("productName").value.trim();
    const category = byId("productCategory").value;
    const quantity = Number(byId("productQuantity").value);
    const unit = byId("productUnit").value.trim();
    const unitPrice = Number(byId("productPrice").value);

    if (!name || !category || !unit || !Number.isFinite(quantity) || quantity < 0 ||
        !Number.isFinite(unitPrice) || unitPrice < 0) {
        showToast("Confira os dados do produto.", true);
        return;
    }

    draft.items.push({
        id: `draft-${localProductId++}`,
        name,
        category,
        quantity,
        unit,
        unitPrice,
        purchased: false
    });
    markDraftChanged();
    event.currentTarget.reset();
    byId("productQuantity").value = "1";
    byId("productUnit").value = "unidade";
    byId("productPrice").value = "0";
    renderProducts();
    renderSummary();
    showToast("Produto adicionado à lista.");
}

function updateProduct(event) {
    const target = event.target;
    const productRow = target.closest("[data-product-id]");
    if (!productRow || !target.dataset.field) return;

    const product = draft.items.find(item => String(item.id) === productRow.dataset.productId);
    if (!product) return;
    const field = target.dataset.field;
    if (field === "purchased") product.purchased = target.checked;
    else if (field === "quantity" || field === "unitPrice") {
        const value = Number(target.value);
        if (!Number.isFinite(value) || value < 0) {
            showToast("Use um valor maior ou igual a zero.", true);
            renderProducts();
            return;
        }
        product[field] = value;
    } else {
        const value = target.value.trim();
        if (field === "name" && !value) {
            showToast("O nome do produto não pode ficar vazio.", true);
            renderProducts();
            return;
        }
        if (field === "unit" && !value) {
            showToast("Informe a unidade do produto.", true);
            renderProducts();
            return;
        }
        product[field] = value;
    }

    markDraftChanged();
    setTimeout(renderProductsKeepingFocus, 0);
    renderSummary();
}

function deleteDraftProduct(productId) {
    const index = draft.items.findIndex(item => String(item.id) === String(productId));
    if (index < 0) return;
    draft.items.splice(index, 1);
    markDraftChanged();
    renderProducts();
    renderSummary();
}

async function logout() {
    try {
        await api("/api/auth/logout", { method: "POST", body: "{}" });
    } catch (error) {
        showToast(error.message, true);
        return;
    }
    showAuth();
}

byId("loginTab").addEventListener("click", () => showAuthTab("login"));
byId("registerTab").addEventListener("click", () => showAuthTab("register"));
byId("loginForm").addEventListener("submit", handleLogin);
byId("registerForm").addEventListener("submit", handleRegister);
byId("confirmEmailForm").addEventListener("submit", confirmEmail);
byId("resendConfirmationButton").addEventListener("click", resendConfirmation);
byId("twoFactorForm").addEventListener("submit", verifyTwoFactor);
byId("resetPasswordForm").addEventListener("submit", resetPassword);
byId("forgotPasswordButton").addEventListener("click", () => {
    byId("loginForm").hidden = true;
    byId("resetPasswordForm").hidden = false;
    byId("resetEmail").value = byId("loginEmail").value;
});
byId("useRecoveryButton").addEventListener("click", async () => {
    const email = byId("loginEmail").value || window.prompt("Informe seu e-mail:");
    const password = window.prompt("Confirme sua senha:");
    if (!email || !password) return;
    try {
        const result = await api("/api/auth/login/recovery", {
            method: "POST",
            body: JSON.stringify({ email, password })
        });
        byId("twoFactorChallenge").value = result.challengeId;
        byId("twoFactorMessage").textContent = "Digite um código de recuperação.";
    } catch (error) {
        showToast(error.message, true);
    }
});
byId("securityButton").addEventListener("click", openSecurity);
byId("setupTotpButton").addEventListener("click", setupTotp);
byId("confirmTotpButton").addEventListener("click", confirmTotp);
byId("enableEmail2faButton").addEventListener("click", enableEmail2fa);
byId("disable2faButton").addEventListener("click", disable2fa);
byId("generateRecoveryButton").addEventListener("click", generateRecoveryCodes);
byId("revokeOthersButton").addEventListener("click", async () => {
    try {
        await api("/api/auth/sessions/revoke-others", { method: "POST", body: "{}" });
        showToast("Outras sessões encerradas.");
        openSecurity();
    } catch (error) {
        showToast(error.message, true);
    }
});
byId("sessionList").addEventListener("click", async event => {
    const button = event.target.closest("[data-revoke-session]");
    if (!button) return;
    try {
        await api(`/api/auth/sessions/${button.dataset.revokeSession}`, { method: "DELETE" });
        openSecurity();
    } catch (error) {
        showToast(error.message, true);
    }
});
byId("logoutButton").addEventListener("click", logout);
byId("downloadApkButton").addEventListener("click", event => {
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        event.preventDefault();
        showToast("O APK do Feira em Dia pode ser instalado somente em celulares Android.", true);
    }
});
byId("themeToggle").addEventListener("click", () => {
    const current = resolveTheme(document.documentElement.dataset.themePreference || "auto");
    applyTheme(current === "dark" ? "light" : "dark");
});
byId("themePreference").addEventListener("change", event => {
    applyTheme(event.target.value);
});
themeMedia.addEventListener("change", () => {
    if ((document.documentElement.dataset.themePreference || "auto") === "auto") {
        applyTheme("auto", false);
    }
});
document.querySelectorAll(".hub-tab").forEach(button =>
    button.addEventListener("click", () => switchHub(button.dataset.hub))
);
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/service-worker.js").catch(error => {
            console.error("Não foi possível registrar o service worker:", error);
        });
    });
}
byId("productForm").addEventListener("submit", addProduct);
byId("categoryForm").addEventListener("submit", createCategory);
byId("categoryList").addEventListener("click", event => {
    const button = event.target.closest("[data-delete-category]");
    if (button) deleteCategory(button.dataset.deleteCategory);
});
byId("productList").addEventListener("change", updateProduct);
byId("productList").addEventListener("click", event => {
    const button = event.target.closest("[data-delete-product]");
    if (button) deleteDraftProduct(button.dataset.deleteProduct);
});
byId("productSearch").addEventListener("input", renderProducts);
byId("fairName").addEventListener("input", event => {
    if (!draft) return;
    draft.name = event.target.value;
    markDraftChanged();
});
byId("fairBudget").addEventListener("input", event => {
    if (!draft) return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value) || value < 0) return;
    draft.budget = value;
    markDraftChanged();
    renderSummary();
});
byId("newFairButton").addEventListener("click", startNewFair);
byId("saveFairButton").addEventListener("click", saveFair);
byId("historyList").addEventListener("click", event => {
    const detailsButton = event.target.closest("[data-open-fair]");
    const deleteButton = event.target.closest("[data-delete-fair]");
    if (detailsButton) showFairDetails(detailsButton.dataset.openFair);
    if (deleteButton) deleteFair(deleteButton.dataset.deleteFair);
});
byId("compareButton").addEventListener("click", runComparison);

async function openSecurity() {
    document.querySelectorAll(".hub-panel").forEach(panel => panel.hidden = true);
    byId("securityHub").hidden = false;
    try {
        const status = await api("/api/auth/2fa/status");
        byId("twoFactorStatus").textContent =
            status.totp_enabled ? "Aplicativo autenticador ativado."
            : status.email_2fa_enabled ? "E-mail ativado como segundo fator."
            : "Nenhum segundo fator ativado.";
        const result = await api("/api/auth/sessions");
        byId("sessionList").innerHTML = result.sessions.map(session =>
            `<article class="category-chip">${escapeHtml(session.user_agent || "Dispositivo desconhecido")} · último acesso ${new Date(session.last_seen_at).toLocaleString("pt-BR")}
             <button type="button" data-revoke-session="${session.id}">Encerrar</button></article>`
        ).join("") || "Nenhuma sessão ativa.";
    } catch (error) {
        showToast(error.message, true);
    }
}

async function setupTotp() {
    try {
        const result = await api("/api/auth/2fa/totp/setup", { method: "POST", body: "{}" });
        byId("totpSecret").textContent = result.secret;
        byId("totpQr").src = result.qrCode;
        byId("totpSetup").hidden = false;
    } catch (error) {
        showToast(error.message, true);
    }
}

async function confirmTotp() {
    const secret = byId("totpSecret").textContent;
    const code = byId("totpVerifyCode").value;
    try {
        await api("/api/auth/2fa/totp/enable", {
            method: "POST",
            body: JSON.stringify({ secret, code })
        });
        byId("totpSetup").hidden = true;
        showToast("Aplicativo autenticador ativado.");
        openSecurity();
    } catch (error) {
        showToast(error.message, true);
    }
}

async function enableEmail2fa() {
    const password = window.prompt("Confirme sua senha:");
    if (!password) return;
    try {
        await api("/api/auth/2fa/email/enable", { method: "POST", body: JSON.stringify({ password }) });
        showToast("Segundo fator por e-mail ativado.");
        openSecurity();
    } catch (error) {
        showToast(error.message, true);
    }
}

async function disable2fa() {
    const password = window.prompt("Confirme sua senha para desativar o 2FA:");
    if (!password) return;
    try {
        await api("/api/auth/2fa/disable", { method: "POST", body: JSON.stringify({ password }) });
        showToast("2FA desativado.");
        openSecurity();
    } catch (error) {
        showToast(error.message, true);
    }
}

async function generateRecoveryCodes() {
    const password = window.prompt("Confirme sua senha:");
    if (!password) return;
    try {
        const result = await api("/api/auth/recovery-codes", {
            method: "POST",
            body: JSON.stringify({ password })
        });
        byId("recoveryCodes").textContent = result.codes.join("\n");
        byId("recoveryCodes").hidden = false;
        showToast("Guarde estes códigos; eles não serão exibidos novamente.");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function initialize() {
    if (new URLSearchParams(location.search).get("passwordChanged") === "1") {
        showToast("Senha alterada com sucesso. Entre novamente.");
    }
    try {
        const result = await api("/api/auth/me");
        await enterApplication(result.user);
    } catch (error) {
        showAuth();
        if (!(error instanceof ApiError && error.status === 401)) {
            showToast(error.message, true);
        }
    }
}

applyTheme(localStorage.getItem(themeKey) || "auto", false);
initialize();
