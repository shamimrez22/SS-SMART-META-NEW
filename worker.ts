const ALLOWED_AI_PROXY_URLS = new Set<string>([
  "https://api.groq.com/openai/v1/chat/completions",
  "https://api.mistral.ai/v1/chat/completions",
  "https://api.z.ai/api/paas/v4/chat/completions",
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
    return jsonResponse(data, upstream.status);
  } catch (err: any) {
    return jsonResponse({ error: { message: err?.message || "Upstream AI request failed" } }, 502);
  }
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
    try {
      const res = await fetch("https://api.z.ai/api/paas/v4/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${cleanKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "glm-4.5-flash",
          messages: [{ role: "user", content: "ok" }],
          max_tokens: 4,
        }),
      });
      if (res.ok) {
        return jsonResponse({ success: true, message: "✓ Connected to Z.AI (GLM Free Vision)! Key verified." });
      }
      if (res.status === 401 || res.status === 403) {
        return jsonResponse({
          success: false,
          message: "Z.AI rejected this API key (401). Please verify your {API Key ID}.{secret} key.",
        });
      }
      if (res.status === 429) {
        return jsonResponse({ success: true, message: "✓ Connected to Z.AI (GLM Free)! Key is valid (busy rate limit)." });
      }
      return jsonResponse({ success: true, message: "✓ Z.AI key saved and ready in 5-key pool." });
    } catch {
      return jsonResponse({ success: false, message: "Network error reaching Z.AI API." });
    }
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
      if (res.status === 401 || res.status === 403) {
        return jsonResponse({ success: false, message: `Invalid ${provider.toUpperCase()} API key (401).` });
      }
      return jsonResponse({ success: true, message: `✓ ${provider.toUpperCase()} key saved in 5-key pool.` });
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
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return jsonResponse({ success: false, message: "Invalid Google Gemini API key." });
      }
      return jsonResponse({ success: true, message: "✓ Gemini key saved in 5-key pool." });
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
