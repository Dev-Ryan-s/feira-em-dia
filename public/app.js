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
const isAndroidWebView = /Android/i.test(navigator.userAgent) && /;\s*wv\)/i.test(navigator.userAgent);
const offlineCategoryNames = [
    "Mercearia", "Carnes bovinas", "Ovos", "Linguiça",
    "Hortifruti", "Café da manhã", "Limpeza", "Higiene"
];
let categories = [];
let history = [];
let draft = null;
let draftSaved = false;
let toastTimer;
let localProductId = 0;
let mobileStore = null;
let offlineMode = false;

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

function createMobileStore() {
    return {
        version: 1,
        activeUser: null,
        userMode: null,
        sessionActive: false,
        cloudUserId: null,
        pendingLogout: false,
        syncRequired: false,
        cacheComplete: false,
        draftHasChanges: false,
        draftOwnerId: null,
        categories: offlineCategoryNames.map((name, index) => ({
            id: `offline-category-${index + 1}`,
            name
        })),
        fairs: [],
        draft: null,
        pendingCategoryDeletes: [],
        pendingFairDeletes: []
    };
}

function loadMobileStore() {
    const stored = localStorage.getItem("feira-mobile-data-v1");
    if (!stored) return createMobileStore();

    let parsed;
    try {
        parsed = JSON.parse(stored);
    } catch (error) {
        console.error("Os dados locais do aplicativo estao corrompidos.", error);
        throw new Error("Não foi possível ler os dados salvos neste aparelho.");
    }
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.categories) ||
        !Array.isArray(parsed.fairs) || !Array.isArray(parsed.pendingCategoryDeletes) ||
        !Array.isArray(parsed.pendingFairDeletes)) {
        throw new Error("Os dados locais do aplicativo têm um formato não reconhecido.");
    }
    parsed.draftHasChanges = Boolean(parsed.draftHasChanges);
    parsed.draftOwnerId = parsed.draftOwnerId || null;
    return parsed;
}

function persistMobileStore() {
    if (!isAndroidWebView || !mobileStore) return;
    try {
        localStorage.setItem("feira-mobile-data-v1", JSON.stringify(mobileStore));
    } catch (error) {
        console.error("Falha ao salvar os dados locais do aplicativo.", error);
        throw new Error("Não foi possível salvar os dados neste aparelho. Libere espaço e tente novamente.");
    }
}

function newClientId() {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    if (typeof crypto.getRandomValues !== "function") {
        throw new Error("Este aparelho não oferece geração segura de identificadores.");
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizeLocalName(value) {
    return String(value).normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .toLocaleLowerCase("pt-BR");
}

function normalizeStoredFair(fair, existing = null) {
    const items = Array.isArray(fair.items)
        ? fair.items.map(item => ({
            ...item,
            quantity: Number(item.quantity),
            unitPrice: Number(item.unitPrice ?? item.unit_price),
            totalPrice: Number(item.totalPrice ?? Number(item.quantity) * Number(item.unitPrice ?? item.unit_price)),
            purchased: Boolean(item.purchased)
        }))
        : existing?.items || [];
    const total = items.length
        ? items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)
        : Number(fair.total ?? existing?.total ?? 0);
    const purchasedTotal = items.length
        ? items.filter(item => item.purchased).reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)
        : Number(fair.purchasedTotal ?? existing?.purchasedTotal ?? 0);
    return {
        ...existing,
        ...fair,
        budget: Number(fair.budget ?? existing?.budget ?? 0),
        createdAt: fair.createdAt || existing?.createdAt || new Date().toISOString(),
        total,
        purchasedTotal,
        productCount: items.length || Number(fair.productCount ?? existing?.productCount ?? 0),
        purchasedCount: items.length
            ? items.filter(item => item.purchased).length
            : Number(fair.purchasedCount ?? existing?.purchasedCount ?? 0),
        items,
        clientId: fair.clientId || existing?.clientId || null
    };
}

