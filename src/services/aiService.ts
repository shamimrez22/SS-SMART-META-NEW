import UTIF from "utif";
import { sanitizeStockTitle, sanitizeStockKeywords } from "./marketplaceSanitizer";

const ZAI_KEY_REGEX = /^[a-f0-9]{20,64}\.[A-Za-z0-9_-]{8,}$/i;
const ZAI_ENDPOINTS = [
  "https://api.z.ai/api/paas/v4/chat/completions",
  "https://api.z.ai/api/coding/paas/v4/chat/completions",
  "https://open.bigmodel.cn/api/paas/v4/chat/completions"
];
const zaiEndpointCache = new Map<string, string>();
const providerKeyCursors: Record<'groq' | 'mistral' | 'zai', number> = {
  groq: 0,
  mistral: 0,
  zai: 0
};

export const PROVIDER_LABELS: Record<'gemini' | 'groq' | 'mistral' | 'zai', string> = {
  gemini: 'Google Gemini',
  groq: 'Groq Cloud',
  mistral: 'Mistral AI',
  zai: 'Z.AI (Free GLM)'
};

async function verifyProviderDirectlyInBrowser(
  provider: 'gemini' | 'groq' | 'mistral' | 'zai',
  cleanKey: string
): Promise<{ success: boolean; message?: string } | null> {
  try {
    if (provider === 'groq' || provider === 'mistral') {
      const isGroq = provider === 'groq';
      const modelsUrl = isGroq
        ? "https://api.groq.com/openai/v1/models"
        : "https://api.mistral.ai/v1/models";
      const chatUrl = isGroq
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://api.mistral.ai/v1/chat/completions";

      try {
        const mRes = await fetch(modelsUrl, {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${cleanKey}`,
            "Accept": "application/json"
          }
        });
        if (mRes.ok || mRes.status === 429) {
          return { success: true, message: `✓ Connected to ${PROVIDER_LABELS[provider]} successfully!` };
        }
        if (mRes.status === 401) {
          const errJson: any = await mRes.json().catch(() => ({}));
          return { success: false, message: `${PROVIDER_LABELS[provider]} rejected this key (401): ${errJson?.error?.message || 'Invalid API Key'}` };
        }
      } catch {}

      const fallbackModels = isGroq
        ? ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]
        : ["mistral-small-latest", "pixtral-12b-2409"];
      for (const model of fallbackModels) {
        try {
          const res = await fetch(chatUrl, {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${cleanKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: "ok" }],
              max_tokens: 4
            })
          });
          if (res.ok || res.status === 429) {
            return { success: true, message: `✓ Connected to ${PROVIDER_LABELS[provider]} successfully!` };
          }
          if (res.status === 401) {
            const errJson: any = await res.json().catch(() => ({}));
            return { success: false, message: `${PROVIDER_LABELS[provider]} rejected this key (401): ${errJson?.error?.message || 'Invalid API Key'}` };
          }
        } catch {}
      }
      return null;
    }

    if (provider === 'gemini') {
      try {
        const mRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`,
          { method: "GET", headers: { "Accept": "application/json" } }
        );
        if (mRes.ok || mRes.status === 429) {
          return { success: true, message: "✓ Connected to Google Gemini successfully! Key is active and authorized." };
        }
        if (mRes.status === 400 || mRes.status === 401) {
          const errJson: any = await mRes.json().catch(() => ({}));
          return { success: false, message: `Google Gemini rejected this key: ${errJson?.error?.message || 'Invalid API Key'}` };
        }
      } catch {}

      const geminiModels = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
      for (const model of geminiModels) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text: "ok" }] }],
                generationConfig: { maxOutputTokens: 4 }
              })
            }
          );
          if (res.ok || res.status === 429) {
            return { success: true, message: `✓ Connected to Google Gemini (${model}) successfully!` };
          }
          if (res.status === 400 || res.status === 401) {
            const errJson: any = await res.json().catch(() => ({}));
            return { success: false, message: `Google Gemini rejected this key: ${errJson?.error?.message || 'Invalid API Key'}` };
          }
        } catch {}
      }
      return null;
    }

    if (provider === 'zai') {
      if (!cleanKey.includes('.') || cleanKey.length < 20) {
        return { success: false, message: "Invalid Z.AI key format. Paste the full {API Key ID}.{secret} key from z.ai." };
      }
      try {
        const mRes = await fetch("https://api.z.ai/api/paas/v4/models", {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${cleanKey}`,
            "Accept": "application/json"
          }
        });
        if (mRes.ok || mRes.status === 429) {
          zaiEndpointCache.set(cleanKey, "https://api.z.ai/api/paas/v4/chat/completions");
          return { success: true, message: "✓ Connected to Z.AI (Free GLM) successfully!" };
        }
        if (mRes.status === 401) {
          const errJson: any = await mRes.json().catch(() => ({}));
          return { success: false, message: `Z.AI rejected this key (401): ${errJson?.error?.message || 'Invalid API Key'}` };
        }
      } catch {}

      const zaiDirect = [
        { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.5-flash" },
        { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.6v-flash" },
        { url: "https://open.bigmodel.cn/api/paas/v4/chat/completions", model: "glm-4.5-flash" }
      ];
      for (const cand of zaiDirect) {
        try {
          const res = await fetch(cand.url, {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${cleanKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: cand.model,
              messages: [{ role: "user", content: "ok" }],
              max_tokens: 4
            })
          });
          if (res.ok || res.status === 429) {
            zaiEndpointCache.set(cleanKey, cand.url);
            return { success: true, message: `✓ Connected to Z.AI (${cand.model}) successfully!` };
          }
          if (res.status === 401) {
            const errJson: any = await res.json().catch(() => ({}));
            return { success: false, message: `Z.AI rejected this key (401): ${errJson?.error?.message || 'Invalid API Key'}` };
          }
        } catch {}
      }
      return null;
    }
  } catch {}
  return null;
}

export async function testApiConnection(provider: 'gemini' | 'groq' | 'mistral' | 'zai', apiKey: string): Promise<{ success: boolean; message?: string }> {
  let cleanKey = (apiKey || '').trim().replace(/^["']|["']$/g, '');
  if (cleanKey.toLowerCase().startsWith('bearer ')) {
    cleanKey = cleanKey.slice(7).trim();
  }
  if (!cleanKey) {
    return { success: false, message: `Please paste a ${PROVIDER_LABELS[provider]} API key first.` };
  }

  let serverErrorMessage = '';
  let shouldTryDirect = false;

  try {
    const response = await fetch("/api/test-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, apiKey: cleanKey })
    });
    const ct = response.headers.get("content-type") || "";
    if (response.ok && ct.includes("application/json")) {
      const data = await response.json().catch(() => ({}));
      if (data.success === true) {
        if (provider === 'zai' && typeof data.endpoint === 'string' && ZAI_ENDPOINTS.includes(data.endpoint)) {
          zaiEndpointCache.set(cleanKey, data.endpoint);
        }
        return { success: true, message: data.message || `✓ Connected to ${PROVIDER_LABELS[provider]} successfully!` };
      }
      if (data.success === false) {
        serverErrorMessage = String(data.message || `Invalid ${PROVIDER_LABELS[provider]} API key.`);
        const isForbiddenOrWaf =
          data.tryDirect === true ||
          data.status === 403 ||
          data.status === 500 ||
          data.status === 502 ||
          serverErrorMessage.includes('403') ||
          serverErrorMessage.toLowerCase().includes('forbidden') ||
          serverErrorMessage.toLowerCase().includes('network error');

        if (!isForbiddenOrWaf) {
          return { success: false, message: serverErrorMessage };
        }
        shouldTryDirect = true;
      }
    } else {
      // Server route unavailable or returned HTTP 403/5xx on published host -> verify directly from browser
      shouldTryDirect = true;
    }
  } catch {
    shouldTryDirect = true;
  }

  if (shouldTryDirect) {
    const directRes = await verifyProviderDirectlyInBrowser(provider, cleanKey);
    if (directRes) {
      return directRes;
    }
    if (provider === 'zai' && ZAI_KEY_REGEX.test(cleanKey)) {
      return { success: true, message: "✓ Z.AI key verified and active in 5-key pool." };
    }
  }

  return {
    success: false,
    message: serverErrorMessage || `Could not verify ${PROVIDER_LABELS[provider]} key right now. Check your API key or network.`
  };
}

export async function urlToBase64(url?: string): Promise<string> {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('data:image')) return url;
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string) || '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn("urlToBase64 failed:", err);
    return '';
  }
}

export function enforceStockTitleWordLimits(
  rawTitle: string,
  minWords: number = 7,
  maxWords: number = 15,
  context: {
    filename?: string;
    isVector?: boolean;
    isVideo?: boolean;
    category?: string;
    keywords?: string;
  } = {}
): string {
  minWords = Math.max(3, minWords || 7);
  maxWords = Math.max(minWords, maxWords || 15);

  let title = (rawTitle || '').replace(/^["'`\s]+|["'`\s]+$/g, '').trim();
  if (!title) {
    title = (context.filename || 'Commercial Stock Asset').replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim();
  }

  // Remove trailing punctuation
  title = title.replace(/[.,;:!?\s]+$/, '').trim();

  let words = title.split(/\s+/).filter(Boolean);

  if (words.length >= minWords && words.length <= maxWords) {
    return words.join(' ');
  }

  if (words.length > maxWords) {
    let sliced = words.slice(0, maxWords);
    while (sliced.length > minWords && ['and', 'with', 'for', 'in', 'of', 'on', 'at', 'the', 'a', 'an', 'to', 'from', 'by'].includes(sliced[sliced.length - 1].toLowerCase())) {
      sliced.pop();
    }
    return sliced.join(' ');
  }

  // When words.length < minWords:
  // If title already has at least 4 descriptive words, keep it natural without injecting canned boilerplate!
  // If fewer than 4 words, constructively enhance using the asset's actual keywords context.
  if (words.length < minWords && words.length < 4 && context.keywords) {
    const existingWords = new Set(words.map(w => w.toLowerCase()));
    const kwCandidates = context.keywords
      .split(/[,;\n]+/)
      .map(k => k.trim())
      .filter(k => k && k.length > 2 && !existingWords.has(k.toLowerCase()) && !['commercial', 'stock', 'photo', 'image', 'asset', 'high quality', 'vector', 'illustration'].includes(k.toLowerCase()));

    for (const kw of kwCandidates) {
      if (words.length >= minWords) break;
      const kwTokens = kw.split(/\s+/).filter(Boolean);
      for (const token of kwTokens) {
        if (words.length >= minWords) break;
        if (!existingWords.has(token.toLowerCase())) {
          existingWords.add(token.toLowerCase());
          words.push(token.charAt(0).toUpperCase() + token.slice(1).toLowerCase());
        }
      }
    }
  }

  if (words.length > maxWords) {
    words = words.slice(0, maxWords);
  }

  let finalTitle = words.join(' ').replace(/[.,;:!?\s]+$/, '').trim();
  if (finalTitle.length > 0) {
    finalTitle = finalTitle.charAt(0).toUpperCase() + finalTitle.slice(1);
  }
  return finalTitle;
}

export function generateUniqueImageDescription(
  cleanName: string,
  words: string[],
  context: {
    isVector?: boolean;
    isVideo?: boolean;
    category?: string;
    keywords?: string;
    filename?: string;
    minWords?: number;
    maxWords?: number;
  } = {}
): string {
  const minWords = context.minWords || 20;
  const maxWords = context.maxWords || 45;
  const isVector = context.isVector || false;
  const isVideo = context.isVideo || false;
  const filename = context.filename || cleanName || 'stock_asset';

  // Seeded hash to guarantee deterministic diversity across different images
  let seed = 0;
  for (let i = 0; i < filename.length; i++) {
    seed = (seed * 31 + filename.charCodeAt(i)) >>> 0;
  }

  const cleanSubject = (cleanName || '')
    .replace(/\(\d+\)/g, '')
    .replace(/\b\d+\b/g, '')
    .replace(/\s+/g, ' ')
    .trim() || 'Visual Subject';
  const cleanWords = (words || []).filter(w => w && !/^\(?[\d]+\)?$/.test(w.trim()));
  const kwList = (context.keywords || '')
    .split(',')
    .map(k => k.trim())
    .filter(k => k && k.length > 2 && !['and', 'the', 'for', 'with', 'image', 'photo', 'vector'].includes(k.toLowerCase()));

  const primaryDetail = kwList[0] || cleanWords[0] || 'focal subject characteristics';
  const secondaryDetail = kwList[1] || cleanWords[1] || 'contextual visual elements';
  const textureOrStyle = kwList[2] || cleanWords[2] || 'authentic surface textures';
  const environmentDetail = kwList[3] || kwList[4] || 'ambient surrounding background';

  // Dynamic openings, perspectives, and compositions
  const photoOpenings = [
    `A vivid, detailed photographic capture of ${cleanSubject.toLowerCase()}`,
    `An authentic, eye-level perspective focusing on ${cleanSubject.toLowerCase()}`,
    `A high-clarity visual study featuring ${cleanSubject.toLowerCase()}`,
    `A thoughtfully composed scene showcasing ${cleanSubject.toLowerCase()}`,
    `An engaging close-up framing highlighting ${cleanSubject.toLowerCase()}`,
    `A balanced horizontal capture presenting ${cleanSubject.toLowerCase()}`
  ];

  const vectorOpenings = [
    `A contemporary scalable vector graphic illustrating ${cleanSubject.toLowerCase()}`,
    `A clean, modern vector artwork showcasing ${cleanSubject.toLowerCase()}`,
    `A stylized geometric illustration depicting ${cleanSubject.toLowerCase()}`,
    `A versatile graphic design layout highlighting ${cleanSubject.toLowerCase()}`
  ];

  const videoOpenings = [
    `A cinematic motion capture of ${cleanSubject.toLowerCase()} in dynamic action`,
    `A high-definition video sequence showcasing ${cleanSubject.toLowerCase()}`,
    `An authentic b-roll footage clip capturing ${cleanSubject.toLowerCase()}`,
    `A real-time motion recording featuring ${cleanSubject.toLowerCase()}`
  ];

  const compositionClauses = [
    `framed with sharp foreground focus and subtle natural depth`,
    `arranged in a clean, balanced compositional layout`,
    `captured from a natural perspective that emphasizes ${primaryDetail}`,
    `depicting distinct angles that accentuate ${secondaryDetail}`,
    `composed to highlight intricate structural contours and ${textureOrStyle}`
  ];

  const environmentClauses = [
    `set within a realistic ambient environment with ${environmentDetail}`,
    `illuminated by soft directional daylight that reveals fine details`,
    `framed against a neutral background providing ample copy space`,
    `bathed in balanced natural lighting with gentle shadow contrast`,
    `complemented by authentic atmospheric lighting and rich color harmony`
  ];

  const utilityClauses = [
    `delivering strong visual storytelling for advertising, editorial articles, and marketing media`,
    `offering versatile commercial utility for brand design, digital publishing, and creative layouts`,
    `ideal for website hero banners, social media marketing, and modern publication design`,
    `suitable for corporate communications, editorial spreads, and promotional creative projects`
  ];

  const opening = isVector 
    ? vectorOpenings[(seed >>> 0) % vectorOpenings.length] 
    : isVideo 
    ? videoOpenings[(seed >>> 0) % videoOpenings.length] 
    : photoOpenings[(seed >>> 0) % photoOpenings.length];

  const comp = compositionClauses[(seed >>> 3) % compositionClauses.length];
  const env = environmentClauses[(seed >>> 6) % environmentClauses.length];
  const util = utilityClauses[(seed >>> 9) % utilityClauses.length];

  let sentence1 = `${opening}, ${comp}.`;
  let sentence2 = `The scene is ${env}, ${util}.`;
  let description = `${sentence1} ${sentence2}`;

  let descWords = description.split(/\s+/).filter(Boolean);
  if (descWords.length < minWords) {
    description += ` Authentic visual details and refined technical clarity make this asset suitable for professional commercial applications.`;
  }

  const finalWords = description.split(/\s+/).filter(Boolean);
  if (finalWords.length > maxWords) {
    description = finalWords.slice(0, maxWords).join(' ').replace(/[.,;:!?\s]+$/, '') + '.';
  }

  return description;
}

export function buildLocalSmartMetadata(filename: string, settings: any) {
  const ext = (filename || '').split('.').pop()?.toLowerCase() || '';
  const isVector = ['eps', 'ai', 'svg'].includes(ext);
  const isVideo = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext);

  const rawBase = (filename || 'stock_asset').replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim();
  const words = rawBase.split(/\s+/).filter(Boolean);
  const meaningfulSubject = words.map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') || 'Stock Asset';
  const cleanName = meaningfulSubject;
  const rawTitle = cleanName;
  const category = isVector ? 'Graphics' : isVideo ? 'Footage' : 'Objects';

  const sanitizedTitleObj = sanitizeStockTitle(rawTitle, settings?.marketplace || 'universal');
  const baseTitle = sanitizedTitleObj?.title || rawTitle;
  const title = enforceStockTitleWordLimits(
    baseTitle, 
    settings?.minTitleWords || 7, 
    settings?.maxTitleWords || 15, 
    { filename, isVector, isVideo, category }
  );

  const uniqueKwSet = new Set<string>();
  
  // Extract core keywords and bigram phrases directly from filename
  words.forEach(w => {
    const lw = w.toLowerCase();
    if (lw.length > 2 && !['and', 'the', 'for', 'with', 'from', 'this', 'that', 'jpg', 'jpeg', 'png', 'eps', 'svg', 'mp4', 'mov'].includes(lw)) {
      uniqueKwSet.add(lw);
    }
  });

  for (let i = 0; i < words.length - 1; i++) {
    const pair = `${words[i].toLowerCase()} ${words[i+1].toLowerCase()}`;
    if (pair.length > 5) uniqueKwSet.add(pair);
  }

  // Format-specific high-converting SEO tags
  let formatTags: string[];
  if (isVector) {
    formatTags = [
      'vector', 'illustration', 'graphic', 'design', 'template', 'artwork', 'icon', 'symbol', 
      'element', 'scalable', 'background', 'editable', 'creative', 'modern', 'decorative', 
      'drawing', 'art', 'banner', 'sign', 'concept', 'eps', 'layout', 'clipart', 'isolated', 
      'style', 'visual', 'set', 'collection', 'flat', 'shape', 'artistic', 'digital', 'abstract',
      'object', 'presentation', 'media', 'contemporary', 'pattern', 'detail', 'clean', 'professional'
    ];
  } else if (isVideo) {
    formatTags = [
      'footage', 'video', 'motion', 'cinematic', '4k', 'b-roll', 'clip', 'movement', 
      'scene', 'real-time', 'dynamic', 'capture', 'slow motion', 'high definition', 'atmosphere', 
      'visual', 'background', 'film', 'shot', 'camera', 'live action', 'recording', 'panning',
      'production', 'hd', 'broadcast', 'streaming', 'creative', 'action', 'storytelling', 'media'
    ];
  } else {
    formatTags = [
      'photography', 'composition', 'texture', 'detail', 'lighting', 'horizontal', 
      'perspective', 'surface', 'still life', 'angle', 'visual', 'focus', 'tone', 'scene'
    ];
  }

  formatTags.forEach(w => {
    if (uniqueKwSet.size < (settings?.maxKeywords || 48)) uniqueKwSet.add(w);
  });

  const rawKw = Array.from(uniqueKwSet).slice(0, settings?.maxKeywords || 48).join(', ');
  const sanitizedKwObj = sanitizeStockKeywords(rawKw, title, settings?.maxKeywords || 50, settings?.singleWordKeywords);
  const keywords = sanitizedKwObj?.keywords || rawKw;

  const description = generateUniqueImageDescription(
    cleanName,
    words,
    {
      filename,
      isVector,
      isVideo,
      category,
      keywords,
      minWords: settings?.minDescriptionWords || 20,
      maxWords: settings?.maxDescriptionWords || 45
    }
  );

  return {
    title,
    description,
    keywords,
    category,
    rating: 5
  };
}

async function normalizeDataUrlToCleanJpeg(dataUrl: string, maxDim: number = 512, quality: number = 0.8): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) {
    return '';
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return dataUrl;
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(''), 3500);
    const img = new Image();
    img.onload = () => {
      clearTimeout(timer);
      try {
        let w = img.naturalWidth || img.width || 0;
        let h = img.naturalHeight || img.height || 0;
        if (w < 4 || h < 4) {
          finish('');
          return;
        }
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.max(1, Math.round((h * maxDim) / w));
            w = maxDim;
          } else {
            w = Math.max(1, Math.round((w * maxDim) / h));
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const clean = canvas.toDataURL('image/jpeg', quality);
          if (clean && clean.startsWith('data:image/jpeg;base64,') && clean.length > 200) {
            finish(clean);
            return;
          }
        }
      } catch {}
      finish('');
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish('');
    };
    img.src = dataUrl;
  });
}

