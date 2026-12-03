const test = require("node:test");
const assert = require("node:assert/strict");
const { compareItems, normalizeText } = require("../src/compare-utils");

test("compara nomes normalizados sem depender do preco", () => {
    const products = compareItems(
        [
            { name: "Café", quantity: "1", unit: "pacote", unit_price: "8", category: "Mercearia" },
            { name: "Feijão", quantity: "2", unit: "kg", unit_price: "5", category: "Mercearia" }
        ],
        [
            { name: " CAFE ", quantity: "1", unit: "pacote", unit_price: "9", category: "Mercearia" },
            { name: "Arroz", quantity: "2", unit: "kg", unit_price: "5", category: "Mercearia" }
        ]
    );

    assert.equal(products.find(item => item.name === " CAFE ").status, "more-expensive");
    assert.equal(products.find(item => item.name === " CAFE ").percentageChange, 12.5);
    assert.deepEqual(
        products.map(item => item.status).sort(),
        ["more-expensive", "new", "removed"]
    );
    assert.equal(normalizeText("  Café   DA MANHÃ "), "cafe da manha");
});

test("nao compara preco nem quantidade quando a unidade mudou", () => {
    const [product] = compareItems(
        [{ name: "Leite", quantity: 2, unit: "litros", unit_price: 5 }],
        [{ name: "Leite", quantity: 1, unit: "caixa", unit_price: 8 }]
    );

    assert.equal(product.status, "unit-changed");
    assert.equal(product.priceDifference, null);
    assert.equal(product.quantityDifference, null);
});
