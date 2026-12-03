function normalizeText(value) {
    return value.normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .toLocaleLowerCase("pt-BR");
}

function compareItems(olderItems, newerItems) {
    const groupItems = items => {
        const groups = new Map();
        for (const item of items) {
            const key = item.name_key || normalizeText(item.name);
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
        const count = Math.max(before.length, after.length);

        for (let index = 0; index < count; index += 1) {
            const previous = before[index];
            const current = after[index];
            const previousPrice = previous ? Number(previous.unit_price) : null;
            const currentPrice = current ? Number(current.unit_price) : null;
            const sameUnit = previous && current &&
                normalizeText(previous.unit) === normalizeText(current.unit);
            const priceDifference = sameUnit ? currentPrice - previousPrice : null;
            const percentageChange = sameUnit && previousPrice !== 0
                ? priceDifference / previousPrice * 100
                : null;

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
                percentageChange,
                quantityDifference: sameUnit
                    ? Number(current.quantity) - Number(previous.quantity)
                    : null,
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

module.exports = { normalizeText, compareItems };