function upsertMobileFair(fair) {
    const existingIndex = mobileStore.fairs.findIndex(item =>
        String(item.id) === String(fair.id) ||
        (fair.clientId && item.clientId === fair.clientId)
    );
    const existing = existingIndex >= 0 ? mobileStore.fairs[existingIndex] : null;
    const saved = normalizeStoredFair(fair, existing);
    if (existingIndex >= 0) mobileStore.fairs.splice(existingIndex, 1, saved);
    else mobileStore.fairs.push(saved);
    return saved;
}

function hasPendingLocalData() {
    return Boolean(mobileStore && (
        mobileStore.syncRequired ||
        mobileStore.draftHasChanges ||
        mobileStore.categories.some(category => String(category.id).startsWith("offline-category-")) ||
        mobileStore.fairs.some(fair => String(fair.id).startsWith("offline-fair-"))
    ));
}

function cacheRemoteResponse(url, options, result) {
    if (!isAndroidWebView || !mobileStore) return;
    const path = new URL(url, location.origin).pathname;
    const method = (options.method || "GET").toUpperCase();

    if ((path === "/api/auth/me" || path === "/api/auth/login") && result?.user) {
        mobileStore.pendingLogout = false;
        mobileStore.activeUser = result.user;
        mobileStore.userMode = "cloud";
        const accountId = String(result.user.id);
        if (!mobileStore.cloudUserId || mobileStore.cloudUserId === accountId || !hasPendingLocalData()) {
            mobileStore.cloudUserId = accountId;
        }
        mobileStore.sessionActive = true;
    } else if (path === "/api/auth/logout" && method === "POST") {
        mobileStore.pendingLogout = false;
        mobileStore.activeUser = null;
        mobileStore.sessionActive = false;
        mobileStore.userMode = null;
    } else if (path === "/api/categories" && method === "GET" && Array.isArray(result?.categories)) {
        const localCategories = mobileStore.categories.filter(category =>
            String(category.id).startsWith("offline-category-") &&
            !result.categories.some(remote => normalizeLocalName(remote.name) === normalizeLocalName(category.name))
        );
        mobileStore.categories = [...result.categories, ...localCategories];
    } else if (path === "/api/categories" && method === "POST" && result?.category) {
        const index = mobileStore.categories.findIndex(category =>
            normalizeLocalName(category.name) === normalizeLocalName(result.category.name)
        );
        if (index >= 0) mobileStore.categories.splice(index, 1, result.category);
        else mobileStore.categories.push(result.category);
    } else if (/^\/api\/categories\/[^/]+$/.test(path) && method === "DELETE") {
        const id = decodeURIComponent(path.split("/").pop());
        mobileStore.categories = mobileStore.categories.filter(category => String(category.id) !== id);
    } else if (path === "/api/fairs" && method === "GET" && Array.isArray(result?.fairs)) {
        const localFairs = mobileStore.fairs.filter(fair => String(fair.id).startsWith("offline-fair-"));
        mobileStore.fairs = result.fairs.map(fair => upsertMobileFair(fair));
        for (const localFair of localFairs) {
            if (!mobileStore.fairs.some(fair => fair.clientId === localFair.clientId)) {
                mobileStore.fairs.push(localFair);
            }
        }
    } else if (path === "/api/fairs" && method === "POST" && result?.fair) {
        const body = options.body ? JSON.parse(options.body) : {};
        upsertMobileFair({ ...result.fair, clientId: body.clientId || null });
    } else if (/^\/api\/fairs\/[^/]+$/.test(path) && method === "GET" && result?.fair) {
        upsertMobileFair(result.fair);
    } else if (/^\/api\/fairs\/[^/]+$/.test(path) && method === "DELETE") {
        const id = decodeURIComponent(path.split("/").pop());
        mobileStore.fairs = mobileStore.fairs.filter(fair => String(fair.id) !== id);
    }
    persistMobileStore();
}

async function remoteApi(url, options = {}) {
    const request = { ...options, credentials: "same-origin" };
    if (request.body !== undefined) {
        request.headers = { ...request.headers, "Content-Type": "application/json" };
    }

    const response = await fetch(url, request);
    if (response.status === 204) {
        if (!response.ok) throw new ApiError("Não foi possível concluir a solicitação.", response.status);
        cacheRemoteResponse(url, request, null);
        return null;
    }

    const contentType = response.headers.get("content-type") || "";
    const result = contentType.includes("application/json") ? await response.json() : null;
    if (!response.ok) {
        throw new ApiError(result?.error || "O servidor não conseguiu concluir a solicitação.", response.status);
    }
    cacheRemoteResponse(url, request, result);
    return result;
}

