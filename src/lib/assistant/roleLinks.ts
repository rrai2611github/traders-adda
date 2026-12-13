import type { ResearchAnswer } from "./research.ts";

/** Pages only an administrator account can open. */
const ADMIN_PATHS = ["/admin", "/performance", "/radar", "/scalp", "/opencode"];

/**
 * Members must never be handed a source link to a page their role cannot open.
 * The answer itself is unchanged; only the navigation links are trimmed.
 */
export function answerForRole(answer: ResearchAnswer, isAdmin: boolean): ResearchAnswer {
  if (isAdmin) return answer;
  return {
    ...answer,
    sources: answer.sources.filter((source) => !ADMIN_PATHS.some((path) => source.href === path || source.href.startsWith(`${path}/`))),
  };
}
