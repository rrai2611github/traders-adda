import test from "node:test";
import assert from "node:assert/strict";
import { buildXPostDrafts, telegramHtmlToXText, xPostWeightedLength, MAX_X_POST_WEIGHT } from "../src/lib/alerts/xDraft.ts";

test("Telegram markup and channel-only details are removed while the site and disclaimer remain", () => {
  const text = telegramHtmlToXText(
    "<b>ITC — WATCH</b>\n🔗 <b>Telegram:</b> https://t.me/TradersAddaByRR\n🌐 <b>Website:</b> https://traderspro.trade/\n⚠️ <i>Research only &amp; not investment advice.</i>",
  );
  assert.equal(text, "ITC — WATCH\n🌐 Website: https://traderspro.trade/\n⚠️ Research only & not investment advice.");
});

test("short alerts stay a single unnumbered post", () => {
  const posts = buildXPostDrafts("<b>Market brief</b>\nBreadth 42% · Wait for confirmation.");
  assert.deepEqual(posts, ["Market brief\nBreadth 42% · Wait for confirmation."]);
  assert.ok(xPostWeightedLength(posts[0]) <= MAX_X_POST_WEIGHT);
});

test("long alerts become complete, numbered posts within the conservative X limit", () => {
  const message = `<b>Stock analysis</b>\n\n${Array.from({ length: 48 }, (_, i) => `Evidence ${i + 1}: price, trend, volume and risk checks remain visible.`).join("\n\n")}\n\n⚠️ Educational research only.`;
  const plain = telegramHtmlToXText(message);
  const posts = buildXPostDrafts(message);
  assert.ok(posts.length > 1);
  assert.equal(posts[0].match(/^\[\d+\/\d+\]/)?.[0], `[1/${posts.length}]`);
  assert.ok(posts.every((post, i) => post.startsWith(`[${i + 1}/${posts.length}] `)));
  assert.ok(posts.every((post) => xPostWeightedLength(post) <= MAX_X_POST_WEIGHT));
  const body = posts.map((post) => post.replace(/^\[\d+\/\d+\] /, "")).join(" ").replace(/\s+/g, " ").trim();
  assert.equal(body, plain.replace(/\s+/g, " ").trim());
});

test("Unicode and emoji are counted conservatively", () => {
  assert.equal(xPostWeightedLength("A"), 1);
  assert.equal(xPostWeightedLength("📊"), 2);
  assert.equal(xPostWeightedLength("漢"), 2);
  const posts = buildXPostDrafts(`Market 📊 ${"漢".repeat(200)}`);
  assert.ok(posts.length > 1);
  assert.ok(posts.every((post) => xPostWeightedLength(post) <= MAX_X_POST_WEIGHT));
});

test("empty alerts fail instead of producing an empty X draft", () => {
  assert.throws(() => buildXPostDrafts("<b></b>"), /does not contain any publishable text/);
});