async function api(url, options = {}) {
    const requiresNetwork = /^\/api\/auth\/(login|register|confirm-email|resend-confirmation|forgot-password|reset-password)/.test(url);
    if (isAndroidWebView && offlineMode && !requiresNetwork) {
        return localApi(url, options);
    }

    try {
        const result = await remoteApi(url, options);
        if (isAndroidWebView && requiresNetwork) {
            offlineMode = false;
            updateConnectionUI();
        }
        return result;
    } catch (error) {
        if (!isAndroidWebView || !(error instanceof TypeError)) throw error;
        offlineMode = true;
        updateConnectionUI();
        return localApi(url, options);
    }
}

function markMobileDataChanged() {
    if (!isAndroidWebView || !mobileStore) return;
    mobileStore.syncRequired = true;
    persistMobileStore();
}

function localFairSummary(fair) {
    const saved = normalizeStoredFair(fair);
    return {
        id: saved.id,
        name: saved.name,
        budget: saved.budget,
        createdAt: saved.createdAt,
        total: saved.total,
        purchasedTotal: saved.purchasedTotal,
        productCount: saved.productCount,
        purchasedCount: saved.purchasedCount
    };
}

function compareLocalItems(olderItems, newerItems) {
    const groupItems = items => {
        const groups = new Map();
        for (const item of items) {
            const key = normalizeLocalName(item.name);
            const group = groups.get(key) || [];
            group.push(item);
            groups.set(key, group);
        }
        return groups;
    };
    const olderGroups = groupItems(olderItems);
    const newerGroups = groupItems(newerItems);
    const keys = new Set([...olderGroups.keys(), ...newerGroups.keys()]);
    const products = [];

    for (const key of keys) {
        const before = olderGroups.get(key) || [];
        const after = newerGroups.get(key) || [];
        for (let index = 0; index < Math.max(before.length, after.length); index += 1) {
            const previous = before[index];
            const current = after[index];
            const previousPrice = previous ? Number(previous.unitPrice) : null;
            const currentPrice = current ? Number(current.unitPrice) : null;
            const sameUnit = previous && current &&
                normalizeLocalName(previous.unit) === normalizeLocalName(current.unit);
            const priceDifference = sameUnit ? currentPrice - previousPrice : null;
            products.push({
                name: current?.name || previous.name,
                previous: previous ? {
                    unitPrice: previousPrice,
                    quantity: Number(previous.quantity),
                    unit: previous.unit,
                    category: previous.category
                } : null,
                current: current ? {
                    unitPrice: currentPrice,
                    quantity: Number(current.quantity),
                    unit: current.unit,
                    category: current.category
                } : null,
                priceDifference,
                percentageChange: sameUnit && previousPrice !== 0 ? priceDifference / previousPrice * 100 : null,
                quantityDifference: sameUnit ? Number(current.quantity) - Number(previous.quantity) : null,
                status: !previous ? "new"
                    : !current ? "removed"
                        : !sameUnit ? "unit-changed"
                            : priceDifference > 0 ? "more-expensive"
                                : priceDifference < 0 ? "cheaper" : "unchanged"
            });
        }
    }
    return products;
}

