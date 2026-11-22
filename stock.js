// Shared calculation for the UI, saved inventory snapshots and outgoing mail.
const GasStock = (() => {
  function quantity(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  function assess(items, counts, stock) {
    return items.map(item => {
      const count = quantity(counts[item.id]) ?? 0;
      const previous = quantity(stock.previous?.counts?.[item.id]);
      const minimum = item.section === 'Voll' ? quantity(stock.minimums[item.id]) : null;
      return {
        ...item, count, previous, minimum,
        difference: previous === null ? null : count - previous,
        shortage: minimum === null ? 0 : Math.max(0, minimum - count),
      };
    });
  }

  function comparison(item) {
    if (item.previous === null) return 'Letzte Zählung: kein Wert';
    const difference = item.difference > 0 ? '+' + item.difference : String(item.difference);
    return `Letzte Zählung: ${item.previous} · Veränderung: ${difference}`;
  }

  function minimumText(item) {
    if (item.minimum === null) return 'Mindestbestand: nicht festgelegt';
    return `Mindestbestand: ${item.minimum}` + (item.shortage ? ` · ${item.shortage} fehlen` : ' · erreicht');
  }

  return { quantity, assess, comparison, minimumText };
})();

if (typeof module !== 'undefined') module.exports = GasStock;