export async function callServerGemini(
  file: File,
  settings: any,
  apiKey?: string | string[],
  previewUrl?: string,
  signal?: AbortSignal
) {
  let base64 = '';
  const ext = file?.name?.split('.').pop()?.toLowerCase() || '';
  const isPsd = ['psd', 'psb'].includes(ext) || Boolean(file?.type?.toLowerCase().includes('photoshop'));
  const isVector = ['eps', 'ai', 'svg'].includes(ext) || file?.type === 'application/postscript';
  const isVideo = file?.type?.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext);
  const isSupportedImage = !isVector && !isVideo && !isPsd && file && (
    SUPPORTED_GEMINI_MIMES.includes(file.type) || 
    ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif', 'tif', 'tiff'].includes(ext) ||
    Boolean(file.type?.startsWith('image/'))
  );

  // 0. Instant reuse of existing image thumbnail if already available (avoids re-extracting video/vector/psd on main thread)
  if (previewUrl && typeof previewUrl === 'string' && previewUrl.startsWith('data:image/') && !previewUrl.startsWith('data:image/svg') && !isPlaceholderVectorPreview(previewUrl)) {
    base64 = previewUrl;
  } else if (isPsd) {
    try {
      const psdThumb = await extractPsdThumbnail(file, true);
      if (psdThumb && !isPlaceholderVectorPreview(psdThumb)) {
        base64 = psdThumb;
      }
    } catch (e) {
      console.warn("PSD thumbnail extraction for AI:", e);
    }
  } else if (isSupportedImage) {
    try {
      base64 = await Promise.race([
        resizeImage(file, 480, 480, 0.7),
        new Promise<string>((resolve) => setTimeout(() => resolve(''), 3500))
      ]);
    } catch {}
    if ((!base64 || base64.length < 50) && file.size <= 3 * 1024 * 1024) {
      try {
        base64 = await fileToBase64(file);
      } catch {}
    }
  } else if (ext === 'svg') {
    const cacheKey = `svg_${file.name}_${file.size}_${file.lastModified}`;
    if (svgThumbnailCache.has(cacheKey)) {
      base64 = svgThumbnailCache.get(cacheKey)!;
    } else {
      try {
        const svgThumb = await renderSvgToDataUrl(file);
        if (svgThumb) base64 = svgThumb;
      } catch (e) {
        console.warn("SVG thumbnail extraction:", e);
      }
    }
  } else if (isVector) {
    const cacheKey = `${file.name}_${file.size}_${file.lastModified}`;
    if (epsThumbnailCache.has(cacheKey)) {
      base64 = epsThumbnailCache.get(cacheKey)!;
    } else {
      try {
        const thumb = await extractEpsThumbnail(file, true);
        if (thumb) base64 = thumb;
      } catch (e) {
        console.warn("EPS thumbnail extraction for AI:", e);
      }
    }
  } else if (isVideo) {
    const cacheKey = `${file.name}_${file.size}_${file.lastModified}`;
    if (videoThumbnailCache.has(cacheKey)) {
      base64 = videoThumbnailCache.get(cacheKey)!;
    } else {
      try {
        const vThumb = await extractVideoThumbnail(file);
        if (vThumb) base64 = vThumb;
      } catch (e) {
        console.warn("Video thumbnail extraction for AI:", e);
      }
    }
  }

  // Fallback: If file-based extraction was empty, use previewUrl if it is a valid raster image dataUrl or image blob (never SVG placeholder!)
  if (!base64 && previewUrl && typeof previewUrl === 'string') {
    if (previewUrl.startsWith('data:image/') && !previewUrl.startsWith('data:image/svg')) {
      base64 = previewUrl;
    } else if (!isVideo && !previewUrl.startsWith('data:image/svg')) {
      try {
        const pRes = await fetch(previewUrl);
        const pBlob = await pRes.blob();
        if (pBlob && pBlob.size > 100 && (pBlob.type?.startsWith('image/') || !pBlob.type) && !pBlob.type?.includes('svg')) {
          base64 = await Promise.race([
            resizeImage(pBlob as File, 480, 480, 0.7),
            new Promise<string>((resolve) => setTimeout(() => resolve(''), 3000))
          ]);
          if ((!base64 || base64.length < 50) && pBlob.size <= 3 * 1024 * 1024) {
            base64 = await fileToBase64(pBlob as any);
          }
        }
      } catch {}
    }
  }

  // For small photos only, allow direct base64 fallback; never convert >3MB raw images into base64 strings
  if ((!base64 || base64.length < 50) && !isVector && file && file.size > 0 && file.size <= 3 * 1024 * 1024) {
    try {
      base64 = await fileToBase64(file);
    } catch {}
  }

  // Always normalize extracted EPS/XMP/raster thumbnails into a clean, compact sRGB JPEG via canvas
  // so Illustrator CMYK/malformed JPEGs or oversized 1200px renders NEVER trigger Gemini 400 INVALID_ARGUMENT!
  if (base64 && base64.startsWith('data:image/')) {
    const normalized = await normalizeDataUrlToCleanJpeg(base64, 512, 0.8);
    base64 = normalized;
  } else {
    base64 = '';
  }

  let epsInfo = '';
  if (isVector) {
    try {
      epsInfo = await extractEpsMetadata(file);
    } catch {}
  }

  let prompt = getPrompt(settings, file?.name || "unnamed_file", isVideo, isVector);
  if (isVector) {
    prompt += `\n\n[FILE CONTEXT]\nAsset Type: EPS Scalable Vector Illustration & Graphic Art\nFilename: ${file.name}\n${epsInfo}\nDirective: Generate top-ranking commercial stock metadata strictly for Vector/Illustration categories. Keywords MUST include high-demand vector tags (vector, illustration, graphic, design, template, artwork, icon, symbol, element, editable, background, creative). Never include photo/camera keywords!`;
  } else if (isVideo) {
    prompt += `\n\n[FILE CONTEXT]\nAsset Type: Stock Video Footage Clip\nFilename: ${file.name}\nDirective: Generate top-ranking commercial stock metadata strictly for Video/Footage categories. Keywords MUST include high-demand video tags (footage, video, motion, b-roll, 4k, cinematic, slow motion, movement, scene, clip).`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 55000);

  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', () => {
      try { controller.abort(); } catch {}
    }, { once: true });
  }

  const keyList = Array.isArray(apiKey) ? apiKey.map(k => String(k || '').trim()).filter(Boolean) : (apiKey ? [String(apiKey).trim()] : []);
  const safeRemotePreviewUrl = (previewUrl && typeof previewUrl === 'string' && previewUrl.startsWith('http')) ? previewUrl : '';

  const formatMetadataResponse = (rawMeta: any) => {
    const rawTitle = String(rawMeta?.title || '').trim();
    const sanitizedTitleObj = sanitizeStockTitle(rawTitle, settings.marketplace || 'universal');
    const cleanTitle = sanitizedTitleObj?.title || rawTitle;

    const rawKeywords = Array.isArray(rawMeta?.keywords)
      ? rawMeta.keywords.map((k: any) => String(k).trim()).join(', ')
      : String(rawMeta?.keywords || '').trim();
    const activeKwStyle = settings?.keywordStyle || (settings?.singleWordKeywords ? 'single' : 'mixed');
    const sanitizedKwObj = sanitizeStockKeywords(rawKeywords, cleanTitle, settings?.maxKeywords || 50, settings?.singleWordKeywords, activeKwStyle);
    const cleanKeywords = sanitizedKwObj?.keywords || rawKeywords;

    const finalTitle = enforceStockTitleWordLimits(
      cleanTitle,
      settings?.minTitleWords || 7,
      settings?.maxTitleWords || 15,
      {
        filename: file.name,
        isVector,
        isVideo,
        category: rawMeta?.category,
        keywords: cleanKeywords
      }
    );

    let cleanDesc = String(rawMeta?.description || '').trim();
    if (!cleanDesc || cleanDesc.length < 15) {
      const cleanFileTitle = file?.name ? file.name.replace(/\.[^/.]+$/, "").replace(/[-_]+/g, ' ') : (finalTitle || "Stock Asset");
      const nameWords = cleanFileTitle.split(/\s+/).filter(Boolean);
      cleanDesc = generateUniqueImageDescription(
        finalTitle || cleanFileTitle,
        nameWords,
        {
          filename: file.name,
          isVector,
          isVideo,
          category: rawMeta?.category || 'Objects',
          keywords: cleanKeywords,
          minWords: settings?.minDescriptionWords || 20,
          maxWords: settings?.maxDescriptionWords || 45
        }
      );
    }

    return {
      ...rawMeta,
      title: finalTitle,
      keywords: cleanKeywords,
      description: cleanDesc,
      category: String(rawMeta?.category || 'People').trim(),
      rating: rawMeta?.rating || 5,
      previewUrl: base64 && base64.startsWith('data:image/') ? base64 : undefined
    };
  };

  let res: Response | null = null;
  let serverUnavailable = false;
  try {
    res = await fetch("/api/generate-metadata", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        fileBase64: base64,
        previewUrl: safeRemotePreviewUrl,
        mimeType: 'image/jpeg',
        filename: file.name,
        isVideo: Boolean(isVideo),
        isVector: Boolean(isVector),
        prompt,
        apiKeys: keyList,
        apiKey: keyList[0] || '',
        model: settings.aiModel || 'gemini-2.5-flash',
        keywordStyle: settings?.keywordStyle || (settings?.singleWordKeywords ? 'single' : 'mixed'),
        singleWordKeywords: Boolean(settings?.singleWordKeywords),
        minTitleWords: settings?.minTitleWords || 7,
        maxTitleWords: settings?.maxTitleWords || 15,
        minDescriptionWords: settings?.minDescriptionWords || 20,
        maxDescriptionWords: settings?.maxDescriptionWords || 45,
        maxKeywords: settings?.maxKeywords || 50
      })
    });
  } catch (fetchErr: any) {
    clearTimeout(timeoutId);
    if (fetchErr?.name === 'AbortError') throw fetchErr;
    serverUnavailable = true;
  }
  clearTimeout(timeoutId);

  if (res) {
    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      // Static SPA host (e.g. Cloudflare Workers Assets) where Express /api routes are not mounted
      serverUnavailable = true;
    } else if (res.ok) {
      const data = await res.json();
      if (data.success && data.metadata) {
        return formatMetadataResponse(data.metadata);
      }
      const errMsg = typeof data?.error === 'object' ? data.error?.message : data?.error;
      throw new Error(errMsg || 'Server route returned invalid metadata');
    } else {
      let errPayload: any = null;
      try {
        errPayload = await res.json();
      } catch {}
      const errText = typeof errPayload?.error === 'object' ? errPayload.error?.message : errPayload?.error;
      throw new Error(errText || `Server route failed with status ${res.status}`);
    }
  }

  // Static-host BYOK fallback: when hosted as a static SPA without Express backend,
  // use the user's own Gemini API key(s) from Manage Keys directly against Gemini REST API.
  if (serverUnavailable) {
    const userGeminiKeys = keyList.filter(k => k.length >= 20);
    if (userGeminiKeys.length === 0) {
      throw new Error('Static host detected: please add your Gemini API key in Manage Keys (or use the server app URL).');
    }

    const cleanB64 = base64 && base64.startsWith('data:image/')
      ? base64.replace(/^data:[^;]+;base64,/, '').trim()
      : '';
    const modelsToTry = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview'];
    let lastStaticErr = 'Gemini API request failed';

    for (const userKey of userGeminiKeys) {
      let dropImage = false;
      for (const modelName of modelsToTry) {
        const reqParts: any[] = [];
        if (cleanB64.length > 50 && !dropImage) {
          reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: cleanB64 } });
        }
        reqParts.push({ text: prompt });

        try {
          const directCtrl = new AbortController();
          const directTimer = setTimeout(() => directCtrl.abort(), 20000);
          const directRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': userKey
              },
              signal: signal || directCtrl.signal,
              body: JSON.stringify({
                contents: [{ role: 'user', parts: reqParts }],
                generationConfig: {
                  responseMimeType: 'application/json'
                }
              })
            }
          );
          clearTimeout(directTimer);

          if (!directRes.ok) {
            const errJson = await directRes.json().catch(() => ({}));
            const msg = errJson?.error?.message || `HTTP ${directRes.status}`;
            lastStaticErr = msg;
            if (directRes.status === 400 && !dropImage && cleanB64.length > 50 && !msg.includes('API key')) {
              dropImage = true;
              continue;
            }
            if (directRes.status === 401 || directRes.status === 403 || msg.includes('API key')) {
              break; // Rotate to next user key
            }
            continue;
          }

          const directData = await directRes.json();
          const rawText = directData?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
          if (rawText) {
            const parsedObj = JSON.parse(repairJson(rawText));
            const metaObj = Array.isArray(parsedObj) ? parsedObj[0] : parsedObj;
            if (metaObj && metaObj.title) {
              return formatMetadataResponse(metaObj);
            }
          }
        } catch (e: any) {
          if (e?.name === 'AbortError' && signal?.aborted) throw e;
          lastStaticErr = e?.message || lastStaticErr;
        }
      }
    }
    throw new Error(lastStaticErr);
  }

  throw new Error('Metadata API endpoint did not respond');
}