function validateLocalFair(body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) {
        return "O nome da feira é obrigatório (até 120 caracteres).";
    }
    if (typeof body.budget !== "number" || !Number.isFinite(body.budget) || body.budget < 0) {
        return "O orçamento deve ser um número maior ou igual a zero.";
    }
    if (!Array.isArray(body.items) || body.items.length > 500) {
        return "A lista deve conter no máximo 500 produtos.";
    }
    for (const [index, item] of body.items.entries()) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            return `O produto ${index + 1} é inválido.`;
        }
        if (typeof item.name !== "string" || !item.name.trim() || item.name.trim().length > 120) {
            return `Informe um nome válido para o produto ${index + 1}.`;
        }
        if (typeof item.category !== "string" || !item.category.trim() || item.category.trim().length > 80) {
            return `Informe uma categoria válida para o produto ${index + 1}.`;
        }
        if (typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || item.quantity < 0) {
            return `A quantidade do produto ${index + 1} é inválida.`;
        }
        if (typeof item.unit !== "string" || !item.unit.trim() || item.unit.trim().length > 24) {
            return `Informe uma unidade válida para o produto ${index + 1}.`;
        }
        if (typeof item.unitPrice !== "number" || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
            return `O preço unitário do produto ${index + 1} é inválido.`;
        }
        if (typeof item.purchased !== "boolean") {
            return `O estado de compra do produto ${index + 1} é inválido.`;
        }
    }
    return null;
}

async function localApi(url, options = {}) {
    if (!mobileStore) throw new ApiError("O armazenamento local do aplicativo não foi carregado.", 503);
    const parsedUrl = new URL(url, location.origin);
    const path = parsedUrl.pathname;
    const method = (options.method || "GET").toUpperCase();
    let body = {};
    if (options.body) {
        try {
            body = JSON.parse(options.body);
        } catch {
            throw new ApiError("A solicitação local está malformada.", 400);
        }
    }

    if (path === "/api/auth/me" && method === "GET") {
        if (mobileStore.sessionActive && mobileStore.activeUser) return { user: mobileStore.activeUser };
        throw new ApiError("Entre na sua conta ou continue no modo offline.", 401);
    }
    if (path === "/api/auth/logout" && method === "POST") {
        mobileStore.pendingLogout = mobileStore.userMode === "cloud";
        mobileStore.activeUser = null;
        mobileStore.sessionActive = false;
        mobileStore.userMode = null;
        persistMobileStore();
        return null;
    }
    if (path === "/api/auth/sessions" && method === "GET") return { sessions: [] };
    if (path === "/api/auth/sessions/revoke-others" && method === "POST") return { revoked: true };
    if (/^\/api\/auth\/sessions\/[^/]+$/.test(path) && method === "DELETE") return null;

    if (path === "/api/categories" && method === "GET") {
        return { categories: mobileStore.categories.slice().sort((left, right) => left.name.localeCompare(right.name, "pt-BR")) };
    }
    if (path === "/api/categories" && method === "POST") {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 80) throw new ApiError("Informe uma categoria com até 80 caracteres.", 400);
        if (mobileStore.categories.some(category => normalizeLocalName(category.name) === normalizeLocalName(name))) {
            throw new ApiError("Esta categoria já existe.", 409);
        }
        mobileStore.pendingCategoryDeletes = mobileStore.pendingCategoryDeletes.filter(id =>
            id !== `name:${normalizeLocalName(name)}`
        );
        const category = { id: `offline-category-${newClientId()}`, name };
        mobileStore.categories.push(category);
        mobileStore.categories.sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
        markMobileDataChanged();
        return { category };
    }
    if (/^\/api\/categories\/[^/]+$/.test(path) && method === "DELETE") {
        const id = decodeURIComponent(path.split("/").pop());
        const category = mobileStore.categories.find(item => String(item.id) === id);
        if (!category) throw new ApiError("Categoria não encontrada.", 404);
        if (!String(category.id).startsWith("offline-category-")) {
            mobileStore.pendingCategoryDeletes.push(String(category.id));
        } else if (/^offline-category-\d+$/.test(String(category.id))) {
            mobileStore.pendingCategoryDeletes.push(`name:${normalizeLocalName(category.name)}`);
        }
        mobileStore.categories = mobileStore.categories.filter(item => String(item.id) !== id);
        markMobileDataChanged();
        return null;
    }

    if (path === "/api/fairs" && method === "GET") {
        return { fairs: mobileStore.fairs.slice().sort((left, right) =>
            new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
        ).map(localFairSummary) };
    }
    if (path === "/api/fairs" && method === "POST") {
        const validationError = validateLocalFair(body);
        if (validationError) throw new ApiError(validationError, 400);
        if (typeof body.clientId !== "string" ||
            !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.clientId)) {
            throw new ApiError("O identificador local da feira é inválido.", 400);
        }
        const duplicate = mobileStore.fairs.find(fair => fair.clientId === body.clientId);
        if (duplicate) return { fair: duplicate };
        const now = new Date().toISOString();
        const fair = normalizeStoredFair({
            id: `offline-fair-${body.clientId}`,
            clientId: body.clientId,
            name: body.name.trim(),
            budget: body.budget,
            createdAt: now,
            items: body.items.map(item => ({
                ...item,
                name: item.name.trim().replace(/\s+/g, " "),
                category: item.category.trim(),
                unit: item.unit.trim()
            }))
        });
        mobileStore.fairs.push(fair);
        markMobileDataChanged();
        return { fair };
    }
    if (/^\/api\/fairs\/[^/]+$/.test(path) && method === "GET") {
        const id = decodeURIComponent(path.split("/").pop());
        const fair = mobileStore.fairs.find(item => String(item.id) === id);
        if (!fair) throw new ApiError("Feira não encontrada neste aparelho.", 404);
        return { fair };
    }
    if (/^\/api\/fairs\/[^/]+$/.test(path) && method === "DELETE") {
        const id = decodeURIComponent(path.split("/").pop());
        const fair = mobileStore.fairs.find(item => String(item.id) === id);
        if (!fair) throw new ApiError("Feira não encontrada neste aparelho.", 404);
        if (!String(fair.id).startsWith("offline-fair-")) {
            mobileStore.pendingFairDeletes.push(String(fair.id));
        }
        mobileStore.fairs = mobileStore.fairs.filter(item => String(item.id) !== id);
        markMobileDataChanged();
        return null;
    }
    const comparisonMatch = path.match(/^\/api\/compare\/([^/]+)\/([^/]+)$/);
    if (comparisonMatch && method === "GET") {
        const older = mobileStore.fairs.find(item => String(item.id) === decodeURIComponent(comparisonMatch[1]));
        const newer = mobileStore.fairs.find(item => String(item.id) === decodeURIComponent(comparisonMatch[2]));
        if (!older || !newer || older.id === newer.id) {
            throw new ApiError("Selecione duas feiras diferentes que estejam salvas neste aparelho.", 404);
        }
        const olderTotal = localFairSummary(older).total;
        const newerTotal = localFairSummary(newer).total;
        const totalDifference = newerTotal - olderTotal;
        return {
            older: { id: older.id, name: older.name, createdAt: older.createdAt, total: olderTotal },
            newer: { id: newer.id, name: newer.name, createdAt: newer.createdAt, total: newerTotal },
            totalDifference,
            totalPercentageChange: olderTotal ? totalDifference / olderTotal * 100 : null,
            products: compareLocalItems(older.items, newer.items)
        };
    }
    throw new ApiError("Esta função precisa de internet ou de uma conta conectada.", 503);
}

