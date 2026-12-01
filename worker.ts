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
  const cleanKey = String(parsed?.apiKey || "").trim().replace(/^["']|["']$/g, "");
  if (!cleanKey || cleanKey.length < 8 || /[\r\n]/.test(cleanKey)) {
    return jsonResponse({ success: false, message: "Please enter a valid API key." });
  }

  if (provider === "zai") {
    if (!cleanKey.includes(".") || cleanKey.length < 20) {
      return jsonResponse({
        success: false,
        message: "Invalid Z.AI key format. Copy the full {API Key ID}.{secret} key from z.ai.",
      });
    }
    const candidates = [
      { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.5-flash", label: "Z.AI General (glm-4.5-flash)" },
      { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.6v-flash", label: "Z.AI Vision (glm-4.6v-flash)" },
      { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.7-flash", label: "Z.AI General (glm-4.7-flash)" },
      { url: "https://api.z.ai/api/coding/paas/v4/chat/completions", model: "glm-4.5-flash", label: "Z.AI Coding Plan (glm-4.5-flash)" },
      { url: "https://open.bigmodel.cn/api/paas/v4/chat/completions", model: "glm-4.5-flash", label: "BigModel (glm-4.5-flash)" },
    ];
    let lastErrMsg = "Z.AI rejected this API key. Check your key or account package on z.ai.";
    for (const cand of candidates) {
      try {
        const res = await fetch(cand.url, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${cleanKey}`,
            "Content-Type": "application/json",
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
    return jsonResponse({ success: false, message: lastErrMsg });
  }

  if (provider === "groq" || provider === "mistral") {
    const isGroq = provider === "groq";
    const url = isGroq
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://api.mistral.ai/v1/chat/completions";
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${cleanKey}`,
          "Content-Type": "application/json",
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
      const errJson: any = await res.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || errJson?.message || `HTTP ${res.status}`);
      return jsonResponse({ success: false, message: `${provider.toUpperCase()} rejected this key (${res.status}): ${msg}` });
    } catch {
      return jsonResponse({ success: false, message: `Network error reaching ${provider.toUpperCase()} API.` });
    }
  }

  if (provider === "gemini") {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "ok" }] }],
            generationConfig: { maxOutputTokens: 4 },
          }),
        }
      );
      if (res.ok || res.status === 429) {
        return jsonResponse({ success: true, message: "✓ Connected to Google Gemini successfully!" });
      }
      const errJson: any = await res.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || `HTTP ${res.status}`);
      return jsonResponse({ success: false, message: `Google Gemini rejected this key: ${msg}` });
    } catch {
      return jsonResponse({ success: false, message: "Network error reaching Gemini API." });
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
