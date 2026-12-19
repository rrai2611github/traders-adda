export function displayScannerSourceText(text: string, isAdmin: boolean): string {
  if (isAdmin) return text;
  return text
    .replace(/\b(?:https?:\/\/)?(?:www\.)?chartink\.com[^\s)]*/gi, "external scanner")
    .replace(/\bChartink\b/gi, (_match, offset: number) => (
      offset === 0 || /[.!?]\s*$/.test(text.slice(0, offset))
        ? "External scanner"
        : "external scanner"
    ));
}