function updateConnectionUI() {
    if (!isAndroidWebView || !byId("connectionStatus")) return;
    const status = byId("connectionStatus");
    const syncButton = byId("syncAccountButton");
    const localOnly = offlineMode && mobileStore?.userMode === "local";
    status.hidden = !offlineMode;
    status.textContent = localOnly
        ? "Offline · somente neste aparelho"
        : mobileStore?.syncRequired
            ? "Offline · sincronização pendente"
            : "Offline · dados salvos neste aparelho";
    syncButton.hidden = !offlineMode;
    syncButton.textContent = mobileStore?.userMode === "cloud" ? "Sincronizar" : "Conectar conta";
    byId("securityButton").hidden = offlineMode;
}

async function syncOfflineDataToAccount(user) {
    if (!isAndroidWebView || !mobileStore || !user?.id) return;
    const accountId = String(user.id);
    const draftOwnerId = mobileStore.draftOwnerId;
    if (mobileStore.draftHasChanges && draftOwnerId &&
        draftOwnerId !== "offline-local" && draftOwnerId !== accountId) {
        throw new ApiError("O rascunho offline pertence a outra conta. Entre nessa conta antes de sincronizar.", 409);
    }
    if (mobileStore.cloudUserId && mobileStore.cloudUserId !== accountId) {
        if (hasPendingLocalData()) {
            throw new ApiError("Há dados offline associados à conta anterior. Entre nessa conta para sincronizá-los antes de trocar.", 409);
        }
        mobileStore = createMobileStore();
    }

    offlineMode = false;
    try {
        let remoteCategories = (await remoteApi("/api/categories")).categories;
        for (const category of mobileStore.categories) {
            if (!String(category.id).startsWith("offline-category-")) continue;
            let existing = remoteCategories.find(remote =>
                normalizeLocalName(remote.name) === normalizeLocalName(category.name)
            );
            if (!existing) {
                try {
                    const created = await remoteApi("/api/categories", {
                        method: "POST",
                        body: JSON.stringify({ name: category.name })
                    });
                    existing = created.category;
                    remoteCategories.push(existing);
                } catch (error) {
                    if (!(error instanceof ApiError) || error.status !== 409) throw error;
                    remoteCategories = (await remoteApi("/api/categories")).categories;
                    existing = remoteCategories.find(remote =>
                        normalizeLocalName(remote.name) === normalizeLocalName(category.name)
                    );
                    if (!existing) throw error;
                }
            }
            category.id = existing.id;
        }

        for (const pendingId of mobileStore.pendingCategoryDeletes) {
            const id = String(pendingId).startsWith("name:")
                ? remoteCategories.find(category =>
                    normalizeLocalName(category.name) === String(pendingId).slice(5)
                )?.id
                : pendingId;
            if (!id) continue;
            try {
                await remoteApi(`/api/categories/${encodeURIComponent(id)}`, { method: "DELETE" });
            } catch (error) {
                if (!(error instanceof ApiError) || error.status !== 404) throw error;
            }
        }
        for (const id of mobileStore.pendingFairDeletes) {
            try {
                await remoteApi(`/api/fairs/${encodeURIComponent(id)}`, { method: "DELETE" });
            } catch (error) {
                if (!(error instanceof ApiError) || error.status !== 404) throw error;
            }
        }
        for (const fair of mobileStore.fairs.filter(item => String(item.id).startsWith("offline-fair-"))) {
            await remoteApi("/api/fairs", {
                method: "POST",
                body: JSON.stringify({
                    clientId: fair.clientId,
                    name: fair.name,
                    budget: fair.budget,
                    items: fair.items.map(item => ({
                        name: item.name,
                        category: item.category,
                        quantity: item.quantity,
                        unit: item.unit,
                        unitPrice: item.unitPrice,
                        purchased: item.purchased
                    }))
                })
            });
        }

        const categoriesResult = await remoteApi("/api/categories");
        const fairsResult = await remoteApi("/api/fairs");
        const syncedFairs = [];
        for (let index = 0; index < fairsResult.fairs.length; index += 5) {
            const batch = fairsResult.fairs.slice(index, index + 5);
            const details = await Promise.all(batch.map(fair =>
                remoteApi(`/api/fairs/${encodeURIComponent(fair.id)}`)
            ));
            syncedFairs.push(...details.map(result => result.fair));
        }

        mobileStore.activeUser = user;
        mobileStore.userMode = "cloud";
        mobileStore.sessionActive = true;
        mobileStore.cloudUserId = accountId;
        if (mobileStore.draftHasChanges &&
            (!mobileStore.draftOwnerId || mobileStore.draftOwnerId === "offline-local")) {
            mobileStore.draftOwnerId = accountId;
        }
        mobileStore.categories = categoriesResult.categories;
        mobileStore.fairs = syncedFairs.map(fair => normalizeStoredFair(fair));
        mobileStore.pendingCategoryDeletes = [];
        mobileStore.pendingFairDeletes = [];
        mobileStore.pendingLogout = false;
        mobileStore.syncRequired = false;
        mobileStore.cacheComplete = true;
        offlineMode = false;
        persistMobileStore();
        updateConnectionUI();
    } catch (error) {
        offlineMode = true;
        updateConnectionUI();
        throw error;
    }
}

