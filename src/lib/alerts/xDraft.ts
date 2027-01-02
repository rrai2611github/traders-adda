export const MAX_X_POST_WEIGHT = 280;
const THREAD_BODY_WEIGHT = 250;

function codePointWeight(character: string): number {
  const codePoint = character.codePointAt(0) ?? 0;
  if (
    codePoint <= 0x10ff ||
    (codePoint >= 0x2000 && codePoint <= 0x200d) ||
    (codePoint >= 0x2010 && codePoint <= 0x201f) ||
    (codePoint >= 0x2032 && codePoint <= 0x2037)
  ) return 1;
  return 2;
}

/** Conservative X length estimate; URLs and complex emoji may count for less on X. */
export function xPostWeightedLength(text: string): number {
  return Array.from(text).reduce((total, character) => total + codePointWeight(character), 0);
}

export function telegramHtmlToXText(message: string): string {
  return message
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39);/gi, (entity) => {
      const entities: Record<string, string> = {
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": "\"",
        "&#39;": "'",
      };
      return entities[entity.toLowerCase()] ?? entity;
    })
    .replace(/(?:^|\n)[\t ]*(?:🔗\s*)?Telegram:[^\r\n]*/gim, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitWithinWeight(text: string, limit: number): string[] {
  const characters = Array.from(text);
  const chunks: string[] = [];
  let start = 0;

  while (start < characters.length) {
    let end = start;
    let weight = 0;
    let lastWhitespace = -1;
    let lastWhitespaceWeight = 0;

    while (end < characters.length) {
      const nextWeight = codePointWeight(characters[end]);
      if (weight + nextWeight > limit) break;
      weight += nextWeight;
      end += 1;
      if (/\s/u.test(characters[end - 1])) {
        lastWhitespace = end;
        lastWhitespaceWeight = weight;
      }
    }

    if (end === start) throw new Error("A character cannot fit within the X post length limit.");
    if (end < characters.length && lastWhitespace > start && lastWhitespaceWeight >= limit * 0.6) {
      end = lastWhitespace;
    }

    const chunk = characters.slice(start, end).join("").trim();
    if (chunk) chunks.push(chunk);
    start = end;
    while (start < characters.length && /\s/u.test(characters[start])) start += 1;
  }

  return chunks;
}

/** Converts a Telegram alert into plain, numbered X drafts without publishing it. */
export function buildXPostDrafts(telegramMessage: string): string[] {
  const text = telegramHtmlToXText(telegramMessage);
  if (!text) throw new Error("The alert does not contain any publishable text.");
  if (xPostWeightedLength(text) <= MAX_X_POST_WEIGHT) return [text];

  const chunks = splitWithinWeight(text, THREAD_BODY_WEIGHT);
  if (chunks.length > 999) throw new Error("The alert is too long to prepare as a numbered X thread.");
  const posts = chunks.map((chunk, index) => `[${index + 1}/${chunks.length}] ${chunk}`);
  if (posts.some((post) => xPostWeightedLength(post) > MAX_X_POST_WEIGHT)) {
    throw new Error("The alert could not be split safely for X. Shorten the source alert and try again.");
  }
  return posts;
}
