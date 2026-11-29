import Anthropic from "@anthropic-ai/sdk";

// The person's own API key, stored only on this phone.
const KEY_STORAGE = "outfit-heute-api-key";
const MODEL = "claude-opus-5-5";

export function getKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ""; } catch { return ""; }
}
export function setKey(key) {
  try { key ? localStorage.setItem(KEY_STORAGE, key) : localStorage.removeItem(KEY_STORAGE); } catch { /* ignore */ }
}

function makeClient(apiKey) {
  // The app runs on the user's own device with the user's own key,
  // so calling the API straight from the WebView is intended here.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
}

/** Checks a key without spending tokens. Throws a coded error on failure. */
export async function checkKey(apiKey) {
  try { await makeClient(apiKey).models.list({ limit: 1 }); }
  catch (e) { throw toCoded(e); }
}

function toCoded(e) {
  if (e && e.code && !(e instanceof Error)) return e;
  if (e instanceof Anthropic.AuthenticationError) return { code: "bad_key" };
  if (e instanceof Anthropic.PermissionDeniedError) return { code: "bad_key" };
  if (e instanceof Anthropic.RateLimitError) return { code: "rate_limited" };
  if (e instanceof Anthropic.BadRequestError) {
    const msg = String(e.message || "");
    if (/credit|billing|balance/i.test(msg)) return { code: "no_credit" };
    return { code: "bad_request" };
  }
  if (e instanceof Anthropic.APIConnectionError) return { code: "offline" };
  if (e instanceof Anthropic.APIError) return { code: "upstream" };
  return { code: "upstream" };
}

function parseJson(text) {
  const t = String(text || "").trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch { /* fall through */ } }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  throw { code: "invalid_json" };
}

async function askJson(content, effort) {
  const apiKey = getKey();
  if (!apiKey) throw { code: "no_key" };
  let res;
  try {
    res = await makeClient(apiKey).beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort },
      messages: [{ role: "user", content }],
    });
  } catch (e) { throw toCoded(e); }
  if (res.stop_reason === "refusal") throw { code: "refused" };
  const text = res.content.filter(b => b.type === "text").map(b => b.text).join("");
  return parseJson(text);
}

/** Look at one clothing photo (JPEG base64, no data: prefix) and describe it. */
export function describePhoto(base64Jpeg, prompt) {
  return askJson([
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64Jpeg } },
    { type: "text", text: prompt },
  ], "low");
}

/** Build an outfit from the wardrobe description in the prompt. */
export function suggestOutfit(prompt) {
  return askJson(prompt, "medium");
}