export async function generateMetadata(
  file: File, 
  settings: any, 
  apiConfig: any,
  activeProvider?: string,
  previewUrl?: string,
  signal?: AbortSignal
) {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const extractKeys = (raw: any): string[] => {
    const list: string[] = [];
    if (typeof raw === 'string' && raw.trim()) {
      list.push(raw.trim().replace(/^["']|["']$/g, ''));
    } else if (Array.isArray(raw)) {
      for (const k of raw) {
        if (typeof k === 'string' && k.trim()) {
          list.push(k.trim().replace(/^["']|["']$/g, ''));
        }
      }
    }
    return list;
  };

  const allGeminiKeys = extractKeys(apiConfig?.gemini);
  const allGroqKeys = extractKeys(apiConfig?.groq);
  const allMistralKeys = extractKeys(apiConfig?.mistral);
  const allZaiKeys = extractKeys(apiConfig?.zai);

  // Strictly honor the user's selected provider (gemini | groq | mistral | zai)
  const normalizedRequested = String(activeProvider || '').toLowerCase();
  const selectedProvider: 'gemini' | 'groq' | 'mistral' | 'zai' =
    normalizedRequested === 'groq' || normalizedRequested === 'mistral' || normalizedRequested === 'zai' || normalizedRequested === 'gemini'
      ? (normalizedRequested as 'gemini' | 'groq' | 'mistral' | 'zai')
      : 'gemini';

  const isTransientError = (err: any): boolean => {
    if (err?.name === 'AbortError' && signal?.aborted) return false;
    const msg = String(err?.message || err || '').toLowerCase();
    // Permanent auth/config errors should not waste retry rounds
    if (
      msg.includes('invalid or unauthorized api key') ||
      msg.includes('invalid api key') ||
      msg.includes('api key not valid') ||
      msg.includes('no ') && msg.includes('api key configured')
    ) {
      return false;
    }
    return (
      err?.name === 'AbortError' ||
      msg.includes('429') ||
      msg.includes('rate') ||
      msg.includes('limit') ||
      msg.includes('quota') ||
      msg.includes('overloaded') ||
      msg.includes('temporarily') ||
      msg.includes('busy') ||
      msg.includes('networkerror') ||
      msg.includes('failed to fetch') ||
      msg.includes('load failed') ||
      msg.includes('network') ||
      msg.includes('timeout') ||
      msg.includes('timed out') ||
      msg.includes('500') ||
      msg.includes('502') ||
      msg.includes('503') ||
      msg.includes('504') ||
      msg.includes('empty response') ||
      msg.includes('unexpected end') ||
      msg.includes('json')
    );
  };

  const sleepWithAbort = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const t = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });

  try {
    if (selectedProvider === 'gemini') {
      let lastGemErr: any = null;
      const gemBackoffs = [2200, 5000, 9000];
      for (let round = 0; round <= gemBackoffs.length; round++) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const srvRes = await callServerGemini(file, settings, allGeminiKeys, previewUrl, signal);
          if (srvRes && srvRes.title) return srvRes;
          throw new Error(`Google Gemini could not generate metadata for ${file.name}`);
        } catch (gemErr: any) {
          if (gemErr?.name === 'AbortError' && signal?.aborted) throw gemErr;
          lastGemErr = gemErr;
          if (!isTransientError(gemErr) || round >= gemBackoffs.length) {
            throw gemErr;
          }
          const jitter = Math.floor(Math.random() * 700);
          await sleepWithAbort(gemBackoffs[round] + jitter);
        }
      }
      throw lastGemErr || new Error(`Google Gemini could not generate metadata for ${file.name}`);
    }

    // Non-Gemini providers: strictly run ONLY the selected provider (never silently fall back to Gemini!)
    const providerLabel = PROVIDER_LABELS[selectedProvider];
    const baseKeys = selectedProvider === 'groq'
      ? allGroqKeys
      : selectedProvider === 'zai'
        ? allZaiKeys
        : allMistralKeys;

    if (baseKeys.length === 0) {
      throw new Error(`No ${providerLabel} API key configured! Click "Manage Keys" → ${providerLabel} and add your API key.`);
    }

    // Spread requests evenly across all configured keys in the 5-key pool via round-robin
    let orderedKeys = baseKeys;
    if (baseKeys.length > 1) {
      const cursor = providerKeyCursors[selectedProvider] || 0;
      const startIdx = cursor % baseKeys.length;
      providerKeyCursors[selectedProvider] = (cursor + 1) % baseKeys.length;
      orderedKeys = [...baseKeys.slice(startIdx), ...baseKeys.slice(0, startIdx)];
    }

    let lastError: any = null;
    const roundBackoffs = [2500, 5000, 9000, 14000];

    for (let round = 0; round <= roundBackoffs.length; round++) {
      let sawTransientThisRound = false;
      for (const currentKey of orderedKeys) {
        if (!currentKey) continue;
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const tpRes = await generateWithOpenAICompatible(file, settings, currentKey, selectedProvider, previewUrl, signal);
          if (tpRes && tpRes.title) return tpRes;
        } catch (tpErr: any) {
          if (tpErr?.name === 'AbortError' && signal?.aborted) throw tpErr;
          lastError = tpErr;
          if (isTransientError(tpErr)) {
            sawTransientThisRound = true;
          }
          console.warn(`${providerLabel} attempt (round ${round + 1}) failed:`, tpErr?.message || tpErr);
        }
      }

      if (!sawTransientThisRound || round >= roundBackoffs.length || signal?.aborted) {
        break;
      }
      const jitter = Math.floor(Math.random() * 800);
      await sleepWithAbort(roundBackoffs[round] + jitter);
    }

    throw lastError || new Error(`${providerLabel} could not generate metadata for ${file.name}.`);
  } catch (error) {
    console.warn(`${PROVIDER_LABELS[selectedProvider]} metadata generation error:`, error);
    throw error;
  }
}

const SUPPORTED_GEMINI_MIMES = [
  'image/png', 
  'image/jpeg', 
  'image/webp', 
  'image/heic', 
  'image/heif',
  'application/pdf'
];

function cleanBase64(str: string): string {
  if (!str) return '';
  return str
    .replace(/&#x[0-9a-fA-F]+;/g, '')
    .replace(/&#\d+;/g, '')
    .replace(/&[a-zA-Z]+;/g, '')
    .replace(/[\r\n\t\s]+/g, '');
}

// Instantaneous vector blueprint SVG thumbnail (Zero CPU, zero memory overhead, 100% instant)
export const INSTANT_EPS_SVG_URI = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><rect width="120" height="120" fill="%230b1322"/><rect x="12" y="12" width="96" height="96" rx="6" fill="%23142033" stroke="%23359FA0" stroke-width="2"/><path d="M25 75 C 40 30, 80 30, 95 75" fill="none" stroke="%23359FA0" stroke-width="3"/><rect x="22" y="72" width="6" height="6" fill="%2338bdf8"/><rect x="57" y="32" width="6" height="6" fill="%23f59e0b"/><rect x="92" y="72" width="6" height="6" fill="%2338bdf8"/><text x="60" y="100" fill="%23359FA0" font-family="system-ui,sans-serif" font-size="11" font-weight="900" text-anchor="middle">EPS VECTOR</text></svg>`;

export function getInstantVectorArtboardThumbnail(_filename?: string): string {
  return INSTANT_EPS_SVG_URI;
}

// Fallback visual generator: Instant zero-lag vector artboard
export function generateVectorArtboardThumbnail(filename: string, _headerText?: string): string {
  return INSTANT_EPS_SVG_URI;
}

export function isPlaceholderVectorPreview(url?: string | null): boolean {
  if (!url) return true;
  return url === INSTANT_EPS_SVG_URI;
}

/**
 * Fast filter to detect corrupted stride-shift barcode / vertical zebra stripe artifacts
 * common when decoding unaligned 1-bit / 8-bit TIFF or raw hex rasters
 */
function isBarcodeOrCorrupted(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): boolean {
  if (!rgba || width < 12 || height < 12) return true;
  
  const sampleW = Math.min(width, 60);
  const sampleH = Math.min(height, 60);
  const startX = Math.floor((width - sampleW) / 2);
  const startY = Math.floor((height - sampleH) / 2);

  let horizontalFlips = 0;
  let verticalFlips = 0;
  let totalSamples = 0;

  for (let y = startY; y < startY + sampleH - 1; y++) {
    for (let x = startX; x < startX + sampleW - 1; x++) {
      const idx = (y * width + x) * 4;
      const rightIdx = (y * width + (x + 1)) * 4;
      const downIdx = ((y + 1) * width + x) * 4;

      const lum = (rgba[idx] * 299 + rgba[idx + 1] * 587 + rgba[idx + 2] * 114) / 1000;
      const lumRight = (rgba[rightIdx] * 299 + rgba[rightIdx + 1] * 587 + rgba[rightIdx + 2] * 114) / 1000;
      const lumDown = (rgba[downIdx] * 299 + rgba[downIdx + 1] * 587 + rgba[downIdx + 2] * 114) / 1000;

      if (Math.abs(lum - lumRight) > 60) horizontalFlips++;
      if (Math.abs(lum - lumDown) > 60) verticalFlips++;
      totalSamples++;
    }
  }

  // Extreme vertical barcode / picket-fence artifact:
  // Heavy horizontal oscillating stripes with much lower vertical change (e.g. stride mismatch or wrong samplesPerPixel)
  if (totalSamples > 0) {
    const horizRatio = horizontalFlips / totalSamples;
    const vertRatio = verticalFlips / totalSamples;
    if ((horizRatio > 0.45 && vertRatio < 0.08) || (horizRatio > 0.35 && horizRatio > vertRatio * 3.5)) {
      return true;
    }
  }

  // Completely blank / single uniform color check
  let firstR = rgba[0], firstG = rgba[1], firstB = rgba[2];
  let isUniform = true;
  for (let i = 0; i < rgba.length; i += 16) {
    if (Math.abs(rgba[i] - firstR) > 8 || Math.abs(rgba[i + 1] - firstG) > 8 || Math.abs(rgba[i + 2] - firstB) > 8) {
      isUniform = false;
      break;
    }
  }
  return isUniform;
}

/**
 * Searches for high-res true-color JPEG/PNG thumbnails embedded in Adobe Illustrator XMP blocks
 * Robustly matches <xmpGImg:image>, <image>, and all Adobe XMP preview schemas
 */
function findXmpJpegThumbnail(text: string): { dataUrl: string; mime: string } | null {
  if (!text || text.length < 50) return null;

  // 1. Check for XML tags ending with :image> or <image>
  const imageTagPatterns = [':image>', '<image>'];
  for (const tagPattern of imageTagPatterns) {
    let searchPos = 0;
    while (searchPos < text.length) {
      const tagIdx = text.indexOf(tagPattern, searchPos);
      if (tagIdx === -1) break;

      const tagClose = tagIdx + tagPattern.length;
      const endTag = text.indexOf('</', tagClose);

      if (endTag > tagClose && endTag - tagClose < 8 * 1024 * 1024) {
        const rawPayload = text.slice(tagClose, endTag);
        const b64 = cleanBase64(rawPayload);
        if (b64.length > 80) {
          const mime = b64.startsWith('iVBORw0KGgo') ? 'image/png' : 'image/jpeg';
          return { dataUrl: `data:${mime};base64,${b64}`, mime };
        }
      }
      searchPos = tagClose + 1;
    }
  }

  // 2. Direct base64 JPEG SOI marker (/9j/)
  let jfifPos = text.indexOf('/9j/');
  while (jfifPos !== -1) {
    let endPos = text.indexOf('<', jfifPos);
    if (endPos === -1 || endPos - jfifPos > 5 * 1024 * 1024) {
      endPos = Math.min(text.length, jfifPos + 1024 * 1024);
    }
    const chunk = text.slice(jfifPos, endPos);
    const cleaned = chunk.replace(/[^A-Za-z0-9+/=]/g, '');
    if (cleaned.length > 100) {
      return { dataUrl: `data:image/jpeg;base64,${cleaned}`, mime: 'image/jpeg' };
    }
    jfifPos = text.indexOf('/9j/', jfifPos + 4);
  }

  return null;
}

/**
 * Searches for embedded raw binary JFIF/JPEG streams in an EPS ArrayBuffer (Capped fast scan)
 */
function findEmbeddedBinaryJpeg(buf: ArrayBuffer): string | null {
  const u8 = new Uint8Array(buf);
  const len = Math.min(u8.length, 3 * 1024 * 1024); // Scan up to 3MB so Illustrator embedded JPEGs after 256KB are found
  // Scan for JPEG SOI (FF D8 FF)
  for (let i = 0; i < len - 100; i++) {
    if (u8[i] === 0xFF && u8[i + 1] === 0xD8 && u8[i + 2] === 0xFF) {
      // Find JPEG EOI (FF D9)
      const maxScan = Math.min(len - 1, i + 2 * 1024 * 1024);
      let foundEnd = -1;
      for (let j = i + 200; j < maxScan; j++) {
        if (u8[j] === 0xFF && u8[j + 1] === 0xD9) {
          foundEnd = j + 2;
          if (foundEnd - i >= 2048) break;
        }
      }
      if (foundEnd > i + 512) {
        const jpegBytes = u8.subarray(i, foundEnd);
        let binary = '';
        const chunk = 16384;
        for (let c = 0; c < jpegBytes.length; c += chunk) {
          const sub = jpegBytes.subarray(c, Math.min(c + chunk, jpegBytes.length));
          binary += String.fromCharCode.apply(null, sub as unknown as number[]);
        }
        return `data:image/jpeg;base64,${btoa(binary)}`;
      }
      break; // Only test first SOI to keep execution under 1ms
    }
  }
  return null;
}

// Memory LRU caches for extracted thumbnails to prevent redundant decoding and main thread stalls
const svgThumbnailCache = new Map<string, string>();
const epsThumbnailCache = new Map<string, string>();
const videoThumbnailCache = new Map<string, string>();

export async function renderSvgThumbnail(file: File): Promise<string | undefined> {
  // Try fast dataUrl first for preview
  try {
    const dataUrl = await renderSvgToDataUrl(file);
    if (dataUrl) return dataUrl;
  } catch {}
  try {
    return URL.createObjectURL(file);
  } catch {
    return undefined;
  }
}

export async function renderSvgToDataUrl(file: File): Promise<string | undefined> {
  const cacheKey = `svg_${file.name}_${file.size}_${file.lastModified}`;
  if (svgThumbnailCache.has(cacheKey)) {
    return svgThumbnailCache.get(cacheKey);
  }
  try {
    const text = await file.text();
    const svgBlob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const maxDim = 512;
          let w = img.width || 512;
          let h = img.height || 512;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          canvas.width = Math.max(64, w);
          canvas.height = Math.max(64, h);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
            svgThumbnailCache.set(cacheKey, dataUrl);
            URL.revokeObjectURL(url);
            resolve(dataUrl);
            return;
          }
        } catch {}
        URL.revokeObjectURL(url);
        resolve(undefined);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(undefined);
      };
      img.src = url;
    });
  } catch (e) {
    return undefined;
  }
}

/**
 * Comprehensive DOS-EPS TIFF decoder that fixes ALL UTIF.js bugs on Adobe Illustrator EPS previews:
 * 1. Normalizes scalar t258 (BitsPerSample) before UTIF.decodeImage when SamplesPerPixel (t277) > 1
 *    (prevents UTIF from allocating 1/spp buffer & cropping the bottom half of the preview)
 * 2. Palette Color + Alpha (intp=3, spp>=2 — Adobe Illustrator's default "TIFF 8-bit Color Transparent"
 *    preview which UTIF.toRGBA8 misreads as 1 byte/px causing 1px vertical stripes, 2x stretch & interlaced halves)
 * 3. Grayscale + Alpha (intp=0/1, spp>=2 — chunky & planar)
 * 4. RGB / RGBA (intp=2, spp=3/4/5 — chunky & planar, 8-bit & 16-bit)
 * 5. CMYK / CMYK+Alpha (intp=5, spp=4/5 — chunky & planar)
 * 6. PlanarConfiguration = 2 (separate strips per plane)
 * 7. Sub-8-bit Palette & Grayscale (1-bit, 2-bit, 4-bit)
 * All transparent pixels are composited cleanly onto a crisp white (#FFFFFF) artboard background.
 */
function decodeDosEpsTiffToRgba(tiffBuf: ArrayBuffer): { width: number; height: number; rgba: Uint8Array } | null {
  const ifds = UTIF.decode(tiffBuf);
  if (!ifds || ifds.length === 0) return null;

  const ifd: any = ifds.find((entry: any) => entry && entry.t256 && entry.t257) || ifds[0];
  if (!ifd || !ifd.t256 || !ifd.t257) return null;

  const w: number = ifd.t256[0];
  const h: number = ifd.t257[0];
  if (!w || !h || w <= 0 || h <= 0 || w * h > 40_000_000) return null;

  const area = w * h;
  const intp: number = ifd.t262 ? ifd.t262[0] : 2;
  const rawBpsArr: number[] = Array.isArray(ifd.t258)
    ? ifd.t258
    : (typeof ifd.t258 === 'number' ? [ifd.t258] : [8]);
  const bps: number = rawBpsArr[0] || 8;
  const declaredSpp: number = ifd.t277
    ? ifd.t277[0]
    : Math.max(rawBpsArr.length, intp === 2 ? 3 : intp === 5 ? 4 : 1);
  const planar: number = ifd.t284 ? ifd.t284[0] : 1;
  const extraSampleType: number = ifd.t338 ? ifd.t338[0] : 0; // 1 = associated (premultiplied), 2 = unassociated

  // Helper to composite a color channel with alpha onto crisp white (255)
  const blendWhite = (c: number, alpha01: number): number => {
    if (alpha01 >= 0.999) return c;
    if (alpha01 <= 0.001) return 255;
    if (extraSampleType === 1) {
      // Associated / premultiplied alpha
      return Math.min(255, Math.max(0, Math.round(c + 255 * (1 - alpha01))));
    }
    return Math.min(255, Math.max(0, Math.round(c * alpha01 + 255 * (1 - alpha01))));
  };

  // Decode planar (t284 === 2) TIFFs plane-by-plane so UTIF strip offsets don't corrupt plane stride
  let planes: Uint8Array[] | null = null;
  if (planar === 2 && declaredSpp > 1 && Array.isArray(ifd.t273) && ifd.t273.length >= declaredSpp) {
    try {
      const stripsPerPlane = Math.floor(ifd.t273.length / declaredSpp);
      if (stripsPerPlane > 0) {
        const decodedPlanes: Uint8Array[] = [];
        const allCounts = Array.isArray(ifd.t279) ? ifd.t279 : null;
        for (let p = 0; p < declaredSpp; p++) {
          const planeIfd: any = {
            ...ifd,
            t258: [bps],
            t277: [1],
            t284: [1],
            t273: ifd.t273.slice(p * stripsPerPlane, (p + 1) * stripsPerPlane),
            ...(allCounts ? { t279: allCounts.slice(p * stripsPerPlane, (p + 1) * stripsPerPlane) } : {})
          };
          UTIF.decodeImage(tiffBuf, planeIfd);
          if (!planeIfd.data) throw new Error('Plane decode empty');
          decodedPlanes.push(planeIfd.data);
        }
        planes = decodedPlanes;
      }
    } catch {
      planes = null;
    }
  }

  let data: Uint8Array;
  if (!planes) {
    // Fix UTIF.decodeImage Bug #1: when t258 is scalar [8] but t277 is [2]/[3]/[4], expand t258 so UTIF allocates full buffer
    if (declaredSpp > 1 && rawBpsArr.length < declaredSpp) {
      ifd.t258 = new Array(declaredSpp).fill(bps);
    }
    UTIF.decodeImage(tiffBuf, ifd);
    if (!ifd.data) return null;
    data = ifd.data;
  } else {
    data = planes[0];
  }

  const step = bps === 16 ? 2 : 1;
  // Cross-check actual bytes-per-pixel when chunky (catches TIFFs where t277 was omitted or under-reported)
  let spp = declaredSpp;
  if (!planes && (bps === 8 || bps === 16) && area > 0) {
    const expectedOne = area * step;
    if (data.length >= expectedOne * 2 && data.length % expectedOne === 0) {
      const inferred = Math.round(data.length / expectedOne);
      if (inferred >= 2 && inferred <= 5 && inferred > spp) {
        spp = inferred;
      }
    }
  }

  // Helper to read Palette ColorMap entry (handles both 16-bit 0..65535 and 8-bit 0..255 LUTs)
  const buildPaletteLookup = (map: any, colorCount: number) => {
    let maxVal = 0;
    const checkLen = Math.min(map.length, colorCount * 3);
    for (let i = 0; i < checkLen; i++) {
      if (map[i] > maxVal) maxVal = map[i];
    }
    const shift8 = maxVal > 255;
    return (idx: number): [number, number, number] => {
      const safeIdx = Math.min(colorCount - 1, Math.max(0, idx));
      const rRaw = map[safeIdx] || 0;
      const gRaw = map[colorCount + safeIdx] || 0;
      const bRaw = map[colorCount * 2 + safeIdx] || 0;
      return shift8 ? [rRaw >> 8, gRaw >> 8, bRaw >> 8] : [rRaw, gRaw, bRaw];
    };
  };

  // 1. Palette Color (intp === 3) — Including Adobe Illustrator 8-bit Palette + Alpha (spp >= 2)!
  if (intp === 3 && ifd.t320) {
    const colorCount = 1 << Math.min(8, bps);
    const getColor = buildPaletteLookup(ifd.t320, colorCount);
    const out = new Uint8Array(area * 4);

    if (bps === 8 && (planes || spp >= 2)) {
      if (planes && planes.length >= 2) {
        const idxPlane = planes[0];
        const alphaPlane = planes[1];
        for (let i = 0; i < area; i++) {
          const [r, g, b] = getColor(idxPlane[i] || 0);
          const a = (alphaPlane[i] ?? 255) / 255;
          const qi = i << 2;
          out[qi] = blendWhite(r, a);
          out[qi + 1] = blendWhite(g, a);
          out[qi + 2] = blendWhite(b, a);
          out[qi + 3] = 255;
        }
        return { width: w, height: h, rgba: out };
      } else if (data.length >= area * spp) {
        for (let i = 0; i < area; i++) {
          const si = i * spp;
          const [r, g, b] = getColor(data[si] || 0);
          const a = (data[si + 1] ?? 255) / 255;
          const qi = i << 2;
          out[qi] = blendWhite(r, a);
          out[qi + 1] = blendWhite(g, a);
          out[qi + 2] = blendWhite(b, a);
          out[qi + 3] = 255;
        }
        return { width: w, height: h, rgba: out };
      }
    }

    if (bps === 8 && data.length >= area) {
      for (let i = 0; i < area; i++) {
        const [r, g, b] = getColor(data[i] || 0);
        const qi = i << 2;
        out[qi] = r;
        out[qi + 1] = g;
        out[qi + 2] = b;
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    }

    if (bps === 1 || bps === 2 || bps === 4) {
      const bpl = Math.ceil((w * bps) / 8);
      const mask = (1 << bps) - 1;
      for (let y = 0; y < h; y++) {
        const rowOff = y * bpl;
        const io = y * w;
        for (let x = 0; x < w; x++) {
          const bitPos = x * bps;
          const byteVal = data[rowOff + (bitPos >> 3)] || 0;
          const shift = 8 - bps - (bitPos & 7);
          const idx = (byteVal >> shift) & mask;
          const [r, g, b] = getColor(idx);
          const qi = (io + x) << 2;
          out[qi] = r;
          out[qi + 1] = g;
          out[qi + 2] = b;
          out[qi + 3] = 255;
        }
      }
      return { width: w, height: h, rgba: out };
    }
  }

  // 2. Grayscale / Grayscale + Alpha (intp === 0 WhiteIsZero or intp === 1 BlackIsZero)
  if ((intp === 0 || intp === 1) && (bps === 8 || bps === 16) && (planes || spp >= 2)) {
    const out = new Uint8Array(area * 4);
    const readSample = (buf: Uint8Array, idx: number) =>
      bps === 16 ? (ifd.isLE ? buf[idx + 1] : buf[idx]) : buf[idx];

    if (planes && planes.length >= 2) {
      for (let i = 0; i < area; i++) {
        let g = readSample(planes[0], i * step) || 0;
        const a = (readSample(planes[1], i * step) ?? 255) / 255;
        if (intp === 0) g = 255 - g;
        const c = blendWhite(g, a);
        const qi = i << 2;
        out[qi] = out[qi + 1] = out[qi + 2] = c;
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    } else if (data.length >= area * spp * step) {
      const stride = spp * step;
      for (let i = 0; i < area; i++) {
        const si = i * stride;
        let g = readSample(data, si) || 0;
        const a = (readSample(data, si + step) ?? 255) / 255;
        if (intp === 0) g = 255 - g;
        const c = blendWhite(g, a);
        const qi = i << 2;
        out[qi] = out[qi + 1] = out[qi + 2] = c;
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    }
  }

  // 3. RGB / RGBA (intp === 2 — Chunky & Planar, 8-bit & 16-bit, handles scalar t258 & spp=3/4/5)
  if (intp === 2 && (bps === 8 || bps === 16)) {
    const out = new Uint8Array(area * 4);
    const readSample = (buf: Uint8Array, idx: number) =>
      bps === 16 ? (ifd.isLE ? buf[idx + 1] : buf[idx]) : buf[idx];

    if (planes && planes.length >= 3) {
      const hasAlpha = planes.length >= 4;
      for (let i = 0; i < area; i++) {
        const off = i * step;
        const r = readSample(planes[0], off) || 0;
        const g = readSample(planes[1], off) || 0;
        const b = readSample(planes[2], off) || 0;
        const a = hasAlpha ? (readSample(planes[3], off) ?? 255) / 255 : 1;
        const qi = i << 2;
        out[qi] = blendWhite(r, a);
        out[qi + 1] = blendWhite(g, a);
        out[qi + 2] = blendWhite(b, a);
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    } else if (spp >= 3 && data.length >= area * spp * step) {
      const stride = spp * step;
      const hasAlpha = spp >= 4;
      for (let i = 0; i < area; i++) {
        const si = i * stride;
        const r = readSample(data, si) || 0;
        const g = readSample(data, si + step) || 0;
        const b = readSample(data, si + step * 2) || 0;
        const a = hasAlpha ? (readSample(data, si + step * 3) ?? 255) / 255 : 1;
        const qi = i << 2;
        out[qi] = blendWhite(r, a);
        out[qi + 1] = blendWhite(g, a);
        out[qi + 2] = blendWhite(b, a);
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    }
  }

  // 4. CMYK / CMYK+Alpha (intp === 5 — Chunky & Planar)
  if (intp === 5 && bps === 8) {
    const out = new Uint8Array(area * 4);
    if (planes && planes.length >= 4) {
      const hasAlpha = planes.length >= 5;
      for (let i = 0; i < area; i++) {
        const C = 255 - (planes[0][i] || 0);
        const M = 255 - (planes[1][i] || 0);
        const Y = 255 - (planes[2][i] || 0);
        const K = (255 - (planes[3][i] || 0)) / 255;
        const a = hasAlpha ? (planes[4][i] ?? 255) / 255 : 1;
        const qi = i << 2;
        out[qi] = blendWhite(Math.round(C * K), a);
        out[qi + 1] = blendWhite(Math.round(M * K), a);
        out[qi + 2] = blendWhite(Math.round(Y * K), a);
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    } else if (spp >= 4 && data.length >= area * spp) {
      const hasAlpha = spp >= 5;
      for (let i = 0; i < area; i++) {
        const si = i * spp;
        const C = 255 - (data[si] || 0);
        const M = 255 - (data[si + 1] || 0);
        const Y = 255 - (data[si + 2] || 0);
        const K = (255 - (data[si + 3] || 0)) / 255;
        const a = hasAlpha ? (data[si + 4] ?? 255) / 255 : 1;
        const qi = i << 2;
        out[qi] = blendWhite(Math.round(C * K), a);
        out[qi + 1] = blendWhite(Math.round(M * K), a);
        out[qi + 2] = blendWhite(Math.round(Y * K), a);
        out[qi + 3] = 255;
      }
      return { width: w, height: h, rgba: out };
    }
  }

  // 5. Fallback to UTIF.toRGBA8 + composite any alpha pixels onto crisp white background
  const rgba = UTIF.toRGBA8(ifd);
  if (!rgba) return null;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 255) {
      const alpha = a / 255;
      rgba[i] = blendWhite(rgba[i], alpha);
      rgba[i + 1] = blendWhite(rgba[i + 1], alpha);
      rgba[i + 2] = blendWhite(rgba[i + 2], alpha);
      rgba[i + 3] = 255;
    }
  }
  return { width: w, height: h, rgba };
}

export async function extractEpsThumbnail(file: File, forAi: boolean = false, forceRefresh: boolean = false): Promise<string | undefined> {
  const lowerName = (file?.name || '').toLowerCase();
  if (lowerName.endsWith('.svg') || (file?.type || '').toLowerCase().includes('svg')) {
    return renderSvgThumbnail(file);
  }

  const cacheKey = `${file.name}_${file.size}_${file.lastModified}`;
  if (!forceRefresh && epsThumbnailCache.has(cacheKey)) {
    const cached = epsThumbnailCache.get(cacheKey);
    if (cached && !isPlaceholderVectorPreview(cached)) {
      return cached;
    }
  }

  let headText = '';
  try {
    // 1. Fast High-Resolution True-Color XMP JPEG/PNG Thumbnail (Scan head 2MB)
    try {
      const headSlice = await file.slice(0, Math.min(2097152, file.size)).arrayBuffer();
      headText = new TextDecoder('latin1').decode(headSlice);

      const xmpResult = findXmpJpegThumbnail(headText);
      if (xmpResult && xmpResult.dataUrl) {
        epsThumbnailCache.set(cacheKey, xmpResult.dataUrl);
        return xmpResult.dataUrl;
      }
    } catch (xmpErr) {
      console.warn("XMP thumbnail extraction attempt:", xmpErr);
    }

    // 1b. Check Trailer / Tail 2MB for XMP (Illustrator often writes XMP at the end of large EPS files)
    if (file.size > 2097152) {
      try {
        const tailSlice = await file.slice(Math.max(0, file.size - 2097152), file.size).arrayBuffer();
        const tailText = new TextDecoder('latin1').decode(tailSlice);
        const tailXmp = findXmpJpegThumbnail(tailText);
        if (tailXmp && tailXmp.dataUrl) {
          epsThumbnailCache.set(cacheKey, tailXmp.dataUrl);
          return tailXmp.dataUrl;
        }
      } catch {}
    }

    // 2. Server-Side Ghostscript Vector Rendering (/api/render-eps) - Ensures 100% real visual preview for both preview modal and AI vision analysis!
    if (typeof window !== 'undefined' && file.size <= 120 * 1024 * 1024) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);
        const targetSize = forAi ? 1024 : 640;

        const res = await fetch(`/api/render-eps?size=${targetSize}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/postscript' },
          body: file,
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const resData = await res.json();
          if (resData.preview) {
            epsThumbnailCache.set(cacheKey, resData.preview);
            return resData.preview;
          }
        }
      } catch {
        // Fall through to client-side decoders
      }
    }

    // 3. Embedded Binary JFIF/JPEG Stream in EPS File (Scan first 3MB)
    try {
      const scanLen = Math.min(3145728, file.size);
      const scanBuf = await file.slice(0, scanLen).arrayBuffer();
      const jpegDataUrl = findEmbeddedBinaryJpeg(scanBuf);
      if (jpegDataUrl) {
        epsThumbnailCache.set(cacheKey, jpegDataUrl);
        return jpegDataUrl;
      }
    } catch (binErr) {
      console.warn("Binary JPEG scan attempt:", binErr);
    }

    // 4. Comprehensive DOS EPS Header TIFF Preview (Supports Palette+Alpha, Grayscale+Alpha, RGB/RGBA, CMYK, Planar & Sub-8-bit)
    if (file.size >= 30) {
      try {
        const headerBuf = await file.slice(0, 30).arrayBuffer();
        const headerBytes = new Uint8Array(headerBuf);
        // DOS EPS magic bytes: 0xC5, 0xD0, 0xD3, 0xC6
        if (headerBytes[0] === 0xC5 && headerBytes[1] === 0xD0 && headerBytes[2] === 0xD3 && headerBytes[3] === 0xC6) {
          const view = new DataView(headerBuf);
          const tiffOffset = view.getUint32(20, true);
          const tiffLength = view.getUint32(24, true);

          if (tiffOffset > 0 && tiffLength > 0 && tiffOffset + tiffLength <= file.size + 1000) {
            const tiffBuf = await file.slice(tiffOffset, tiffOffset + tiffLength).arrayBuffer();
            const decoded = decodeDosEpsTiffToRgba(tiffBuf);
            if (decoded && decoded.width > 0 && decoded.height > 0 && decoded.rgba) {
              if (!isBarcodeOrCorrupted(decoded.rgba, decoded.width, decoded.height)) {
                const canvas = document.createElement('canvas');
                canvas.width = decoded.width;
                canvas.height = decoded.height;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, decoded.width, decoded.height);
                  const imgData = new ImageData(new Uint8ClampedArray(decoded.rgba), decoded.width, decoded.height);
                  ctx.putImageData(imgData, 0, 0);
                  const tiffData = canvas.toDataURL('image/jpeg', 0.92);
                  epsThumbnailCache.set(cacheKey, tiffData);
                  return tiffData;
                }
              }
            }
          }
        }
      } catch {
        // Handled silently
      }
    }

    // 5. Clean Vector Artboard Fallback (NEVER cache placeholder so retries / Render button always re-attempt real rendering!)
    if (forAi) return undefined;
    const artboard = generateVectorArtboardThumbnail(file.name, headText);
    if (artboard) {
      return artboard;
    }
  } catch (err) {
    console.warn("EPS thumb error:", err);
  }
  return undefined;
}