async function startOfflineMode() {
    try {
        if (!mobileStore) mobileStore = loadMobileStore();
        const cloudUserMatches = mobileStore.userMode === "cloud" &&
            mobileStore.activeUser &&
            mobileStore.cloudUserId === String(mobileStore.activeUser.id);
        if (!cloudUserMatches) {
            mobileStore.activeUser = {
                id: "offline-local",
                name: "Minha conta offline",
                email: "",
                offline: true
            };
            mobileStore.userMode = "local";
            mobileStore.syncRequired = true;
        }
        mobileStore.sessionActive = true;
        offlineMode = true;
        persistMobileStore();
        await enterApplication(mobileStore.activeUser);
        showToast("Modo offline ativo. Seus dados ficam salvos neste aparelho.");
    } catch (error) {
        showToast(error.message, true);
    }
}

async function syncAccountNow() {
    if (!mobileStore) return;
    if (!navigator.onLine) {
        showToast("Conecte-se à internet para sincronizar sua conta.", true);
        return;
    }
    if (mobileStore.userMode === "cloud" && mobileStore.activeUser) {
        try {
            await syncOfflineDataToAccount(mobileStore.activeUser);
            categories = mobileStore.categories;
            renderCategories();
            await loadHistory();
            showToast("Seus dados foram sincronizados com a conta.");
        } catch (error) {
            showToast(error.message, true);
        }
        return;
    }
    showAuth();
    showToast("Entre na sua conta para sincronizar os dados deste aparelho.");
}

