/** Parse Brazilian currency input into integer cents without imposing a
 * formatting pass on every keystroke. Empty/intermediate input returns null.
 */
export function parseBrazilianCents(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 100) : null;
  }
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!raw) return null;
  if (!/^\d[\d.,]*$/.test(raw)) return null;

  let whole: string;
  let fraction = "";
  const comma = raw.lastIndexOf(",");
  if (comma >= 0) {
    whole = raw.slice(0, comma).replace(/\./g, "");
    fraction = raw.slice(comma + 1);
  } else {
    const dots = (raw.match(/\./g) || []).length;
    const lastDot = raw.lastIndexOf(".");
    const decimalDigits = lastDot >= 0 ? raw.length - lastDot - 1 : 0;
    if (dots === 1 && decimalDigits > 0 && decimalDigits <= 2) {
      whole = raw.slice(0, lastDot);
      fraction = raw.slice(lastDot + 1);
    } else {
      whole = raw.replace(/\./g, "");
    }
  }
  whole = whole.replace(/\D/g, "");
  if (!whole) whole = "0";
  if (!/^\d{0,2}$/.test(fraction)) return null;
  const cents = Number(`${whole}${fraction.padEnd(2, "0")}`);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatBrazilianCents(cents: number | null | undefined) {
  if (!Number.isFinite(cents)) return "";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
}
