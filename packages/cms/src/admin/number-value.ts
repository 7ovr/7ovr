export function parseNumber(text: string, language: string) {
  let value = text.trim();
  if (/^-?\d{1,3}([ \u00a0\u2009\u202f]\d{3})+([.,]\d*)?$/.test(value))
    value = value.replace(/\s/g, "");
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(value)) value = value.replaceAll(".", "");
  else if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(value)) value = value.replaceAll(",", "");
  else if (language !== "pl" && /^-?\d{1,3}(,\d{3})+$/.test(value))
    value = value.replaceAll(",", "");
  if (!/^-?(\d+([.,]\d*)?|[.,]\d+)$/.test(value)) return undefined;
  const number = Number(value.replace(",", "."));
  return Number.isFinite(number) ? number : undefined;
}

export function numberText(value: unknown, language: string) {
  if (typeof value !== "number") return typeof value === "string" ? value : "";
  const text = String(value);
  return language === "pl" ? text.replace(".", ",") : text;
}