async function handleMobileOnline() {
    if (!isAndroidWebView || !mobileStore) return;
    if (mobileStore.pendingLogout) {
        try {
            await remoteApi("/api/auth/logout", { method: "POST", body: "{}" });
            mobileStore.pendingLogout = false;
            persistMobileStore();
        } catch (error) {
            if (!(error instanceof TypeError)) showToast(error.message, true);
            return;
        }
    }
    if (!offlineMode || !mobileStore.sessionActive) return;
    if (mobileStore.userMode !== "cloud" || !mobileStore.activeUser) {
        showToast("Internet disponível. Entre na sua conta para sincronizar os dados locais.");
        return;
    }
    try {
        await syncOfflineDataToAccount(mobileStore.activeUser);
        categories = mobileStore.categories;
        renderCategories();
        await loadHistory();
        showToast("Dados offline sincronizados.");
    } catch (error) {
        showToast(error.message, true);
    }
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
        clientId: isAndroidWebView ? newClientId() : null,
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
    if (isAndroidWebView && mobileStore) {
        mobileStore.draft = JSON.parse(JSON.stringify(draft));
        mobileStore.draftHasChanges = true;
        mobileStore.draftOwnerId = String(mobileStore.activeUser?.id || "offline-local");
        persistMobileStore();
    }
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
    byId("downloadApkButton").hidden = isAndroidWebView;
    byId("confirmEmailForm").hidden = true;
    byId("resetPasswordForm").hidden = true;
    byId("offlineAccess").hidden = !isAndroidWebView;
    byId("loginForm").hidden = false;
    byId("registerForm").hidden = true;
    showAuthTab("login");
}

function showAuthTab(tab) {
    const isLogin = tab === "login";
    byId("loginForm").hidden = !isLogin;
    byId("registerForm").hidden = isLogin;
    byId("confirmEmailForm").hidden = true;
    byId("resetPasswordForm").hidden = true;
    byId("loginTab").classList.toggle("is-active", isLogin);
    byId("registerTab").classList.toggle("is-active", !isLogin);
    byId("loginTab").setAttribute("aria-selected", String(isLogin));
    byId("registerTab").setAttribute("aria-selected", String(!isLogin));
}

