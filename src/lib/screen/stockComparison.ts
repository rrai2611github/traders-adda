export const MAX_COMPARISON_SYMBOLS = 4;

export function toggleComparisonSymbol(
  current: ReadonlyArray<string>,
  symbol: string,
): string[] {
  const normalized = symbol.trim().toUpperCase();
  const selected = [...new Set(current.map((item) => item.trim().toUpperCase()).filter(Boolean))];
  if (!normalized) return selected;
  if (selected.includes(normalized)) return selected.filter((item) => item !== normalized);
  return selected.length < MAX_COMPARISON_SYMBOLS ? [...selected, normalized] : selected;
}