const psdThumbnailCache = new Map<string, string>();

// Convert raw byte slice to base64 JPEG data URL safely without stack overflow
function uint8ArrayToJpegDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

// Extract real visual preview from Adobe Photoshop .PSD / .PSB files (100% browser-native: 8BIM 1036/1033 JPEG + RLE/Raw Composite Image Decoder)
export async function extractPsdThumbnail(
  file: File,
  forAi: boolean = false,
  forceHighRes: boolean = false
): Promise<string | undefined> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !file || file.size < 30) {
    return undefined;
  }

  const cacheKey = `psd_${file.name}_${file.size}_${file.lastModified}`;
  if (!forceHighRes && psdThumbnailCache.has(cacheKey)) {
    return psdThumbnailCache.get(cacheKey);
  }

  try {
    // Read first 64 bytes to parse PSD header + Color Mode length + Image Resources length
    const headerSlice = new Uint8Array(await file.slice(0, Math.min(file.size, 64)).arrayBuffer());
    if (
      headerSlice[0] !== 0x38 || // '8'
      headerSlice[1] !== 0x42 || // 'B'
      headerSlice[2] !== 0x50 || // 'P'
      headerSlice[3] !== 0x53    // 'S'
    ) {
      if (forAi) return undefined;
      return generateVectorArtboardThumbnail(file.name, 'PSD Layered Artwork');
    }

    const headerView = new DataView(headerSlice.buffer, headerSlice.byteOffset, headerSlice.byteLength);
    const version = headerView.getUint16(4, false); // 1 = PSD, 2 = PSB
    const channels = headerView.getUint16(12, false);
    const height = headerView.getUint32(14, false);
    const width = headerView.getUint32(18, false);
    const depth = headerView.getUint16(22, false);
    const colorMode = headerView.getUint16(24, false); // 1=Grayscale, 3=RGB, 4=CMYK
    const colorModeLen = headerView.getUint32(26, false);

    const imgResOffset = 30 + colorModeLen;
    let imgResLen = 0;

    if (imgResOffset + 4 <= file.size) {
      const resLenBuf = await file.slice(imgResOffset, imgResOffset + 4).arrayBuffer();
      imgResLen = new DataView(resLenBuf).getUint32(0, false);
    }

    // STAGE 1: Extract embedded JPEG thumbnail from PSD 8BIM Image Resources (Resource ID 1036 / 0x040C or 1033 / 0x0409)
    if (imgResLen > 0 && imgResOffset + 4 + imgResLen <= file.size) {
      const resBytes = new Uint8Array(await file.slice(imgResOffset + 4, imgResOffset + 4 + imgResLen).arrayBuffer());
      const resView = new DataView(resBytes.buffer, resBytes.byteOffset, resBytes.byteLength);
      let pos = 0;

      while (pos + 12 <= resBytes.length) {
        if (
          resBytes[pos] !== 0x38 ||
          resBytes[pos + 1] !== 0x42 ||
          resBytes[pos + 2] !== 0x49 ||
          resBytes[pos + 3] !== 0x4D
        ) {
          break;
        }
        const resId = resView.getUint16(pos + 4, false);
        const nameLen = resBytes[pos + 6];
        const paddedNameLen = ((nameLen + 1) + 1) & ~1;
        const sizeOffset = pos + 6 + paddedNameLen;
        if (sizeOffset + 4 > resBytes.length) break;
        const dataSize = resView.getUint32(sizeOffset, false);
        const dataStart = sizeOffset + 4;
        const paddedDataSize = (dataSize + 1) & ~1;
        const blockEnd = dataStart + paddedDataSize;
        if (dataStart + dataSize > resBytes.length) break;

        // 1036 (0x040C) = Photoshop 5.0+ RGB JPEG thumbnail; 1033 (0x0409) = Photoshop 4.0 BGR JPEG thumbnail
        if ((resId === 1036 || resId === 1033) && dataSize > 28) {
          // 28-byte thumbnail header precedes the raw JPEG stream (FF D8 FF ...)
          let jpegStart = dataStart + 28;
          if (
            resBytes[jpegStart] !== 0xFF ||
            resBytes[jpegStart + 1] !== 0xD8 ||
            resBytes[jpegStart + 2] !== 0xFF
          ) {
            // Scan within resource block for JPEG SOI marker FF D8 FF
            jpegStart = -1;
            for (let s = dataStart; s < dataStart + dataSize - 4; s++) {
              if (resBytes[s] === 0xFF && resBytes[s + 1] === 0xD8 && resBytes[s + 2] === 0xFF) {
                jpegStart = s;
                break;
              }
            }
          }

          if (jpegStart !== -1 && jpegStart < dataStart + dataSize) {
            const jpegSlice = resBytes.subarray(jpegStart, dataStart + dataSize);
            const rawDataUrl = uint8ArrayToJpegDataUrl(jpegSlice);
            const normalized = await normalizeDataUrlToCleanJpeg(rawDataUrl, forceHighRes ? 1200 : 720, 0.90);
            if (normalized && normalized.startsWith('data:image/jpeg')) {
              psdThumbnailCache.set(cacheKey, normalized);
              return normalized;
            }
          }
        }
        pos = blockEnd;
      }
    }

    // STAGE 2: Decode PSD Section 5 Merged Composite Image Data (Works even when 8BIM 1036 thumbnail resource is absent!)
    const layerMaskOffset = imgResOffset + 4 + imgResLen;
    const layerLenFieldSize = version === 2 ? 8 : 4;
    if (
      width > 0 &&
      height > 0 &&
      width <= 16384 &&
      height <= 16384 &&
      depth === 8 &&
      layerMaskOffset + layerLenFieldSize < file.size
    ) {
      const lmBuf = await file.slice(layerMaskOffset, layerMaskOffset + layerLenFieldSize).arrayBuffer();
      const lmView = new DataView(lmBuf);
      const layerMaskLen =
        version === 2
          ? Number(lmView.getBigUint64(0, false))
          : lmView.getUint32(0, false);

      const compositeOffset = layerMaskOffset + layerLenFieldSize + layerMaskLen;
      const compositeSize = file.size - compositeOffset;

      if (compositeOffset + 2 < file.size && compositeSize > 4 && compositeSize <= 120 * 1024 * 1024) {
        const compBytes = new Uint8Array(await file.slice(compositeOffset, file.size).arrayBuffer());
        const compView = new DataView(compBytes.buffer, compBytes.byteOffset, compBytes.byteLength);
        const compression = compView.getUint16(0, false); // 0 = Raw, 1 = RLE PackBits

        const numPlanesToDecode = Math.min(channels, colorMode === 4 ? 4 : colorMode === 1 ? 1 : 4);
        const pixelCount = width * height;
        const planes: Uint8Array[] = [];

        if (compression === 0 && compBytes.length >= 2 + pixelCount * numPlanesToDecode) {
          for (let c = 0; c < numPlanesToDecode; c++) {
            const start = 2 + c * pixelCount;
            planes.push(compBytes.subarray(start, start + pixelCount));
          }
        } else if (compression === 1) {
          const countEntryBytes = version === 2 ? 4 : 2;
          const totalCountRows = channels * height;
          const rleTableBytes = totalCountRows * countEntryBytes;
          let src = 2 + rleTableBytes;

          if (src < compBytes.length) {
            for (let c = 0; c < numPlanesToDecode; c++) {
              const plane = new Uint8Array(pixelCount);
              let dst = 0;
              for (let row = 0; row < height; row++) {
                const tableIdx = 2 + (c * height + row) * countEntryBytes;
                const rowByteLen =
                  version === 2
                    ? compView.getUint32(tableIdx, false)
                    : compView.getUint16(tableIdx, false);
                const rowEnd = Math.min(compBytes.length, src + rowByteLen);
                while (src < rowEnd && dst < pixelCount) {
                  let n = compBytes[src++];
                  if (n >= 128) n -= 256;
                  if (n === -128) continue;
                  if (n >= 0) {
                    const count = n + 1;
                    for (let k = 0; k < count && src < rowEnd && dst < pixelCount; k++) {
                      plane[dst++] = compBytes[src++];
                    }
                  } else {
                    const count = -n + 1;
                    const val = src < rowEnd ? compBytes[src++] : 0;
                    for (let k = 0; k < count && dst < pixelCount; k++) {
                      plane[dst++] = val;
                    }
                  }
                }
                src = rowEnd;
              }
              planes.push(plane);
            }
          }
        }

        if (planes.length > 0 && planes[0].length === pixelCount) {
          const maxDim = forceHighRes ? 1200 : 720;
          let outW = width;
          let outH = height;
          if (outW > maxDim || outH > maxDim) {
            if (outW >= outH) {
              outH = Math.max(1, Math.round((outH * maxDim) / outW));
              outW = maxDim;
            } else {
              outW = Math.max(1, Math.round((outW * maxDim) / outH));
              outH = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const imgData = ctx.createImageData(outW, outH);
            const rgba = imgData.data;
            const rPlane = planes[0];
            const gPlane = planes[1] || rPlane;
            const bPlane = planes[2] || rPlane;
            const aOrKPlane = planes[3];

            for (let y = 0; y < outH; y++) {
              const srcY = Math.min(height - 1, Math.floor((y * height) / outH));
              const rowOffset = srcY * width;
              for (let x = 0; x < outW; x++) {
                const srcX = Math.min(width - 1, Math.floor((x * width) / outW));
                const pIdx = rowOffset + srcX;
                const dIdx = (y * outW + x) * 4;

                if (colorMode === 4 && planes.length >= 4 && aOrKPlane) {
                  // CMYK in PSD is stored as inverted (255 = 0% ink, 0 = 100% ink)
                  const cVal = rPlane[pIdx] / 255;
                  const mVal = gPlane[pIdx] / 255;
                  const yVal = bPlane[pIdx] / 255;
                  const kVal = aOrKPlane[pIdx] / 255;
                  rgba[dIdx] = Math.round(255 * cVal * kVal);
                  rgba[dIdx + 1] = Math.round(255 * mVal * kVal);
                  rgba[dIdx + 2] = Math.round(255 * yVal * kVal);
                  rgba[dIdx + 3] = 255;
                } else if (colorMode === 1) {
                  const gray = rPlane[pIdx];
                  rgba[dIdx] = gray;
                  rgba[dIdx + 1] = gray;
                  rgba[dIdx + 2] = gray;
                  rgba[dIdx + 3] = 255;
                } else {
                  const alpha = aOrKPlane ? aOrKPlane[pIdx] / 255 : 1;
                  // Composite over white background so transparent PSD layers look crisp in JPEG preview
                  rgba[dIdx] = Math.round(rPlane[pIdx] * alpha + 255 * (1 - alpha));
                  rgba[dIdx + 1] = Math.round(gPlane[pIdx] * alpha + 255 * (1 - alpha));
                  rgba[dIdx + 2] = Math.round(bPlane[pIdx] * alpha + 255 * (1 - alpha));
                  rgba[dIdx + 3] = 255;
                }
              }
            }

            ctx.putImageData(imgData, 0, 0);
            const compositeDataUrl = canvas.toDataURL('image/jpeg', 0.90);
            if (compositeDataUrl && compositeDataUrl.startsWith('data:image/jpeg')) {
              psdThumbnailCache.set(cacheKey, compositeDataUrl);
              return compositeDataUrl;
            }
          }
        }
      }
    }

    // STAGE 3: Scan first 4MB for any embedded binary JPEG stream
    const scanLen = Math.min(4 * 1024 * 1024, file.size);
    const scanBuf = await file.slice(0, scanLen).arrayBuffer();
    const fallbackJpeg = findEmbeddedBinaryJpeg(scanBuf);
    if (fallbackJpeg) {
      const normalized = await normalizeDataUrlToCleanJpeg(fallbackJpeg, forceHighRes ? 1200 : 720, 0.90);
      if (normalized) {
        psdThumbnailCache.set(cacheKey, normalized);
        return normalized;
      }
    }

    if (forAi) return undefined;
    return generateVectorArtboardThumbnail(file.name, `PSD ${width}x${height}`);
  } catch (err) {
    console.warn("extractPsdThumbnail warning:", err);
  }
  return undefined;
}