async function enterApplication(user) {
    if (isAndroidWebView && mobileStore && !offlineMode &&
        (mobileStore.syncRequired || !mobileStore.cacheComplete ||
         mobileStore.cloudUserId !== String(user.id))) {
        await syncOfflineDataToAccount(user);
    }
    if (isAndroidWebView && mobileStore) {
        mobileStore.activeUser = user;
        mobileStore.sessionActive = true;
        if (!offlineMode) {
            mobileStore.userMode = "cloud";
            mobileStore.cloudUserId = String(user.id);
        }
        persistMobileStore();
    }
    byId("userGreeting").textContent = `Olá, ${user.name}`;
    byId("authView").hidden = true;
    byId("appView").hidden = false;
    byId("accountBar").hidden = false;
    byId("downloadApkButton").hidden = true;

    const result = await api("/api/categories");
    categories = result.categories;
    renderCategories();
    const savedDraft = isAndroidWebView ? mobileStore?.draft : null;
    if (savedDraft && Array.isArray(savedDraft.items)) {
        draft = savedDraft;
        localProductId = draft.items.reduce((nextId, item) => {
            const match = String(item.id).match(/^draft-(\d+)$/);
            return match ? Math.max(nextId, Number(match[1]) + 1) : nextId;
        }, 0);
    } else {
        draft = makeDefaultDraft();
        if (isAndroidWebView && mobileStore) {
            mobileStore.draft = JSON.parse(JSON.stringify(draft));
            mobileStore.draftHasChanges = false;
            mobileStore.draftOwnerId = String(user.id);
            persistMobileStore();
        }
    }
    draftSaved = false;
    renderDraft();
    switchHub("fair");
    updateConnectionUI();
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
            ...(isAndroidWebView ? { clientId: draft.clientId || newClientId() } : {}),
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
        if (isAndroidWebView && mobileStore) {
            mobileStore.draft = null;
            mobileStore.draftHasChanges = false;
            persistMobileStore();
        }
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
    if (isAndroidWebView && mobileStore) {
        mobileStore.draft = JSON.parse(JSON.stringify(draft));
        mobileStore.draftHasChanges = false;
        mobileStore.draftOwnerId = String(mobileStore.activeUser?.id || "offline-local");
        persistMobileStore();
    }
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
byId("resetPasswordForm").addEventListener("submit", resetPassword);
byId("forgotPasswordButton").addEventListener("click", () => {
    byId("loginForm").hidden = true;
    byId("resetPasswordForm").hidden = false;
    byId("resetEmail").value = byId("loginEmail").value;
});
byId("securityButton").addEventListener("click", openSecurity);
byId("offlineAccessButton").addEventListener("click", startOfflineMode);
byId("syncAccountButton").addEventListener("click", syncAccountNow);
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
byId("productList").addEventListener("input", event => {
    if (!isAndroidWebView || !draft) return;
    const control = event.target.closest("[data-field]");
    const row = control?.closest("[data-product-id]");
    if (!control || !row) return;
    const item = draft.items.find(product => String(product.id) === row.dataset.productId);
    if (!item) return;
    const field = control.dataset.field;
    if (control.type === "checkbox") item[field] = control.checked;
    else if (control.type === "number") item[field] = Number(control.value);
    else item[field] = control.value;
    markDraftChanged();
    renderSummary();
});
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

window.addEventListener("offline", () => {
    if (!isAndroidWebView || !mobileStore?.sessionActive) return;
    offlineMode = true;
    updateConnectionUI();
    showToast("Sem internet. O aplicativo continuará usando os dados deste aparelho.");
});
window.addEventListener("online", handleMobileOnline);

async function openSecurity() {
    document.querySelectorAll(".hub-panel").forEach(panel => panel.hidden = true);
    byId("securityHub").hidden = false;
    try {
        const result = await api("/api/auth/sessions");
        byId("sessionList").innerHTML = result.sessions.map(session =>
            `<article class="category-chip">${escapeHtml(session.user_agent || "Dispositivo desconhecido")} · último acesso ${new Date(session.last_seen_at).toLocaleString("pt-BR")}
             <button type="button" data-revoke-session="${session.id}">Encerrar</button></article>`
        ).join("") || "Nenhuma sessão ativa.";
    } catch (error) {
        showToast(error.message, true);
    }
}

async function initialize() {
    if (isAndroidWebView) {
        try {
            mobileStore = loadMobileStore();
        } catch (error) {
            showAuth();
            showToast(error.message, true);
            return;
        }
        if (mobileStore.pendingLogout && navigator.onLine) {
            try {
                await remoteApi("/api/auth/logout", { method: "POST", body: "{}" });
            } catch (error) {
                if (!(error instanceof TypeError)) showToast(error.message, true);
            }
        }
        if (mobileStore.pendingLogout) {
            showAuth();
            return;
        }
    }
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
