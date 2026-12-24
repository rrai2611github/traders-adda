import test from "node:test";
import assert from "node:assert/strict";
import { discoverTelegramChats, sendTelegram, splitMessage } from "../src/lib/alerts/telegram.ts";

test("splitMessage keeps blocks under the Telegram limit", () => {
  const blocks = Array.from({ length: 30 }, (_, i) => `Block ${i} `.repeat(120));
  const parts = splitMessage(blocks.join("\n\n"));
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => part.length <= 4000));
});

test("failed sends report the app chat-id suffix and bot username without exposing the token", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/getMe")) {
      return new Response(JSON.stringify({ ok: true, result: { username: "traders_adda_bot" } }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: chat not found" }), {
      status: 400, headers: { "Content-Type": "application/json" },
    });
  };
  try {
    await assert.rejects(
      sendTelegram("Hello", { token: "123456:SECRET_TOKEN", chatId: "981468531" }),
      (error) => {
        assert.match(error.message, /400: Bad Request: chat not found/);
        assert.match(error.message, /app chat_id ends with 8531/);
        assert.match(error.message, /app bot=@traders_adda_bot/);
        assert.ok(!error.message.includes("SECRET_TOKEN"));
        return true;
      },
    );
    assert.equal(requests[0].url, "https://api.telegram.org/bot123456:SECRET_TOKEN/sendMessage");
    assert.equal(JSON.parse(requests[0].options.body).chat_id, "981468531");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("discoverTelegramChats deduplicates channel and private chats", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(url, /\/getUpdates\?/);
    return new Response(JSON.stringify({
      ok: true,
      result: [
        { channel_post: { chat: { id: -1001234567890, type: "channel", title: "Traders Adda Alerts" } } },
        { channel_post: { chat: { id: -1001234567890, type: "channel", title: "Traders Adda Alerts" } } },
        { message: { chat: { id: 981468531, type: "private", username: "TradersAddaAdmin" } } },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    assert.deepEqual(await discoverTelegramChats({ token: "123456:SECRET_TOKEN", chatId: "981468531" }), [
      { id: "-1001234567890", type: "channel", title: "Traders Adda Alerts" },
      { id: "981468531", type: "private", username: "TradersAddaAdmin" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
