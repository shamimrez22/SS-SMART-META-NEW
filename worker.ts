const ALLOWED_AI_PROXY_URLS = new Set<string>([
  "https://api.groq.com/openai/v1/chat/completions",
  "https://api.mistral.ai/v1/chat/completions",
  "https://api.z.ai/api/paas/v4/chat/completions",
  "https://api.z.ai/api/coding/paas/v4/chat/completions",
  "https://open.bigmodel.cn/api/paas/v4/chat/completions",
]);

interface WorkerEnv {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function handleAiProxy(request: Request): Promise<Response> {
  let parsed: any;
  try {
    parsed = await request.json();
  } catch {
    return jsonResponse({ error: { message: "Invalid JSON payload" } }, 400);
  }

  const { url, apiKey, body } = parsed || {};
  if (
    typeof url !== "string" ||
    typeof apiKey !== "string" ||
    !apiKey.trim() ||
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return jsonResponse({ error: { message: "Missing or invalid proxy parameters" } }, 400);
  }

  const normalizedUrl = url.trim();
  if (!ALLOWED_AI_PROXY_URLS.has(normalizedUrl)) {
    return jsonResponse({ error: { message: "Target AI provider endpoint is not allowed" } }, 400);
  }

  const cleanKey = apiKey.trim().replace(/^["']|["']$/g, "");
  if (cleanKey.length < 8 || /[\r\n]/.test(cleanKey)) {
    return jsonResponse({ error: { message: "Invalid API key format" } }, 400);
  }

  let lastErr: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const upstream = await fetch(normalizedUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${cleanKey}`,
          "Content-Type": "application/json",
          "Accept": "application/json",
          "User-Agent": BROWSER_UA,
        },
        body: JSON.stringify(body),
      });

      const rawText = await upstream.text();
      let data: any = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { error: { message: rawText.slice(0, 300) || `Upstream error (${upstream.status})` } };
      }

      if (upstream.ok || ![502, 503, 504].includes(upstream.status) || attempt === 1) {
        return jsonResponse(data, upstream.status);
      }
      await new Promise((r) => setTimeout(r, 1200));
    } catch (err: any) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }
  return jsonResponse({ error: { message: lastErr?.message || "Upstream AI request failed" } }, 502);
}

async function handleTestKey(request: Request): Promise<Response> {
  let parsed: any;
  try {
    parsed = await request.json();
  } catch {
    return jsonResponse({ success: false, message: "Invalid JSON payload" }, 400);
  }

  const provider = String(parsed?.provider || "").toLowerCase();
  let cleanKey = String(parsed?.apiKey || "").trim().replace(/^["']|["']$/g, "");
  if (cleanKey.toLowerCase().startsWith("bearer ")) {
    cleanKey = cleanKey.slice(7).trim();
  }
  if (!cleanKey || cleanKey.length < 8 || /[\r\n]/.test(cleanKey)) {
    return jsonResponse({ success: false, status: 400, message: "Please enter a valid API key." });
  }

  if (provider === "zai") {
    if (!cleanKey.includes(".") || cleanKey.length < 20) {
      return jsonResponse({
        success: false,
        status: 400,
        message: "Invalid Z.AI key format. Copy the full {API Key ID}.{secret} key from z.ai.",
      });
    }
    let sawForbidden = false;
    const zaiModelChecks = [
      { modelsUrl: "https://api.z.ai/api/paas/v4/models", chatUrl: "https://api.z.ai/api/paas/v4/chat/completions", label: "Z.AI (Free GLM)" },
      { modelsUrl: "https://open.bigmodel.cn/api/paas/v4/models", chatUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions", label: "BigModel (GLM)" },
    ];
    for (const mc of zaiModelChecks) {
      try {
        const res = await fetch(mc.modelsUrl, {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${cleanKey}`,
            "Accept": "application/json",
            "User-Agent": BROWSER_UA,
          },
        });
        if (res.ok || res.status === 429) {
          return jsonResponse({
            success: true,
            endpoint: mc.chatUrl,
            model: "glm-4.6v-flash",
            message: `✓ Connected to ${mc.label}! Key verified.`,
          });
        }
        if (res.status === 403) sawForbidden = true;
      } catch {}
    }

    const candidates = [
      { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.5-flash", label: "Z.AI General (glm-4.5-flash)" },
      { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.6v-flash", label: "Z.AI Vision (glm-4.6v-flash)" },
      { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.7-flash", label: "Z.AI General (glm-4.7-flash)" },
      { url: "https://api.z.ai/api/coding/paas/v4/chat/completions", model: "glm-4.5-flash", label: "Z.AI Coding Plan (glm-4.5-flash)" },
      { url: "https://open.bigmodel.cn/api/paas/v4/chat/completions", model: "glm-4.5-flash", label: "BigModel (glm-4.5-flash)" },
    ];
    let lastErrMsg = "Z.AI rejected this API key. Check your key or account package on z.ai.";
    let lastStatus = 401;
    for (const cand of candidates) {
      try {
        const res = await fetch(cand.url, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${cleanKey}`,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": BROWSER_UA,
          },
          body: JSON.stringify({
            model: cand.model,
            messages: [{ role: "user", content: "ok" }],
            max_tokens: 4,
          }),
        });
        if (res.ok) {
          return jsonResponse({
            success: true,
            endpoint: cand.url,
            model: cand.model,
            message: `✓ Connected to ${cand.label}! Key verified.`,
          });
        }
        lastStatus = res.status;
        if (res.status === 403) sawForbidden = true;
        const errJson: any = await res.json().catch(() => ({}));
        const code = String(errJson?.error?.code || "");
        const msg = String(errJson?.error?.message || errJson?.message || `HTTP ${res.status}`);
        if (res.status === 429 && code !== "1113") {
          return jsonResponse({
            success: true,
            endpoint: cand.url,
            model: cand.model,
            message: `✓ Connected to ${cand.label}! Key verified (busy rate limit).`,
          });
        }
        if (code === "1113" || msg.toLowerCase().includes("balance") || msg.toLowerCase().includes("resource package")) {
          lastErrMsg = `Z.AI account needs active free package or balance (${code || res.status}): ${msg}`;
        } else {
          lastErrMsg = `Z.AI (${res.status}): ${msg}`;
        }
      } catch (e: any) {
        lastErrMsg = `Network error reaching Z.AI: ${e?.message || "failed"}`;
      }
    }
    return jsonResponse({
      success: false,
      status: lastStatus,
      tryDirect: sawForbidden || lastStatus === 403,
      message: lastErrMsg,
    });
  }

  if (provider === "groq" || provider === "mistral") {
    const isGroq = provider === "groq";
    const modelsUrl = isGroq
      ? "https://api.groq.com/openai/v1/models"
      : "https://api.mistral.ai/v1/models";
    const chatUrl = isGroq
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://api.mistral.ai/v1/chat/completions";
    let sawForbidden = false;
    let lastStatus = 502;
    let lastErrMsg = `Network error reaching ${provider.toUpperCase()} API.`;

    try {
      const mRes = await fetch(modelsUrl, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${cleanKey}`,
          "Accept": "application/json",
          "User-Agent": BROWSER_UA,
        },
      });
      if (mRes.ok || mRes.status === 429) {
        return jsonResponse({ success: true, message: `✓ Connected to ${provider.toUpperCase()} successfully!` });
      }
      lastStatus = mRes.status;
      const errJson: any = await mRes.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || errJson?.message || `HTTP ${mRes.status}`);
      lastErrMsg = `${provider.toUpperCase()} rejected this key (${mRes.status}): ${msg}`;
      if (mRes.status === 401) {
        return jsonResponse({ success: false, status: 401, message: lastErrMsg });
      }
      if (mRes.status === 403) sawForbidden = true;
    } catch {}

    try {
      const res = await fetch(chatUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${cleanKey}`,
          "Content-Type": "application/json",
          "Accept": "application/json",
          "User-Agent": BROWSER_UA,
        },
        body: JSON.stringify({
          model: isGroq ? "llama-3.3-70b-versatile" : "mistral-small-latest",
          messages: [{ role: "user", content: "ok" }],
          max_tokens: 4,
        }),
      });
      if (res.ok || res.status === 429) {
        return jsonResponse({ success: true, message: `✓ Connected to ${provider.toUpperCase()} successfully!` });
      }
      lastStatus = res.status;
      if (res.status === 403) sawForbidden = true;
      const errJson: any = await res.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || errJson?.message || `HTTP ${res.status}`);
      return jsonResponse({
        success: false,
        status: res.status,
        tryDirect: sawForbidden || res.status === 403,
        message: `${provider.toUpperCase()} rejected this key (${res.status}): ${msg}`,
      });
    } catch {
      return jsonResponse({
        success: false,
        status: lastStatus,
        tryDirect: sawForbidden || lastStatus === 403,
        message: lastErrMsg,
      });
    }
  }

  if (provider === "gemini") {
    let sawForbidden = false;
    try {
      const mRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`,
        {
          method: "GET",
          headers: { "Accept": "application/json", "User-Agent": BROWSER_UA },
        }
      );
      if (mRes.ok || mRes.status === 429) {
        return jsonResponse({ success: true, message: "✓ Connected to Google Gemini successfully!" });
      }
      if (mRes.status === 403) sawForbidden = true;
      const errJson: any = await mRes.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || `HTTP ${mRes.status}`);
      if (mRes.status === 400 || mRes.status === 401 || msg.includes("API_KEY_INVALID")) {
        return jsonResponse({ success: false, status: mRes.status, message: `Google Gemini rejected this key: ${msg}` });
      }
    } catch {}

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json", "User-Agent": BROWSER_UA },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "ok" }] }],
            generationConfig: { maxOutputTokens: 4 },
          }),
        }
      );
      if (res.ok || res.status === 429) {
        return jsonResponse({ success: true, message: "✓ Connected to Google Gemini successfully!" });
      }
      if (res.status === 403) sawForbidden = true;
      const errJson: any = await res.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || `HTTP ${res.status}`);
      return jsonResponse({
        success: false,
        status: res.status,
        tryDirect: sawForbidden || res.status === 403,
        message: `Google Gemini rejected this key: ${msg}`,
      });
    } catch {
      return jsonResponse({
        success: false,
        status: sawForbidden ? 403 : 502,
        tryDirect: true,
        message: "Network error reaching Gemini API.",
      });
    }
  }

  return jsonResponse({ success: false, message: "Unsupported AI provider." }, 400);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/api/ai-proxy") {
      return handleAiProxy(request);
    }
    if (request.method === "POST" && url.pathname === "/api/test-key") {
      return handleTestKey(request);
    }
    return env.ASSETS.fetch(request);
  },
};