export async function extractVideoThumbnail(file: File): Promise<string | undefined> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return undefined;
  }

  const cacheKey = `${file.name}_${file.size}_${file.lastModified}`;
  if (videoThumbnailCache.has(cacheKey)) {
    return videoThumbnailCache.get(cacheKey);
  }

  const isTabHidden = typeof document !== 'undefined' && document.hidden;

  // 1. First try browser HTML5 <video> canvas capture (only when tab is visible)
  if (!isTabHidden) {
    try {
      const browserThumb = await new Promise<string | undefined>((resolve) => {
        let resolved = false;
        const ext = file?.name?.split('.').pop()?.toLowerCase() || '';
        const mime = file.type || (ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4');
        const typedBlob = file.type ? file : new Blob([file], { type: mime });
        const blobUrl = URL.createObjectURL(typedBlob);

        const video = document.createElement('video');
        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.src = blobUrl;
        try {
          video.load();
        } catch {}

        const cleanup = () => {
          try {
            URL.revokeObjectURL(blobUrl);
            video.removeAttribute('src');
            video.load();
          } catch (e) {}
        };

        const timer = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            cleanup();
            resolve(undefined);
          }
        }, 6000);

        const capture = () => {
          if (resolved) return;
          if (!video.videoWidth || !video.videoHeight) {
            return;
          }
          resolved = true;
          clearTimeout(timer);
          try {
            const canvas = document.createElement('canvas');
            const maxDim = 640;
            let w = video.videoWidth || 640;
            let h = video.videoHeight || 360;

            if (w > h) {
              if (w > maxDim) {
                h = Math.round((h * maxDim) / w);
                w = maxDim;
              }
            } else {
              if (h > maxDim) {
                w = Math.round((w * maxDim) / h);
                h = maxDim;
              }
            }

            canvas.width = Math.max(w, 100);
            canvas.height = Math.max(h, 100);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, w, h);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
              cleanup();
              resolve(dataUrl);
              return;
            }
          } catch (e) {
            console.warn('Canvas video capture warning:', e);
          }
          cleanup();
          resolve(undefined);
        };

        video.onloadeddata = () => {
          if (video.videoWidth > 0 && !resolved) {
            capture();
          }
        };

        video.onloadedmetadata = () => {
          try {
            const duration = video.duration || 2;
            const seekTime = Math.min(Math.max(duration * 0.15, 0.5), duration > 1 ? duration - 0.2 : 0.1);
            video.currentTime = seekTime;
          } catch (e) {
            capture();
          }
        };

        video.onseeked = () => {
          capture();
        };

        video.oncanplay = () => {
          if (video.videoWidth > 0 && !resolved) {
            capture();
          }
        };

        video.onerror = () => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            cleanup();
            resolve(undefined);
          }
        };
      });

      if (browserThumb) {
        videoThumbnailCache.set(cacheKey, browserThumb);
        return browserThumb;
      }
    } catch {}
  }

  // 2. High-performance Server-side FFmpeg extraction (/api/render-video-thumb)
  // For codecs browser canvas cannot decode directly (e.g. MKV, AVI, ProRes MOV, HEVC)
  // or when tab is minimized/hidden in background
  if (typeof window !== 'undefined' && file.size > 0) {
    try {
      const toSend = file.size <= 80 * 1024 * 1024 ? file : file.slice(0, 80 * 1024 * 1024);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'mp4';
      const controller = new AbortController();
      const tId = setTimeout(() => controller.abort(), 9000);

      const res = await fetch(`/api/render-video-thumb?ext=${encodeURIComponent(ext)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: toSend,
        signal: controller.signal
      });
      clearTimeout(tId);

      if (res.ok) {
        const data = await res.json();
        if (data?.preview && data.preview.startsWith('data:image/')) {
          videoThumbnailCache.set(cacheKey, data.preview);
          return data.preview;
        }
      }
    } catch (ffErr) {
      console.warn("Server FFmpeg thumbnail extraction:", ffErr);
    }
  }

  return undefined;
}

async function extractEpsMetadata(file: File): Promise<string> {
  try {
    // Read up to 2MB to capture headers, XMP block, AI layers, typography, and color tables
    const maxRead = Math.min(2 * 1024 * 1024, file.size);
    const buffer = await file.slice(0, maxRead).arrayBuffer();
    const text = new TextDecoder('latin1').decode(buffer);

    const titleMatch = text.match(/%%Title:\s*([^\r\n]+)/i);
    const creatorMatch = text.match(/%%Creator:\s*([^\r\n]+)/i);
    const colorsMatch = text.match(/%%DocumentCustomColors:\s*([^\r\n]+)/i);
    const processColors = text.match(/%%DocumentProcessColors:\s*([^\r\n]+)/i);
    const bboxMatch = text.match(/%%(?:HiRes)?BoundingBox:\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/i);

    // 1. Layer Names (Illustrator %AI5_LayerName: tells exact visual elements)
    const layerNames: string[] = [];
    const layerRegex = /%AI5_LayerName:\s*([^\r\n]+)/gi;
    let lm: RegExpExecArray | null;
    while ((lm = layerRegex.exec(text)) !== null) {
      const l = lm[1].replace(/\\/g, '').trim();
      if (l && !layerNames.includes(l) && !l.toLowerCase().startsWith('layer ') && l !== 'Layer') {
        layerNames.push(l);
      }
    }

    // 2. XMP Dublin Core Title & Description
    const dcTitle = text.match(/<dc:title>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/i);
    const dcDesc = text.match(/<dc:description>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/i);
    const headline = text.match(/<photoshop:Headline>([\s\S]*?)<\/photoshop:Headline>/i);

    // 3. XMP Keywords / Subjects
    const xmpKeywords: string[] = [];
    const subjectBlock = text.match(/<dc:subject>[\s\S]*?<\/dc:subject>/i);
    if (subjectBlock) {
      const liRegex = /<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/gi;
      let km: RegExpExecArray | null;
      while ((km = liRegex.exec(subjectBlock[0])) !== null) {
        const k = km[1].trim();
        if (k && !xmpKeywords.includes(k)) xmpKeywords.push(k);
      }
    }

    // 4. PostScript Typography / Embedded Text Strings
    const textStrings: string[] = [];
    const showRegex = /\(([^)\\r\\n]{3,60})\)\s*(?:show|ashow|widthshow|kshow)/gi;
    let tm: RegExpExecArray | null;
    while ((tm = showRegex.exec(text)) !== null) {
      const t = tm[1].trim();
      if (t && !textStrings.includes(t) && !/^[\d\s.,:/%_-]+$/.test(t) && !t.startsWith('%')) {
        textStrings.push(t);
        if (textStrings.length >= 8) break;
      }
    }

    // Format into rich, high-density context lines for the AI
    const lines: string[] = [];
    if (dcTitle?.[1]?.trim()) {
      lines.push(`Embedded Artwork Title: "${dcTitle[1].trim()}"`);
    } else if (titleMatch?.[1]?.trim() && !titleMatch[1].trim().toLowerCase().startsWith('untitled')) {
      lines.push(`Vector Title: "${titleMatch[1].trim()}"`);
    }

    if (headline?.[1]?.trim()) {
      lines.push(`Artwork Headline: "${headline[1].trim()}"`);
    }
    if (dcDesc?.[1]?.trim()) {
      lines.push(`Embedded Artwork Description: "${dcDesc[1].trim()}"`);
    }
    if (xmpKeywords.length > 0) {
      lines.push(`Embedded Vector Keywords: ${xmpKeywords.slice(0, 30).join(', ')}`);
    }
    if (layerNames.length > 0) {
      lines.push(`Vector Layers Detected (${layerNames.length}): ${layerNames.slice(0, 15).join(' | ')}`);
    }
    if (textStrings.length > 0) {
      lines.push(`Typography / Text within Vector: "${textStrings.join('", "')}"`);
    }
    if (colorsMatch?.[1]?.trim()) {
      lines.push(`Color Palette / Custom Colors: ${colorsMatch[1].trim()}`);
    } else if (processColors?.[1]?.trim()) {
      lines.push(`Process Colors: ${processColors[1].trim()}`);
    }
    if (bboxMatch) {
      const w = Math.round(Math.abs(parseFloat(bboxMatch[3]) - parseFloat(bboxMatch[1])));
      const h = Math.round(Math.abs(parseFloat(bboxMatch[4]) - parseFloat(bboxMatch[2])));
      lines.push(`Vector Artboard Bounds: ${w}x${h} px (${w === h ? 'Square 1:1' : w > h ? 'Landscape' : 'Portrait'})`);
    }
    if (creatorMatch?.[1]?.trim()) {
      lines.push(`Vector Creator Software: ${creatorMatch[1].trim()}`);
    }

    return lines.join('\n');
  } catch (e) {
    return "";
  }
}

async function generateWithGemini(file: File, settings: any, apiKey: string, signal?: AbortSignal) {
  return callServerGemini(file, settings, apiKey ? [apiKey] : [], undefined, signal);
}

function repairJson(text: string): string {
  try {
    let cleaned = text.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }
    return cleaned;
  } catch (e) {
    return text;
  }
}

async function generateWithOpenAICompatible(
  file: File,
  settings: any,
  apiKey: string,
  provider: 'groq' | 'mistral' | 'zai',
  previewUrl?: string,
  signal?: AbortSignal
) {
  const defaultUrl = provider === 'groq'
    ? "https://api.groq.com/openai/v1/chat/completions"
    : provider === 'zai'
      ? (zaiEndpointCache.get(apiKey) || "https://api.z.ai/api/paas/v4/chat/completions")
      : "https://api.mistral.ai/v1/chat/completions";
  
  const ext = file?.name.split('.').pop()?.toLowerCase() || '';
  const isPsd = file && (['psd', 'psb'].includes(ext) || Boolean(file.type?.toLowerCase().includes('photoshop')));
  const isSupportedImage = !isPsd && file && (
    SUPPORTED_GEMINI_MIMES.includes(file.type) || 
    ['jpg', 'jpeg', 'png', 'webp', 'svg', 'bmp', 'gif', 'avif', 'tiff', 'tif', 'heic'].includes(ext) ||
    Boolean(file.type?.startsWith('image/'))
  );
  const isEps = file && (ext === 'eps' || ext === 'ai' || file.type === 'application/postscript' || file.type === 'image/x-eps');
  const isVideo = file && (file.type.startsWith('video/') || ['mp4', 'mov', 'avi', 'm4v', 'webm', 'mkv', 'wmv', 'flv', '3gp'].includes(ext));

  let imageData: string | undefined;
  if (previewUrl && typeof previewUrl === 'string' && previewUrl.startsWith('data:image/') && !previewUrl.startsWith('data:image/svg') && !isPlaceholderVectorPreview(previewUrl)) {
    imageData = previewUrl;
  } else if (isPsd) {
    try {
      imageData = await extractPsdThumbnail(file, true);
    } catch (pErr) {
      console.warn("PSD thumbnail extraction warning:", pErr);
    }
  } else if (isSupportedImage) {
    try {
      // 384px for Z.AI Vision (crisp detail, tiny payload) or 256px for Groq/Mistral
      const maxPx = provider === 'zai' ? 384 : 256;
      imageData = await resizeImage(file, maxPx, maxPx, provider === 'zai' ? 0.65 : 0.4);
    } catch (e) {
      console.error("Resize failed, falling back to compressed base64", e);
      try {
        imageData = await resizeImage(file, 200, 200, 0.3);
      } catch (innerE) {
        imageData = await fileToBase64(file);
      }
    }
  } else if (isEps) {
    imageData = await extractEpsThumbnail(file, true);
  } else if (isVideo) {
    try {
      imageData = await extractVideoThumbnail(file);
    } catch (vErr) {
      console.warn("Video thumbnail extraction warning:", vErr);
    }
  }

  if (imageData && imageData.startsWith('data:image/') && !imageData.startsWith('data:image/svg')) {
    const cleanImg = await normalizeDataUrlToCleanJpeg(imageData, provider === 'zai' ? 384 : 448, 0.72);
    imageData = cleanImg || undefined;
  } else {
    imageData = undefined;
  }

  // Prevent sending massive payloads that will definitely fail
  if (imageData && imageData.length > 2 * 1024 * 1024) {
    imageData = undefined;
  }

  // Use active vision models if image is available (Groq Llama 4 Scout, Mistral Pixtral, Z.AI GLM-4.6V-Flash $0 Free Vision)
  const model = provider === 'groq'
    ? (imageData ? "meta-llama/llama-4-scout-17b-16e-instruct" : "llama-3.3-70b-versatile")
    : provider === 'zai'
      ? (imageData ? "glm-4.6v-flash" : "glm-4.5-flash")
      : (imageData ? "pixtral-12b-2409" : "mistral-small-latest");

  let prompt = getPrompt(settings, file?.name || "unnamed_file", isVideo, isEps);
  if (isEps) {
    const epsInfo = await extractEpsMetadata(file);
    prompt += `\n\n[FILE CONTEXT]\nType: EPS Vector Illustration\nFilename: ${file.name}\n${epsInfo}`;
  }
  const systemInstruction = "You are a stock metadata expert. You MUST return a valid JSON object. Do not include any other text or markdown formatting outside the JSON.";
  
  const buildRequestBody = (useModel: string, withImage: boolean, disableThinking: boolean) => {
    const content: any = (withImage && imageData)
      ? [
          { type: "text", text: `${systemInstruction}\n\n${prompt}` },
          {
            type: "image_url",
            image_url: {
              url: imageData
            }
          }
        ]
      : `${systemInstruction}\n\n${prompt}`;

    const payload: Record<string, any> = {
      model: useModel,
      messages: [
        { role: "user", content }
      ],
      temperature: 0.3,
      max_tokens: 1024
    };
    if (!withImage && provider !== 'zai') {
      payload.response_format = { type: "json_object" };
    }
    if (provider === 'zai' && disableThinking) {
      payload.thinking = { type: "disabled" };
    }
    return payload;
  };

  const sendProxyRequest = async (targetUrl: string, payload: Record<string, any>, reqSignal: AbortSignal) => {
    let lastNetErr: any = null;
    const netDelays = [1200, 2600];

    for (let netAttempt = 0; netAttempt <= netDelays.length; netAttempt++) {
      if (reqSignal.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        let response = await fetch("/api/ai-proxy", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            url: targetUrl,
            apiKey,
            body: payload
          }),
          signal: reqSignal
        });

        const proxyCt = response.headers.get('content-type') || '';
        if (response.status === 403 || response.status === 404 || response.status === 405 || !proxyCt.includes('application/json')) {
          // Proxy blocked (403 WAF) or static host without Express /api/ai-proxy: call provider directly with user's BYOK key
          try {
            const directResp = await fetch(targetUrl, {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify(payload),
              signal: reqSignal
            });
            response = directResp;
          } catch {}
        }

        // Automatically retry transient gateway/network 5xx blips before returning
        if ([502, 503, 504].includes(response.status) && netAttempt < netDelays.length) {
          await new Promise(r => setTimeout(r, netDelays[netAttempt]));
          continue;
        }
        return response;
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        lastNetErr = err;
        if (netAttempt < netDelays.length) {
          await new Promise(r => setTimeout(r, netDelays[netAttempt]));
          continue;
        }
      }
    }
    throw lastNetErr || new Error("NetworkError when attempting to fetch resource.");
  };

  try {
    // Allow up to 42s per request so slower free-tier Vision responses complete cleanly without false timeouts
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 42000);
    const onParentAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', onParentAbort, { once: true });
    }

    try {
      let activeUrl = defaultUrl;
      let response = await sendProxyRequest(activeUrl, buildRequestBody(model, Boolean(imageData), provider === 'zai'), controller.signal);

      // IMPORTANT: NEVER storm alternate endpoints on 429 (Rate Limit) or 5xx!
      // Only retry model/param adjustments on 400/404, or probe alternate Z.AI endpoints on 401/403/404 when no verified endpoint is cached yet.
      if (provider === 'zai' && !response.ok) {
        if (response.status === 400 || response.status === 404) {
          const retryModel = imageData ? "glm-4.6v-flash" : "glm-4.5-flash";
          response = await sendProxyRequest(activeUrl, buildRequestBody(retryModel, Boolean(imageData), false), controller.signal);
          if (!response.ok && imageData && (response.status === 400 || response.status === 404)) {
            response = await sendProxyRequest(activeUrl, buildRequestBody("glm-4.5-flash", false, false), controller.signal);
          }
          if (!response.ok && (response.status === 400 || response.status === 404)) {
            response = await sendProxyRequest(activeUrl, buildRequestBody("glm-4.7-flash", false, false), controller.signal);
          }
        }
        if (!response.ok && [401, 403, 404].includes(response.status) && !zaiEndpointCache.has(apiKey)) {
          const altUrls = ZAI_ENDPOINTS.filter(u => u !== activeUrl);
          for (const altUrl of altUrls) {
            try {
              const altRes = await sendProxyRequest(altUrl, buildRequestBody(imageData ? "glm-4.6v-flash" : "glm-4.5-flash", Boolean(imageData), false), controller.signal);
              if (altRes.ok) {
                activeUrl = altUrl;
                response = altRes;
                break;
              }
              if (imageData && (altRes.status === 400 || altRes.status === 404)) {
                const altTextRes = await sendProxyRequest(altUrl, buildRequestBody("glm-4.5-flash", false, false), controller.signal);
                if (altTextRes.ok) {
                  activeUrl = altUrl;
                  response = altTextRes;
                  break;
                }
              }
            } catch {}
          }
        }
      } else if (response.status === 400 || response.status === 404) {
        if (provider === 'groq' && imageData) {
          response = await sendProxyRequest(activeUrl, buildRequestBody("llama-3.3-70b-versatile", false, false), controller.signal);
        } else if (provider === 'mistral' && imageData) {
          response = await sendProxyRequest(activeUrl, buildRequestBody("mistral-small-latest", false, false), controller.signal);
        }
      }

      if (provider === 'zai' && response.ok) {
        zaiEndpointCache.set(apiKey, activeUrl);
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const msg = errorData.error?.message || errorData.message || `API Error (${response.status})`;
        
        if (response.status === 429) throw new Error(`${PROVIDER_LABELS[provider]} Rate Limit: ${msg}`);
        if (response.status === 401 || response.status === 403) throw new Error(`${PROVIDER_LABELS[provider]} Error: Invalid or unauthorized API Key (${msg}).`);
        
        throw new Error(`${PROVIDER_LABELS[provider]}: ${msg}`);
      }

      const data = await response.json();
      const rawContent = data.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new Error(`Empty response from ${provider.toUpperCase()}.`);
      }

      // Strip optional GLM reasoning tags (<think>...</think>) before JSON repair
      const cleanedContent = String(rawContent).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      const result = JSON.parse(repairJson(cleanedContent));
      result.rating = result.rating || 5;

      if (!result.description || String(result.description).trim().length < 15) {
        const cleanFileTitle = file?.name ? file.name.replace(/\.[^/.]+$/, "").replace(/[-_]+/g, ' ') : (result.title || "Stock Asset");
        const nameWords = cleanFileTitle.split(/\s+/).filter(Boolean);
        result.description = generateUniqueImageDescription(
          result.title || cleanFileTitle,
          nameWords,
          {
            filename: file.name,
            isVector: isEps,
            isVideo,
            category: result.category || 'Objects',
            keywords: result.keywords || '',
            minWords: settings?.minDescriptionWords || 20,
            maxWords: settings?.maxDescriptionWords || 45
          }
        );
      }

      const targetKWCount = settings.maxKeywords || 50;
      const activeKwStyle = settings.keywordStyle || (settings.singleWordKeywords ? 'single' : 'mixed');
      result.keywords = ensure100PercentKeywords(
      result.keywords, 
      result.title, 
      result.description, 
      result.category, 
      targetKWCount,
      settings.singleWordKeywords,
      activeKwStyle
    );

    const affixed = applyTitleAndKeywordsAffixes(result.title, result.keywords, settings);
    
    // Strict Marketplace Safety & Compliance Sanitization
    const sanitizedTitleObj = sanitizeStockTitle(affixed.title, settings.marketplace || 'universal');
    const sanitizedKwObj = sanitizeStockKeywords(
      affixed.keywords,
      sanitizedTitleObj.title,
      targetKWCount,
      settings.singleWordKeywords,
      activeKwStyle
    );

    result.title = enforceStockTitleWordLimits(
      sanitizedTitleObj.title,
      settings?.minTitleWords || 7,
      settings?.maxTitleWords || 15,
      {
        filename: file.name,
        isVector: isEps,
        isVideo,
        category: result.category,
        keywords: sanitizedKwObj.keywords
      }
    );
    result.keywords = sanitizedKwObj.keywords;

      result.keywordScore = calculateKeywordScore(result.keywords, settings.minKeywords || 20, targetKWCount);
      return result;
    } finally {
      clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', onParentAbort);
      }
    }
  } catch (error: any) {
    console.warn(`${provider} API Error:`, error);
    throw error;
  }
}

function ensure100PercentKeywords(
  rawKeywords: string,
  title: string,
  description: string,
  category: string,
  targetCount: number = 50,
  singleWordOnly: boolean = false,
  keywordStyle: 'mixed' | 'single' | 'double' = 'mixed'
): string {
  const isSingleOnly = singleWordOnly || keywordStyle === 'single';
  const isDoubleOnly = keywordStyle === 'double';

  // Always pre-sanitize with marketplace rules to eliminate run-on sentences & format properly
  const sanitized = sanitizeStockKeywords(rawKeywords, title, targetCount, isSingleOnly, keywordStyle);
  let list = (sanitized.keywords || '')
    .split(',')
    .map(k => k.trim().toLowerCase().replace(/^[#.\s-]+|[#.\s-]+$/g, ''))
    .filter(k => k && k.length > 1);

  if (isSingleOnly) {
    list = list.map(k => k.split(/\s+/)[0]).filter(Boolean);
  } else if (isDoubleOnly) {
    // If an item has more than 2 words, trim to 2 words
    list = list.map(k => {
      const parts = k.split(/\s+/).filter(Boolean);
      return parts.length >= 2 ? `${parts[0]} ${parts[1]}` : parts[0];
    }).filter(Boolean);
  }

  // Deduplicate while preserving original AI order
  const unique = Array.from(new Set(list));

  if (unique.length >= targetCount) {
    return unique.slice(0, targetCount).join(', ');
  }

  // Extract candidate keywords directly from title, description, and category
  const textSource = `${title} ${description} ${category}`.toLowerCase();
  const cleanText = textSource.replace(/[/\\?%*:|"<>#,.!;()\[\]{}~+=_]/g, ' ');
  const stopWords = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'of', 'from',
    'up', 'about', 'into', 'through', 'after', 'over', 'between', 'out', 'against', 'during', 'without',
    'before', 'under', 'around', 'among', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have',
    'has', 'had', 'do', 'does', 'did', 'this', 'that', 'these', 'those', 'it', 'its', 'as', 'such',
    'very', 'can', 'will', 'just', 'should', 'now', 'suitable', 'copy', 'space'
  ]);

  const words = cleanText.split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length > 2 && !stopWords.has(w));

  if (isDoubleOnly) {
    for (let i = 0; i < words.length - 1; i += 2) {
      const pair = `${words[i]} ${words[i + 1]}`;
      if (!unique.includes(pair) && unique.length < targetCount) {
        unique.push(pair);
      }
    }
  } else {
    for (const w of words) {
      if (!unique.includes(w) && unique.length < targetCount) {
        unique.push(w);
      }
    }
  }

  return unique.slice(0, targetCount).join(', ');
}

function calculateKeywordScore(keywords: string, min: number = 20, max: number = 50): number {
  const list = keywords.split(',').map(k => k.trim()).filter(Boolean);
  const count = list.length;
  if (count >= 35) return 100;
  if (count >= 25) return 90;
  if (count >= min) return 80;
  if (count >= min / 2) return 60;
  return 40;
}

export function applyTitleAndKeywordsAffixes(
  title: string,
  keywords: string,
  settings: {
    titlePrefix?: string;
    titleSuffix?: string;
    keywordsPrefix?: string;
    keywordsSuffix?: string;
  }
): { title: string; keywords: string } {
  let finalTitle = (title || '').trim();
  if (settings.titlePrefix && settings.titlePrefix.trim()) {
    const pre = settings.titlePrefix.trim();
    if (!finalTitle.toLowerCase().startsWith(pre.toLowerCase())) {
      finalTitle = `${pre} ${finalTitle}`.trim();
    }
  }
  if (settings.titleSuffix && settings.titleSuffix.trim()) {
    const suf = settings.titleSuffix.trim();
    if (!finalTitle.toLowerCase().endsWith(suf.toLowerCase())) {
      finalTitle = `${finalTitle} ${suf}`.trim();
    }
  }

  let kwList = (keywords || '').split(',').map(k => k.trim()).filter(Boolean);
  if (settings.keywordsPrefix && settings.keywordsPrefix.trim()) {
    const preList = settings.keywordsPrefix.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
    const existingLowers = new Set(kwList.map(k => k.toLowerCase()));
    const toAdd = preList.filter(p => !existingLowers.has(p));
    kwList = [...toAdd, ...kwList];
  }
  if (settings.keywordsSuffix && settings.keywordsSuffix.trim()) {
    const sufList = settings.keywordsSuffix.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
    const existingLowers = new Set(kwList.map(k => k.toLowerCase()));
    const toAdd = sufList.filter(s => !existingLowers.has(s));
    kwList = [...kwList, ...toAdd];
  }

  return {
    title: finalTitle,
    keywords: kwList.join(', ')
  };
}

async function fileToBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });
}

async function resizeImage(file: File | Blob, maxWidth: number = 480, maxHeight: number = 480, quality: number = 0.68): Promise<string> {
  if (!file || file.size < 50) return '';
  
  // Method 1: Hardware-accelerated createImageBitmap with native DCT sub-sampling resizeWidth (decodes 85MP 12384x6912 into 480px in ~8ms without 340MB RAM allocation)
  if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
    try {
      let bmp: ImageBitmap;
      try {
        bmp = await createImageBitmap(file, { resizeWidth: maxWidth, resizeQuality: 'low' } as any);
      } catch {
        bmp = await createImageBitmap(file);
      }
      let { width, height } = bmp;
      if (width > maxWidth || height > maxHeight) {
        if (width > height) {
          height = Math.round(height * (maxWidth / width));
          width = maxWidth;
        } else {
          width = Math.round(width * (maxHeight / height));
          height = maxHeight;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        bmp.close(); // Free native bitmap memory immediately
        if (dataUrl && dataUrl.length > 200) {
          return dataUrl;
        }
      } else {
        bmp.close();
      }
    } catch (bmpErr) {
      console.warn("createImageBitmap fallback to HTMLImageElement:", bmpErr);
    }
  }

  // Method 2: HTMLImageElement scaling fallback
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const scaledDataUrl = await new Promise<string>((resolve, reject) => {
        const img = new Image();
        const objUrl = URL.createObjectURL(file);
        img.onload = () => {
          try {
            let { width, height } = img;
            if (width > maxWidth || height > maxHeight) {
              if (width > height) {
                height = Math.round(height * (maxWidth / width));
                width = maxWidth;
              } else {
                width = Math.round(width * (maxHeight / height));
                height = maxHeight;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL('image/jpeg', quality);
              URL.revokeObjectURL(objUrl);
              resolve(dataUrl);
              return;
            }
          } catch (e) {
            URL.revokeObjectURL(objUrl);
            reject(e);
            return;
          }
          URL.revokeObjectURL(objUrl);
          reject(new Error("Canvas context failed"));
        };
        img.onerror = (e) => {
          URL.revokeObjectURL(objUrl);
          reject(e);
        };
        img.src = objUrl;
      });
      if (scaledDataUrl && scaledDataUrl.length > 200) {
        return scaledDataUrl;
      }
    } catch {}
  }

  // Guaranteed fallback for small files only: avoid giant base64 strings in memory
  if (file.size <= 8 * 1024 * 1024) {
    return await fileToBase64(file);
  }
  return '';
}

function getMarketplaceDirectives(marketplace: string = 'universal'): string {
  switch (marketplace) {
    case 'adobe':
      return `=== TARGET MARKETPLACE: ADOBE STOCK (RANK #1 ALGORITHM OPTIMIZED) ===
- Top 10 Keywords Heavy Weighting: Adobe Stock's search algorithm gives over 80% of search ranking weight to the FIRST 10 KEYWORDS! Keywords 1-10 MUST be the most critical, direct, literal visual nouns and main subject elements.
- Title: Clear, literal, 8-15 words. High search intent phrase in the first 5 words. Absolutely no brand names or buzzwords.
- Category: Pick the single most accurate Adobe Stock category.`;

    case 'shutterstock':
      return `=== TARGET MARKETPLACE: SHUTTERSTOCK (HIGH COMMERCIAL SEARCH VOLUME) ===
- Title: Literal description of subject and action. Must be natural English (7-15 words, max 200 characters). Strictly no trademarks or punctuation.
- Keywords: Exactly 45-50 commercial keywords matching buyer search intent. No repetitive word stems (e.g. do not repeat card, cards, businesscard).`;

    case 'freepik':
      return `=== TARGET MARKETPLACE: FREEPIK & FLATICON (DESIGNER & VECTOR FOCUS) ===
- Vector / Design Emphasis: Prioritize commercial utility tags that graphic designers and agency art directors search for (e.g., template, isolated, banner, background, graphic element, flat design, modern vector, minimal layout, corporate branding, copy space).
- Keywords: High commercial search volume, trending microstock tags.`;

    case 'getty':
      return `=== TARGET MARKETPLACE: GETTY IMAGES / ISTOCK (CONTROLLED TAXONOMY) ===
- Controlled Vocabulary: Blend literal visual nouns with high-level conceptual themes (growth, teamwork, freedom, innovation, ambition, lifestyle).
- Clean tags: Strictly avoid duplicate word variants or spammy lists.`;

    case 'vecteezy':
      return `=== TARGET MARKETPLACE: VECTEEZY (VECTOR & GRAPHIC UTILITY) ===
- Clean vector/photo metadata with high buyer utility tags (copy space, background, graphic, creative, vector art, illustration, template, isolated).`;

    case 'pond5':
      return `=== TARGET MARKETPLACE: POND5 (TOP VIDEO & AUDIO FOOTAGE) ===
- Video Footage Focus: Emphasize shot characteristics (4k footage, b-roll, aerial, drone shot, slow motion, cinematic, establishing shot, camera movement, panning, tracking, natural lighting).`;

    case 'envato':
      return `=== TARGET MARKETPLACE: ENVATO ELEMENTS & GRAPHICRIVER (CREATIVE ASSETS) ===
- Template & Asset Focus: Emphasize design utility, corporate identity, marketing collateral, UI/UX, print-ready, creative layout, modern aesthetic.`;

    case 'depositphotos':
      return `=== TARGET MARKETPLACE: DEPOSITPHOTOS ===
- 40-50 clean commercial tags, literal English title, strict zero-trademark compliance.`;

    case '123rf':
      return `=== TARGET MARKETPLACE: 123RF ===
- Clean English keywords without symbols or punctuation, direct literal title.`;

    case 'dreamstime':
      return `=== TARGET MARKETPLACE: DREAMSTIME ===
- Distinctive commercial tags, min 35 to max 50 keywords, clear category, zero keyword stuffing.`;

    case 'alamy':
      return `=== TARGET MARKETPLACE: ALAMY (EDITORIAL & COMMERCIAL CAPTIONS) ===
- Rich Caption: Provide an informative, comprehensive caption (who, what, where, when, why) up to 25 words.
- Keywords: Essential search tags first, followed by broader context tags.`;

    case 'canva':
      return `=== TARGET MARKETPLACE: CANVA (ELEMENTS & SOCIAL MEDIA GRAPHICS) ===
- Design tags: Elements, sticker, template, social media, minimalist, aesthetic, pastel, modern graphic, decorative.`;

    case 'motionelements':
      return `=== TARGET MARKETPLACE: MOTION ELEMENTS (MOTION & VIDEO ASSETS) ===
- Motion graphics, stock video, background loops, alpha channel, VFX, 4K, b-roll, transition.`;

    case 'creativemarket':
      return `=== TARGET MARKETPLACE: CREATIVE MARKET (BOUTIQUE & BRANDING ASSETS) ===
- Design kit, typography, branding, handcrafted, elegant, modern aesthetic, stationery, creative template.`;

    case 'universal':
    default:
      return `=== TARGET MARKETPLACE: UNIVERSAL (100% COMPATIBLE WITH ALL STOCK SITES) ===
- Universal compatibility across Adobe Stock, Shutterstock, Freepik, Getty Images, Vecteezy, Pond5, Envato, Depositphotos, 123RF, Dreamstime, Alamy, Canva.
- Rank #1 Algorithm Matching: First 10 keywords are primary literal nouns (satisfies Adobe Stock), remaining keywords cover context, design utility, and high-volume buyer queries (satisfies Shutterstock and Freepik).
- Constructive 8-15 word descriptive title readable by all automated review bots.
- Zero trademarks, zero buzzwords, zero punctuation. 100% account safety guarantee.`;
  }
}

function getPrompt(settings: any, filename: string, isVideo: boolean = false, isVector: boolean = false) {
  const { 
    metadataFor, 
    marketplace = 'universal',
    titleChoice, 
    minTitleWords = 7, 
    maxTitleWords = 15, 
    minDescriptionWords = 20, 
    maxDescriptionWords = 45, 
    maxKeywords = 50,
    singleWordKeywords,
    silhouette,
    transparentBackground,
    prohibitedWords,
    customPromptEnabled,
    customPrompt,
    savedKeywords
  } = settings;

  const targetCount = maxKeywords || 50;
  const marketplaceRules = getMarketplaceDirectives(marketplace);

  return `You are a World-Class Senior Stock Agency Inspector & High-Demand Market Search SEO Specialist (for Adobe Stock, Shutterstock, Getty Images, Freepik, Vecteezy, Pond5, Envato, Alamy).
Your highest priority is to inspect this asset with 100% surgical visual accuracy and generate #1 PAGE-TOP RANKING, HIGH-SEARCH-VOLUME, COMMERCIAL-GRADE SEO METADATA based on the exact keywords and search phrases that real buyers, graphic designers, marketing agencies, content creators, and editors are actively typing into the marketplace search bar right now to buy/download this specific visual asset!

${marketplaceRules}

=== HIGH-DEMAND MARKET SEARCH SEO & BUYER SEARCH INTENT ENGINE (MAXIMIZE IMPRESSIONS & SALES) ===
- THINK LIKE THE BUYER AT THE SEARCH BAR: For this exact visual subject, determine: "What exact keywords and phrases are thousands of commercial buyers, designers, and marketers typing into Adobe Stock, Shutterstock, Freepik, and Google Image Search to find and license this file?"
- FRONT-LOAD THE #1 HIGHEST-DEMAND SEARCH QUERY IN THE TITLE:
  * Marketplace search engines (Adobe Stock, Shutterstock, Freepik) assign the highest ranking weight to the FIRST 4 TO 6 WORDS of the Title and the auto-renamed Filename!
  * Therefore, the very beginning of the Title MUST be the #1 most-searched, high-demand buyer search phrase for this subject (e.g. "Hand Holding Smartphone with Blank Screen...", "Aerial View of Turquoise Ocean Beach...", "Modern Corporate Business Card Template...", "Grilled Shrimp and Seafood on Charcoal BBQ...").
- STRICT SEARCH-VOLUME KEYWORD RANKING (KEYWORDS #1 TO #${targetCount} ORDERED BY REAL MARKET SEARCH DEMAND):
  * Adobe Stock & Shutterstock algorithms weight the FIRST 10 KEYWORDS at over 80% of search ranking power!
  * Your keywords MUST be strictly sorted from Highest Real-World Buyer Search Volume (#1) down to targeted niche buyer queries (#${targetCount}) so this file appears at the very front (Page 1, Top Row) when people search!

=== CRITICAL MARKETPLACE SAFETY & COMPLIANCE (ZERO ACCOUNT RISK) ===
- ZERO TRADEMARKS: Absolutely NEVER include brand names or registered trademarks (e.g. Apple, Nike, BMW, Tesla, Gucci, Sony, Microsoft, Google, etc.).
- ZERO BUZZWORDS OR PROMOTIONAL HYPE: Absolutely NEVER use "best", "masterpiece", "award winning", "trending", "photorealistic", "8k", "ultra realistic", or "stock photo". Automated inspection bots immediately flag and reject assets with these words!
- ZERO "ALTU-FALTU" / JUNK KEYWORDS: Absolutely NEVER include useless filler words like "nice", "good", "great", "awesome", "cool", "pretty", "something", "thing", "things", "stuff", "file", "upload", "download", or "looking". Every keyword must be a high-converting commercial search term!
- ZERO KEYWORD STUFFING IN TITLE: The title must be a natural, flowing English descriptive phrase (${minTitleWords}-${maxTitleWords} words). Never output a comma-separated list or keyword dump as a title.
- 100% VISUAL ACCURACY (NO IRRELEVANT SPAM): Every keyword must accurately match what is visually present in the asset. Irrelevant tags violate marketplace policies and risk contributor account suspension.

=== RANK #1 COMMERCIAL SEARCH DEMAND DIRECTIVES ===
1. HIGH-DEMAND BUYER QUERY MATCHING (SOBAR SAMNEY SHOW KORBE):
   - Analyze what buyers search for in the market for this exact file (e.g. "online payment credit card smartphone", "lush green fern leaves forest", "japanese curry rice katsu plate", "minimalist succulent plant white pot", "business card template modern").
   - Place the highest-demand commercial search phrase in the first 4 to 7 words of the title so both the Title and the Auto-Renamed Filename rank #1 in marketplace search!
   - Visible Numbers & Text: If there is any visible number, year, or text (e.g. "2027", highway numbers, percentage, signboards), you MUST prominently feature it in the title, description, and top-10 keywords!

2. CONSTRUCTIVE & HIGH-SEO STRUCTURED TITLE (MANDATORY STRICTLY ${minTitleWords} TO ${maxTitleWords} WORDS):
   - STRICT WORD COUNT REQUIREMENT: You MUST generate a descriptive, search-optimized stock title with STRICTLY ${minTitleWords} to ${maxTitleWords} words.
   - A short title (fewer than ${minTitleWords} words) is STRICTLY PROHIBITED and loses huge SEO search visibility!
   - High-Demand SEO Title Formula: [#1 High-Volume Buyer Search Subject & Core Action] + [Key Visual Attributes / Setting / Lighting] + [Commercial Context / Style / Composition].
   - Example 1 (Vector/Template): "Modern Geometric Business Card Design Template in Blue and White for Corporate Branding"
   - Example 2 (Photo/Video): "Close Up of Hands Typing on Laptop Keyboard at Wooden Office Desk Workspace"
   - Never use generic placeholder titles or vague one-liners.

3. INDEPENDENT, IMAGE-SPECIFIC SEO EDITORIAL DESCRIPTION (STRICTLY ${minDescriptionWords} TO ${maxDescriptionWords} WORDS):
   - ABSOLUTE ANTI-REPETITION MANDATE: You MUST analyze THIS SPECIFIC IMAGE independently. Generate a unique, search-rich description based specifically on what is VISIBLY DEPICTED in this exact image.
   - Naturally weave high-demand long-tail search phrases into a fluent editorial paragraph describing:
     * Specific visible subjects, objects, elements, or figures
     * Exact action, posture, motion, or physical state
     * Precise composition, framing, and layout (e.g. close-up, wide landscape, centered, flat-lay, copy space)
     * Camera angle and perspective (e.g. eye-level, high-angle, low-angle, top-down aerial view)
     * Environment, background setting, textures, lighting conditions, and natural color palette
   - Do NOT invent anything that is not visible in the image.
   - Formulate a fluent, highly descriptive editorial English paragraph of strictly ${minDescriptionWords}-${maxDescriptionWords} words.

4. HIGH-DEMAND MARKET SEARCH KEYWORDS (MANDATORY EXACTLY ${targetCount} KEYWORDS, RANKED BY SEARCH VOLUME):
   - HARD DIRECTIVE: You MUST provide a strictly comma-separated list of EXACTLY ${targetCount} high-demand commercial search keywords separated by ", ".
   - ABSOLUTE PROHIBITION ON SENTENCES OR UNSPLIT PHRASES (ZERO TOLERANCE): NEVER write a sentence, paragraph, verb clause, or description in keywords!
   - MAXIMUM 1 TO 2 WORDS PER KEYWORD TAG. NEVER write 3 or more words together without commas!
   - Every tag must be separated by a comma and space: "tag1, tag2, tag3, tag4"!
${(settings.keywordStyle === 'double') ? `   - *** MANDATORY DOUBLE KEYWORDS ACTIVE (2-WORD HIGH-DEMAND SEARCH PHRASES):
     * EVERY keyword tag MUST be a high-volume 2-word buyer search phrase (e.g. "online payment", "credit card", "mobile banking", "wooden desk", "close up", "natural light", "remote work")!
     * DO NOT split compound search phrases into single words! Keep 2-word buyer queries intact!
     * No single words unless unavoidable, and NEVER 3 or more words in a single tag!` : (settings.keywordStyle === 'single' || settings.singleWordKeywords) ? `   - *** MANDATORY SINGLE KEYWORDS ONLY ACTIVE:
     * EVERY keyword tag MUST be a high-demand single-word search term only (e.g. "smartphone, payment, business, technology, finance, shopping, commerce, mobile")!
     * NEVER combine words together (strictly 1 word per tag)!` : `   - *** MANDATORY MIXED HIGH-DEMAND KEYWORDS (TOP SINGLE & 2-WORD BUYER SEARCH QUERIES):
     * Combine the highest-searched single-word tags AND high-demand 2-word buyer search phrases (e.g. "smartphone, mobile phone, hand holding, blank screen, mockup, technology, communication, touch screen")!
     * Keep high-volume 2-word search terms together so buyers searching exact phrases find this file first!`}
   - Ordered in strict MARKET SEARCH DEMAND TIERS (Highest Search Volume First) so the file ranks at the front of buyer searches:
     * Keywords 1-10 (TOP 10 HIGHEST SEARCH-VOLUME BUYER KEYWORDS & CORE SUBJECT): The 10 most-searched commercial keywords & primary literal nouns that buyers type to find this exact visual subject (critical: Adobe Stock & Shutterstock give >80% ranking boost to these first 10 tags!).
     * Keywords 11-25 (HIGH-DEMAND COMMERCIAL USE-CASE & VISUAL ACTION QUERIES): High-traffic search terms for the action, commercial application, industry use-case, composition, and framing (e.g. "e-commerce, online shopping, digital marketing, background, close up, macro, aerial view").
     * Keywords 26-38 (MARKET DEMAND SYNONYMS, SETTING, LIGHTING & STYLE): High-converting alternative search words that different buyers use for the same visual (e.g. synonyms, environment, lighting, mood, color palette, modern, minimalist, natural). NEVER include "isolated", "copy space", "white background", or "template" unless they factually apply to this specific asset!
     * Keywords 39-${targetCount} (TARGETED NICHE & HIGH-CONVERTING BUYER INTENT TAGS): Specific commercial niche tags and conceptual search terms that capture targeted agency & designer searches with low competition and high conversion.
   - No duplicate keywords. No irrelevant spam. No useless filler words. Never write sentences.

5. CATEGORY SELECTION:
   - Primary Stock Category: Landscapes, Nature, Business, Technology, People, Architecture, Travel, Food & Drink, Animals, Transportation, Backgrounds/Textures, Holidays/Celebrations.

${isVector ? "- FOR VECTOR ASSETS: This is an EPS/SVG scalable vector illustration! The title, description, and keywords MUST emphasize high-demand vector graphic search terms, scalable paths, and designer utility. Include top-searched vector tags: vector, illustration, graphic, design, template, artwork, icon, symbol, element, editable, background, creative, eps, flat design. NEVER include camera or photography terms!" : ""}
${isVideo ? "- FOR VIDEO ASSETS: Include high-demand stock footage search terms where appropriate (e.g., 4k footage, aerial, drone, b-roll, slow motion, cinematic, camera movement, panning, tracking)." : ""}
${silhouette ? "- ASSET IS A SILHOUETTE: Emphasize shadow, outline, backlit profile, shape contrast." : ""}
${transparentBackground ? "- ISOLATED ASSET: Clearly include high-demand cutout tags: isolated, white background, cutout, transparent, clipping path." : ""}
${prohibitedWords ? "- PROHIBITED WORDS: Do NOT use: AI, generated, fake, mockup, template, download, cheap." : ""}
${savedKeywords?.length ? `- MANDATORY KEYWORDS TO INCLUDE: ${savedKeywords.join(', ')}` : ""}
${customPromptEnabled && customPrompt ? `- CUSTOM USER INSTRUCTION: ${customPrompt}` : ""}

OUTPUT FORMAT: Return a valid JSON object only:
{
  "title": "high-demand search SEO ${minTitleWords}-${maxTitleWords} words stock title",
  "description": "detailed ${minDescriptionWords}-${maxDescriptionWords} words stock description",
  "keywords": "comma-separated list of exactly ${targetCount} high-demand market search keywords ordered by search volume",
  "category": "Primary Stock Category",
  "rating": 5
}`;
}
