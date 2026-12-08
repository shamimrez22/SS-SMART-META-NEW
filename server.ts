import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.raw({ type: ['application/postscript', 'application/octet-stream', 'image/x-eps', 'image/eps', 'video/*'], limit: '150mb' }));
  app.use(express.json({ limit: '150mb' }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Concurrency semaphore for Ghostscript/ImageMagick EPS renders so bulk 50+ EPS uploads never saturate CPU or block /api/generate-metadata
  let activeEpsRenders = 0;
  const epsRenderQueue: Array<() => void> = [];
  const acquireEpsRenderSlot = (): Promise<void> => {
    if (activeEpsRenders < 4) {
      activeEpsRenders++;
      return Promise.resolve();
    }
    return new Promise(resolve => {
      epsRenderQueue.push(() => {
        activeEpsRenders++;
        resolve();
      });
    });
  };
  const releaseEpsRenderSlot = () => {
    activeEpsRenders = Math.max(0, activeEpsRenders - 1);
    const next = epsRenderQueue.shift();
    if (next) next();
  };

  // High-performance EPS/AI vector preview rendering endpoint supporting all MIME types & raw binary
  app.post("/api/render-eps", express.raw({ type: () => true, limit: "200mb" }), async (req, res) => {
    await acquireEpsRenderSlot();
    let buffer: Buffer | null = null;

    if (Buffer.isBuffer(req.body) && req.body.length > 0) {
      // Check if it's a JSON payload passed as raw buffer
      if (req.body[0] === 0x7B) { // '{'
        try {
          const parsed = JSON.parse(req.body.toString("utf8"));
          if (parsed.base64) {
            buffer = Buffer.from(parsed.base64.replace(/^data:[^;]+;base64,/, ""), "base64");
          }
        } catch {}
      }
      if (!buffer) {
        buffer = req.body;
      }
    } else if (req.body && typeof req.body === "object" && (req.body as any).base64) {
      buffer = Buffer.from((req.body as any).base64.replace(/^data:[^;]+;base64,/, ""), "base64");
    }

    if (!buffer || buffer.length === 0) {
      releaseEpsRenderSlot();
      return res.status(400).json({ error: { message: "Missing EPS data" } });
    }

    const uniqueId = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const tempEpsPath = path.join(os.tmpdir(), `vector_${uniqueId}.eps`);
    const tempTiffPath = path.join(os.tmpdir(), `preview_${uniqueId}.tif`);
    const tempRawJpgPath = path.join(os.tmpdir(), `raw_${uniqueId}.jpg`);
    const tempJpgPath = path.join(os.tmpdir(), `preview_${uniqueId}.jpg`);

    try {
      // Check if file has a DOS EPS binary header (0xC5D0D3C6)
      let dataToWrite = buffer;
      let tiffOffset = 0;
      let tiffLength = 0;
      if (buffer.length >= 30 && buffer[0] === 0xC5 && buffer[1] === 0xD0 && buffer[2] === 0xD3 && buffer[3] === 0xC6) {
        const psOffset = buffer.readUInt32LE(4);
        const psLength = buffer.readUInt32LE(8);
        tiffOffset = buffer.readUInt32LE(20);
        tiffLength = buffer.readUInt32LE(24);

        if (psOffset > 0 && psLength > 0 && psOffset + psLength <= buffer.length) {
          dataToWrite = buffer.subarray(psOffset, psOffset + psLength);
        }
      }

      await fs.promises.writeFile(tempEpsPath, dataToWrite);

      const isPdfBased = dataToWrite.subarray(0, 10).toString("binary").startsWith("%PDF-");
      const headText = dataToWrite.subarray(0, Math.min(dataToWrite.length, 131072)).toString("binary");
      const isSvgBased = /^\s*(<\?xml|<!DOCTYPE\s+svg|<svg[\s>])/i.test(headText) || headText.slice(0, 4096).includes("<svg");
      let rendered = false;

      const isHires = req.query.hires === 'true';
      const requestedSize = Number(req.query.size);
      const targetDim = requestedSize > 0
        ? Math.max(320, Math.min(8000, requestedSize))
        : (isHires ? 4000 : 640);
      const quality = isHires ? 96 : 88;

      // Parse EPS BoundingBox and Illustrator Artboard dimensions from header/XMP
      let bboxW = 0;
      let bboxH = 0;
      const hiResMatch = headText.match(/%%HiResBoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);
      const stdBboxMatch = headText.match(/%%BoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);
      const bboxMatch = hiResMatch || stdBboxMatch;
      if (bboxMatch) {
        const llx = parseFloat(bboxMatch[1]);
        const lly = parseFloat(bboxMatch[2]);
        const urx = parseFloat(bboxMatch[3]);
        const ury = parseFloat(bboxMatch[4]);
        if (isFinite(llx) && isFinite(lly) && isFinite(urx) && isFinite(ury)) {
          bboxW = Math.abs(urx - llx);
          bboxH = Math.abs(ury - lly);
        }
      }

      let artW = 0;
      let artH = 0;
      const stDimW = headText.match(/<stDim:w>\s*([0-9.]+)\s*<\/stDim:w>/i);
      const stDimH = headText.match(/<stDim:h>\s*([0-9.]+)\s*<\/stDim:h>/i);
      const aiArtSize = headText.match(/%AI5_ArtSize:\s*([0-9.]+)\s+([0-9.]+)/);
      const aiTileBox = headText.match(/%AI3_TileBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);
      if (stDimW && stDimH) {
        artW = parseFloat(stDimW[1]);
        artH = parseFloat(stDimH[1]);
      } else if (aiArtSize) {
        artW = parseFloat(aiArtSize[1]);
        artH = parseFloat(aiArtSize[2]);
      } else if (aiTileBox) {
        artW = Math.abs(parseFloat(aiTileBox[3]) - parseFloat(aiTileBox[1]));
        artH = Math.abs(parseFloat(aiTileBox[4]) - parseFloat(aiTileBox[2]));
      }

      const maxBboxPt = Math.max(bboxW, bboxH, 100);
      const maxAllowedDpi = isHires ? 600 : 300;
      const minAllowedDpi = isHires ? 150 : 96;
      const calcDpi = bboxW > 0 && bboxH > 0
        ? Math.max(minAllowedDpi, Math.min(maxAllowedDpi, Math.round((targetDim * 72) / maxBboxPt)))
        : (isHires ? 300 : 150);

      // 1. Primary vector rasterization (SVG via ImageMagick convert, PDF/EPS via Ghostscript -dEPSCrop)
      if (isSvgBased) {
        const tempSvgPath = `${tempEpsPath}.svg`;
        try {
          await fs.promises.writeFile(tempSvgPath, dataToWrite);
          await execFileAsync("convert", [
            "-density", isHires ? "300" : "150",
            "-background", "white",
            tempSvgPath,
            "-flatten",
            "-resize", `${targetDim}x${targetDim}`,
            "-quality", String(quality),
            tempRawJpgPath
          ], { timeout: 15000 });
          if (fs.existsSync(tempRawJpgPath) && fs.statSync(tempRawJpgPath).size > 0) {
            rendered = true;
          }
        } catch {} finally {
          try { if (fs.existsSync(tempSvgPath)) await fs.promises.unlink(tempSvgPath); } catch {}
        }
      } else if (isPdfBased) {
        try {
          await execFileAsync("gs", [
            "-dSAFER",
            "-dBATCH",
            "-dNOPAUSE",
            "-dQUIET",
            "-dNOPLATFONTS",
            "-sDEVICE=jpeg",
            `-dJPEGQ=${quality}`,
            `-r${calcDpi}`,
            "-dFirstPage=1",
            "-dLastPage=1",
            "-dTextAlphaBits=4",
            "-dGraphicsAlphaBits=4",
            `-sOutputFile=${tempRawJpgPath}`,
            tempEpsPath
          ], { timeout: 24000 });
        } catch {}
        if (fs.existsSync(tempRawJpgPath) && fs.statSync(tempRawJpgPath).size > 0) {
          rendered = true;
        }
      } else {
        try {
          await execFileAsync("gs", [
            "-dSAFER",
            "-dBATCH",
            "-dNOPAUSE",
            "-dQUIET",
            "-dNOPLATFONTS",
            "-dEPSCrop",
            "-sDEVICE=jpeg",
            `-dJPEGQ=${quality}`,
            `-r${calcDpi}`,
            "-dTextAlphaBits=4",
            "-dGraphicsAlphaBits=4",
            `-sOutputFile=${tempRawJpgPath}`,
            tempEpsPath
          ], { timeout: 24000 });
        } catch {}
        if (fs.existsSync(tempRawJpgPath) && fs.statSync(tempRawJpgPath).size > 0) {
          rendered = true;
        }

        if (!rendered) {
          try {
            await execFileAsync("gs", [
              "-dSAFER",
              "-dBATCH",
              "-dNOPAUSE",
              "-dQUIET",
              "-dNOPLATFONTS",
              "-sDEVICE=jpeg",
              `-dJPEGQ=${quality}`,
              `-dDEVICEWIDTHPOINTS=${targetDim}`,
              `-dDEVICEHEIGHTPOINTS=${targetDim}`,
              "-dPDFFitPage",
              "-dTextAlphaBits=4",
              "-dGraphicsAlphaBits=4",
              `-sOutputFile=${tempRawJpgPath}`,
              tempEpsPath
            ], { timeout: 24000 });
          } catch {}
          if (fs.existsSync(tempRawJpgPath) && fs.statSync(tempRawJpgPath).size > 0) {
            rendered = true;
          }
        }

        if (!rendered) {
          try {
            await execFileAsync("convert", [
              "-density", String(Math.min(200, calcDpi)),
              "-background", "white",
              tempEpsPath,
              "-alpha", "remove",
              "-flatten",
              "-resize", `${targetDim}x${targetDim}`,
              "-quality", String(quality),
              tempRawJpgPath
            ], { timeout: 20000 });
            if (fs.existsSync(tempRawJpgPath) && fs.statSync(tempRawJpgPath).size > 0) {
              rendered = true;
            }
          } catch {}
        }
      }

      // 1b. Center and normalize canvas via ImageMagick so vector icons/artwork are always centered in the middle
      if (rendered && fs.existsSync(tempRawJpgPath)) {
        try {
          const { stdout } = await execFileAsync("identify", [
            "-format",
            "%w %h %[fx:(p{0,0}.r>0.94&&p{0,0}.g>0.94&&p{0,0}.b>0.94)+(p{w-1,0}.r>0.94&&p{w-1,0}.g>0.94&&p{w-1,0}.b>0.94)+(p{0,h-1}.r>0.94&&p{0,h-1}.g>0.94&&p{0,h-1}.b>0.94)+(p{w-1,h-1}.r>0.94&&p{w-1,h-1}.g>0.94&&p{w-1,h-1}.b>0.94)]",
            tempRawJpgPath
          ], { timeout: 6000 });

          const parts = stdout.trim().split(/\s+/);
          const rawW = parseInt(parts[0], 10) || targetDim;
          const rawH = parseInt(parts[1], 10) || targetDim;
          const whiteCorners = parseInt(parts[2], 10) || 0;

          const hasLargerArtboard = artW > 0 && artH > 0 && (artW > bboxW * 1.03 || artH > bboxH * 1.03);
          const isWhiteBg = whiteCorners >= 3 || hasLargerArtboard;

          // Determine target canvas aspect ratio (use Illustrator Artboard if available, otherwise balanced canvas)
          let canvasAspect = rawW / Math.max(1, rawH);
          if (artW > 0 && artH > 0) {
            canvasAspect = artW / artH;
          }

          let finalW = targetDim;
          let finalH = targetDim;
          if (canvasAspect >= 1) {
            finalW = targetDim;
            finalH = Math.max(400, Math.round(targetDim / canvasAspect));
          } else {
            finalH = targetDim;
            finalW = Math.max(400, Math.round(targetDim * canvasAspect));
          }

          if (isWhiteBg) {
            // Trim any uneven off-center margins and place the vector artwork dead-center with balanced white margins
            const innerW = Math.round(finalW * 0.84);
            const innerH = Math.round(finalH * 0.84);
            await execFileAsync("convert", [
              tempRawJpgPath,
              "-fuzz", "3%",
              "-trim",
              "+repage",
              "-resize", `${innerW}x${innerH}`,
              "-background", "white",
              "-gravity", "center",
              "-extent", `${finalW}x${finalH}`,
              "-quality", String(quality),
              tempJpgPath
            ], { timeout: 12000 });
          } else {
            // Full-bleed colored background vector: resize cleanly and center on exact aspect ratio
            await execFileAsync("convert", [
              tempRawJpgPath,
              "-resize", `${finalW}x${finalH}^`,
              "-gravity", "center",
              "-extent", `${finalW}x${finalH}`,
              "-quality", String(quality),
              tempJpgPath
            ], { timeout: 12000 });
          }

          if (!fs.existsSync(tempJpgPath) || fs.statSync(tempJpgPath).size === 0) {
            await fs.promises.copyFile(tempRawJpgPath, tempJpgPath);
          }
        } catch {
          await fs.promises.copyFile(tempRawJpgPath, tempJpgPath);
        }
      }

      // 2. Fallback: Embedded TIFF in DOS EPS Header (flattened onto clean white background)
      if (!rendered && tiffOffset > 0 && tiffLength > 0 && tiffOffset + tiffLength <= buffer.length) {
        try {
          const tiffBuf = buffer.subarray(tiffOffset, tiffOffset + tiffLength);
          await fs.promises.writeFile(tempTiffPath, tiffBuf);
          await execFileAsync("convert", [
            tempTiffPath,
            "-background", "white",
            "-alpha", "remove",
            "-alpha", "off",
            "-fuzz", "3%",
            "-trim",
            "+repage",
            "-resize", `${Math.round(targetDim * 0.84)}x${Math.round(targetDim * 0.84)}`,
            "-gravity", "center",
            "-extent", `${targetDim}x${targetDim}`,
            "-quality", String(quality),
            tempJpgPath
          ], { timeout: 10000 });
          if (fs.existsSync(tempJpgPath) && fs.statSync(tempJpgPath).size > 0) {
            rendered = true;
          }
        } catch {}
      }

      // 3. Fallback: Embedded XMP <xmpGImg:image> JPEG / PNG in text
      if (!rendered) {
        try {
          const text = buffer.toString("binary");
          const tagIndex = text.indexOf(":image>");
          if (tagIndex !== -1) {
            const closeIndex = text.indexOf("</", tagIndex);
            if (closeIndex > tagIndex) {
              const b64Raw = text.substring(tagIndex + 7, closeIndex).replace(/[\r\n\s]+/g, "");
              if (b64Raw.length > 100) {
                const mime = b64Raw.startsWith("iVBORw0KGgo") ? "image/png" : "image/jpeg";
                return res.json({ preview: `data:${mime};base64,${b64Raw}` });
              }
            }
          }
          const jfifIdx = text.indexOf("/9j/");
          if (jfifIdx !== -1) {
            const endIdx = text.indexOf("<", jfifIdx);
            if (endIdx > jfifIdx) {
              const b64Raw = text.substring(jfifIdx, endIdx).replace(/[\r\n\s]+/g, "");
              if (b64Raw.length > 100) {
                return res.json({ preview: `data:image/jpeg;base64,${b64Raw}` });
              }
            }
          }
        } catch {}
      }

      // 4. Fallback: Embedded binary JFIF stream (FF D8 FF ... FF D9)
      if (!rendered) {
        try {
          for (let i = 0; i < buffer.length - 100; i++) {
            if (buffer[i] === 0xFF && buffer[i + 1] === 0xD8 && buffer[i + 2] === 0xFF) {
              let foundEnd = -1;
              const maxSearch = Math.min(buffer.length - 1, i + 3 * 1024 * 1024);
              for (let j = i + 200; j < maxSearch; j++) {
                if (buffer[j] === 0xFF && buffer[j + 1] === 0xD9) {
                  foundEnd = j + 2;
                  if (foundEnd - i >= 4096) break;
                }
              }
              if (foundEnd > i + 1024) {
                const jpegSlice = buffer.subarray(i, foundEnd);
                return res.json({ preview: `data:image/jpeg;base64,${jpegSlice.toString("base64")}` });
              }
            }
          }
        } catch {}
      }

      if (rendered && fs.existsSync(tempJpgPath)) {
        const jpgBuffer = await fs.promises.readFile(tempJpgPath);
        const dataUrl = `data:image/jpeg;base64,${jpgBuffer.toString("base64")}`;
        return res.json({ preview: dataUrl });
      } else {
        return res.status(422).json({ error: { message: "Could not render EPS preview" } });
      }
    } catch (err: any) {
      console.error("EPS Render Error:", err);
      return res.status(500).json({ error: { message: err.message || "Rendering failed" } });
    } finally {
      // Clean up temp files safely
      try {
        if (fs.existsSync(tempEpsPath)) await fs.promises.unlink(tempEpsPath);
      } catch {}
      try {
        if (fs.existsSync(tempTiffPath)) await fs.promises.unlink(tempTiffPath);
      } catch {}
      try {
        if (fs.existsSync(tempRawJpgPath)) await fs.promises.unlink(tempRawJpgPath);
      } catch {}
      try {
        if (fs.existsSync(tempJpgPath)) await fs.promises.unlink(tempJpgPath);
      } catch {}
      releaseEpsRenderSlot();
    }
  });

  // High-performance Video Keyframe rendering endpoint using FFmpeg
  app.post("/api/render-video-thumb", async (req, res) => {
    let buffer: Buffer | null = null;
    if (Buffer.isBuffer(req.body) && req.body.length > 0) {
      buffer = req.body;
    } else if (req.body && req.body.base64) {
      buffer = Buffer.from(req.body.base64, "base64");
    }

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ error: { message: "Missing video data" } });
    }

    const rawExt = (req.query.ext as string) || "mp4";
    const ext = rawExt.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || "mp4";
    const uniqueId = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const tempVideoPath = path.join(os.tmpdir(), `video_${uniqueId}.${ext}`);
    const tempJpgPath = path.join(os.tmpdir(), `frame_${uniqueId}.jpg`);

    try {
      await fs.promises.writeFile(tempVideoPath, buffer);

      let extracted = false;
      // Seek 1 second into video to capture meaningful subject content (avoid initial black frames)
      try {
        await execFileAsync("ffmpeg", [
          "-ss", "00:00:01",
          "-i", tempVideoPath,
          "-vf", "scale='min(640,iw)':-1",
          "-vframes", "1",
          "-an",
          "-sn",
          "-q:v", "3",
          "-y",
          tempJpgPath
        ], { timeout: 8000 });
        if (fs.existsSync(tempJpgPath) && fs.statSync(tempJpgPath).size > 0) {
          extracted = true;
        }
      } catch (ffErr) {}

      // Fallback: Seek from beginning if video is shorter than 1s
      if (!extracted) {
        try {
          await execFileAsync("ffmpeg", [
            "-i", tempVideoPath,
            "-vf", "scale='min(640,iw)':-1",
            "-vframes", "1",
            "-an",
            "-sn",
            "-q:v", "3",
            "-y",
            tempJpgPath
          ], { timeout: 8000 });
          if (fs.existsSync(tempJpgPath) && fs.statSync(tempJpgPath).size > 0) {
            extracted = true;
          }
        } catch (ffStartErr) {}
      }

      if (extracted) {
        const jpgBuffer = await fs.promises.readFile(tempJpgPath);
        const dataUrl = `data:image/jpeg;base64,${jpgBuffer.toString("base64")}`;
        return res.json({ preview: dataUrl });
      } else {
        return res.status(422).json({ error: { message: "Could not extract video keyframe" } });
      }
    } catch (err: any) {
      console.warn("Video thumbnail error:", err?.message || err);
      return res.status(500).json({ error: { message: err?.message || "Failed to render video keyframe" } });
    } finally {
      try { if (fs.existsSync(tempVideoPath)) await fs.promises.unlink(tempVideoPath); } catch {}
      try { if (fs.existsSync(tempJpgPath)) await fs.promises.unlink(tempJpgPath); } catch {}
    }
  });

  // Disk-backed Permanent Settings Persistence (never lost on browser reload or desktop restart)
  const USER_SETTINGS_FILE = path.join(process.cwd(), "user-settings.json");

  app.get("/api/user-settings", async (_req, res) => {
    try {
      if (fs.existsSync(USER_SETTINGS_FILE)) {
        const raw = await fs.promises.readFile(USER_SETTINGS_FILE, "utf-8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && ("settings" in parsed || "apiConfig" in parsed)) {
          return res.json({
            success: true,
            settings: parsed.settings || null,
            apiConfig: parsed.apiConfig || null,
            activeKey: parsed.activeKey || null
          });
        }
        return res.json({ success: true, settings: parsed });
      }
      return res.json({ success: true, settings: null });
    } catch (e: any) {
      return res.json({ success: false, error: e.message });
    }
  });

  app.post("/api/user-settings", async (req, res) => {
    try {
      const data = req.body;
      if (data && typeof data === 'object') {
        let existing: any = {};
        try {
          if (fs.existsSync(USER_SETTINGS_FILE)) {
            existing = JSON.parse(await fs.promises.readFile(USER_SETTINGS_FILE, "utf-8"));
          }
        } catch {}

        let toSave: any;
        if ("settings" in data || "apiConfig" in data) {
          toSave = {
            settings: data.settings || existing.settings || existing,
            apiConfig: data.apiConfig || existing.apiConfig || undefined,
            activeKey: data.activeKey || existing.activeKey || undefined
          };
        } else {
          toSave = {
            settings: data,
            apiConfig: existing.apiConfig || undefined,
            activeKey: existing.activeKey || undefined
          };
        }
        await fs.promises.writeFile(USER_SETTINGS_FILE, JSON.stringify(toSave, null, 2), "utf-8");
        return res.json({ success: true, message: "Settings saved to disk permanently" });
      }
      return res.status(400).json({ success: false, error: "Invalid settings payload" });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  // Shared Workspace Session Sync between AI Studio Preview iframe and New Tab (disk-persisted)
  const WORKSPACE_SESSION_FILE = path.join(process.cwd(), "workspace-session.json");
  let activeWorkspaceSession: {
    files: any[];
    folderName: string;
    mode: string;
    updatedAt: number;
  } = (() => {
    try {
      if (fs.existsSync(WORKSPACE_SESSION_FILE)) {
        const raw = fs.readFileSync(WORKSPACE_SESSION_FILE, "utf-8");
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.files)) {
          return parsed;
        }
      }
    } catch {}
    return {
      files: [],
      folderName: '',
      mode: 'all',
      updatedAt: 0
    };
  })();

  app.get("/api/workspace-session", (_req, res) => {
    return res.json({
      success: true,
      session: activeWorkspaceSession
    });
  });

  app.post("/api/workspace-session", (req, res) => {
    try {
      const { files, folderName, mode } = req.body || {};
      if (Array.isArray(files)) {
        activeWorkspaceSession = {
          files: files.map((f: any) => ({
            id: f.id,
            filename: f.filename,
            originalFilename: f.originalFilename || f.filename,
            initialDiskFilename: f.initialDiskFilename || f.originalFilename || f.filename,
            currentDiskFilename: f.currentDiskFilename || f.originalFilename || f.filename,
            title: f.title || '',
            description: f.description || '',
            keywords: f.keywords || '',
            category: f.category || '',
            rating: f.rating || 5,
            status: (f.status === 'generating' || f.status === 'retrying') ? 'pending' : (f.status || 'pending'),
            fileType: f.fileType || 'jpg',
            previewUrl: (typeof f.previewUrl === 'string' && f.previewUrl.startsWith('data:image/') && f.previewUrl.length < 150000) ? f.previewUrl : undefined
          })),
          folderName: typeof folderName === 'string' ? folderName : activeWorkspaceSession.folderName,
          mode: typeof mode === 'string' ? mode : activeWorkspaceSession.mode,
          updatedAt: Date.now()
        };
        fs.promises.writeFile(WORKSPACE_SESSION_FILE, JSON.stringify(activeWorkspaceSession), "utf-8").catch(() => {});
      }
      return res.json({ success: true });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  const ALLOWED_AI_PROXY_URLS = new Set<string>([
    "https://api.groq.com/openai/v1/chat/completions",
    "https://api.mistral.ai/v1/chat/completions",
    "https://api.z.ai/api/paas/v4/chat/completions",
    "https://api.z.ai/api/coding/paas/v4/chat/completions",
    "https://open.bigmodel.cn/api/paas/v4/chat/completions"
  ]);

  // Hardened API Proxy for Groq, Mistral, and Z.AI (strict allowlist prevents SSRF)
  app.post("/api/ai-proxy", async (req, res) => {
    const { url, apiKey, body } = req.body || {};

    if (
      typeof url !== "string" ||
      typeof apiKey !== "string" ||
      !apiKey.trim() ||
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return res.status(400).json({ error: { message: "Missing or invalid proxy parameters" } });
    }

    const normalizedUrl = url.trim();
    if (!ALLOWED_AI_PROXY_URLS.has(normalizedUrl)) {
      return res.status(400).json({ error: { message: "Target AI provider endpoint is not allowed" } });
    }

    const cleanKey = apiKey.trim().replace(/^["']|["']$/g, "");
    if (cleanKey.length < 8 || /[\r\n]/.test(cleanKey)) {
      return res.status(400).json({ error: { message: "Invalid API key format" } });
    }

    const executeUpstream = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 35000);
      try {
        const response = await fetch(normalizedUrl, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Authorization": `Bearer ${cleanKey}`,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
          },
          body: JSON.stringify(body)
        });
        const rawText = await response.text();
        let data: any = null;
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { error: { message: rawText.slice(0, 300) || `Upstream error (${response.status})` } };
        }
        return { status: response.status, ok: response.ok, data, retryAfter: response.headers.get("retry-after") };
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      let result: { status: number; ok: boolean; data: any; retryAfter: string | null } | null = null;
      let lastErr: any = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await executeUpstream();
          if (result.ok || ![502, 503, 504].includes(result.status)) {
            break;
          }
          if (attempt === 0) {
            await new Promise(r => setTimeout(r, 1200));
          }
        } catch (err: any) {
          lastErr = err;
          if (attempt === 0) {
            await new Promise(r => setTimeout(r, 1200));
          }
        }
      }

      if (!result) {
        throw lastErr || new Error("Upstream AI request failed");
      }

      if (result.retryAfter) {
        res.setHeader("Retry-After", result.retryAfter);
      }
      if (!result.ok) {
        return res.status(result.status).json(result.data);
      }
      return res.json(result.data);
    } catch (error: any) {
      const isTimeout = error?.name === "AbortError";
      console.error("AI Proxy Error:", isTimeout ? "Upstream request timed out" : (error?.message || "Unknown error"));
      return res.status(isTimeout ? 504 : 502).json({
        error: { message: isTimeout ? "AI provider request timed out" : (error?.message || "Transient upstream network error") }
      });
    }
  });

// Model and key cooloff trackers for 429 (Quota Exceeded), 503 (High Demand), or invalid keys
const modelCooloffUntil = new Map<string, number>();
const invalidKeyCooloffUntil = new Map<string, number>();
let lastWorkingGeminiKey = '';

function normalizeGeminiModelName(rawModel?: string): string {
  const m = String(rawModel || '').trim().toLowerCase();
  if (m === 'gemini-2.5-flash-lite' || m === 'gemini-3.5-flash') {
    return 'gemini-2.5-flash-lite';
  }
  if (m === 'gemini-3-flash-preview' || m === 'gemini-3-flash') {
    return 'gemini-3-flash-preview';
  }
  if (m === 'gemini-3.1-flash-lite-preview' || m === 'gemini-3.1-flash-lite') {
    return 'gemini-3.1-flash-lite-preview';
  }
  // Map all other aliases to verified fast gemini-2.5-flash
  return 'gemini-2.5-flash';
}

function getAvailableGeminiModels(preferredModel?: string, activeKey?: string): string[] {
  // Verified ultra-fast production models (~0.8s - 2.0s response time) with independent quota buckets
  const allowed = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview"
  ];
  const normalizedPreferred = normalizeGeminiModelName(preferredModel);
  const candidates = [
    normalizedPreferred,
    ...allowed.filter(m => m !== normalizedPreferred)
  ];
  const now = Date.now();
  const keyTag = activeKey ? activeKey.slice(-6) : 'global';
  const available = candidates.filter(m => {
    const perKeyUntil = modelCooloffUntil.get(`${keyTag}:${m}`) || 0;
    const globalUntil = modelCooloffUntil.get(m) || 0;
    return perKeyUntil <= now && globalUntil <= now;
  });
  return available.length > 0 ? available : candidates;
}

function enforceStockTitleWordLimits(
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

function generateUniqueStockDescription(
  cleanName: string,
  words: string[],
  context: {
    filename?: string;
    isVector?: boolean;
    isVideo?: boolean;
    category?: string;
    keywords?: string;
    minWords?: number;
    maxWords?: number;
  } = {}
): string {
  const minWords = context.minWords || 20;
  const maxWords = context.maxWords || 45;
  const isVector = context.isVector || false;
  const isVideo = context.isVideo || false;
  const filename = context.filename || cleanName || 'stock_asset';

  // Compute deterministic hash from filename to vary composition, angle, and syntax across images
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

  // Dynamic sentence openers and perspective variations
  const openings = [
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
    : openings[(seed >>> 0) % openings.length];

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

function generateSmartFallbackMetadata(
  filename: string, 
  minTitleWords: number = 7, 
  maxTitleWords: number = 15,
  minDescriptionWords: number = 25,
  maxDescriptionWords: number = 45,
  maxKeywords: number = 50
) {
  const rawBase = (filename || 'stock_asset').replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim();
  let cleanName = rawBase
    .replace(/\(\d+\)/g, '')
    .replace(/Commercial Stock Asset/gi, '')
    .replace(/Commercial Stock Photogr/gi, '')
    .replace(/Stock Photo/gi, '')
    .replace(/Concept/gi, '')
    .trim();

  if (!cleanName || cleanName.length < 2) {
    cleanName = rawBase ? `Asset ${rawBase}` : 'Stock Asset';
  }

  const words = cleanName.split(/\s+/).filter(Boolean);
  const capitalized = words
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');

  const ext = (filename || '').split('.').pop()?.toLowerCase() || '';
  const isVector = ['eps', 'ai', 'svg'].includes(ext);
  const isVideo = ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext);

  let baseTitle = capitalized;
  if (isVector) {
    baseTitle = `${capitalized} Vector Illustration Design`;
  } else if (isVideo) {
    baseTitle = `Cinematic 4K Stock Video Footage of ${capitalized}`;
  } else {
    baseTitle = `${capitalized} Composition`;
  }

  let title = enforceStockTitleWordLimits(baseTitle, minTitleWords, maxTitleWords, { filename, isVector, isVideo });

  const uniqueKwSet = new Set<string>();
  
  // Extract core keywords and phrases directly from the actual filename
  words.forEach(w => {
    const lw = w.toLowerCase();
    if (lw.length > 2 && !['and', 'the', 'for', 'with', 'from', 'this', 'that', 'jpg', 'jpeg', 'png', 'eps', 'svg'].includes(lw)) {
      uniqueKwSet.add(lw);
    }
  });

  for (let i = 0; i < words.length - 1; i++) {
    const pair = `${words[i].toLowerCase()} ${words[i+1].toLowerCase()}`;
    if (pair.length > 5) uniqueKwSet.add(pair);
  }

  // Safe visual and composition descriptors directly relevant to stock visuals
  const safeStockTags = isVector ? [
    'vector', 'illustration', 'graphic', 'design', 'template', 'artwork', 'icon', 'symbol', 
    'element', 'scalable', 'background', 'editable', 'creative', 'modern', 'decorative', 
    'drawing', 'art', 'banner', 'sign', 'concept', 'eps', 'layout', 'clipart', 'isolated', 
    'style', 'visual', 'set', 'collection', 'flat', 'shape', 'contemporary', 'pattern'
  ] : isVideo ? [
    'footage', 'video', 'motion', 'cinematic', '4k', 'b-roll', 'clip', 'movement', 
    'scene', 'real-time', 'dynamic', 'capture', 'slow motion', 'high definition', 'atmosphere', 
    'visual', 'background', 'film', 'shot', 'camera', 'live action', 'recording', 'panning'
  ] : [
    'photography', 'composition', 'texture', 'detail', 'color', 'lighting', 'horizontal', 
    'perspective', 'element', 'surface', 'pattern', 'still life', 'angle', 'visual', 
    'clarity', 'focus', 'presentation', 'palette', 'tone', 'scene', 'modern', 'creative'
  ];

  safeStockTags.forEach(kw => {
    if (uniqueKwSet.size < maxKeywords) uniqueKwSet.add(kw);
  });

  const keywordsString = Array.from(uniqueKwSet).slice(0, maxKeywords).join(', ');

  const description = generateUniqueStockDescription(
    cleanName,
    words,
    {
      filename,
      isVector,
      isVideo,
      keywords: keywordsString,
      minWords: minDescriptionWords,
      maxWords: maxDescriptionWords
    }
  );

  return {
    title,
    description,
    keywords: keywordsString,
    category: isVector ? 'Graphics' : isVideo ? 'Movement' : 'Objects',
    rating: 5
  };
}

  // Native Server-Side API Key Validator (Eliminates CORS, WAF 403, and browser key failures)
  app.post("/api/test-key", async (req, res) => {
    const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    const safeFetchJson = async (url: string, init: RequestInit, timeoutMs = 8000) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const fetchRes = await fetch(url, { ...init, signal: controller.signal });
        const rawText = await fetchRes.text().catch(() => "");
        let parsed: any = {};
        try {
          parsed = rawText ? JSON.parse(rawText) : {};
        } catch {
          parsed = { rawText: rawText.slice(0, 200) };
        }
        return { ok: fetchRes.ok, status: fetchRes.status, data: parsed, rawText };
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      const { provider, apiKey } = req.body || {};
      const normalizedProvider = String(provider || "").toLowerCase();
      let cleanKey = String(apiKey || "").trim().replace(/^["']|["']$/g, "");
      if (cleanKey.toLowerCase().startsWith("bearer ")) {
        cleanKey = cleanKey.slice(7).trim();
      }

      if (!cleanKey && (normalizedProvider === "gemini" || !normalizedProvider) && process.env.GEMINI_API_KEY) {
        cleanKey = process.env.GEMINI_API_KEY.trim();
      }

      if (!cleanKey) {
        return res.json({
          success: false,
          status: 400,
          message: `Please enter a valid ${(normalizedProvider || "AI").toUpperCase()} API key first.`
        });
      }

      if (normalizedProvider === "gemini") {
        // Step 1: Fast zero-token models list check (avoids model-permission 403/404 issues)
        let sawForbidden = false;
        let lastErrMsg = "Unable to verify Google Gemini key.";
        try {
          const modelsCheck = await safeFetchJson(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`,
            {
              method: "GET",
              headers: {
                "Accept": "application/json",
                "User-Agent": BROWSER_UA
              }
            }
          );
          if (modelsCheck.ok || modelsCheck.status === 429) {
            return res.json({
              success: true,
              message: "✓ Connected to Google Gemini successfully! Key is active and authorized."
            });
          }
          const msg = String(modelsCheck.data?.error?.message || `HTTP ${modelsCheck.status}`);
          lastErrMsg = msg;
          if (
            modelsCheck.status === 400 ||
            modelsCheck.status === 401 ||
            msg.includes("API_KEY_INVALID") ||
            msg.toLowerCase().includes("api key not valid")
          ) {
            return res.json({
              success: false,
              status: modelsCheck.status,
              message: `Google Gemini rejected this API key: ${msg}`
            });
          }
          if (modelsCheck.status === 403) {
            sawForbidden = true;
          }
        } catch (e: any) {
          lastErrMsg = e?.message || lastErrMsg;
        }

        // Step 2: Lightweight generateContent fallback across active Gemini Flash models
        const testModels = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
        for (const model of testModels) {
          try {
            const genCheck = await safeFetchJson(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Accept": "application/json",
                  "User-Agent": BROWSER_UA
                },
                body: JSON.stringify({
                  contents: [{ parts: [{ text: "ok" }] }],
                  generationConfig: { maxOutputTokens: 4 }
                })
              }
            );
            if (genCheck.ok || genCheck.status === 429) {
              return res.json({
                success: true,
                message: `✓ Connected to Google Gemini (${model}) successfully! Key is active and authorized.`
              });
            }
            const msg = String(genCheck.data?.error?.message || `HTTP ${genCheck.status}`);
            lastErrMsg = msg;
            if (
              genCheck.status === 400 ||
              genCheck.status === 401 ||
              msg.includes("API_KEY_INVALID") ||
              msg.toLowerCase().includes("api key not valid")
            ) {
              return res.json({
                success: false,
                status: genCheck.status,
                message: `Google Gemini rejected this API key: ${msg}`
              });
            }
            if (genCheck.status === 403) {
              sawForbidden = true;
            }
          } catch (e: any) {
            lastErrMsg = e?.message || lastErrMsg;
          }
        }

        return res.json({
          success: false,
          status: sawForbidden ? 403 : 502,
          tryDirect: sawForbidden,
          message: `Google Gemini test failed: ${String(lastErrMsg).slice(0, 160)}`
        });

      } else if (normalizedProvider === "zai") {
        if (!cleanKey.includes(".") || cleanKey.length < 20) {
          return res.json({
            success: false,
            status: 400,
            message: "Invalid Z.AI key format. Copy the full {API Key ID}.{secret} key from z.ai."
          });
        }

        // Step 1: Lightweight models check on Z.AI
        let sawForbidden = false;
        const zaiModelChecks = [
          { modelsUrl: "https://api.z.ai/api/paas/v4/models", chatUrl: "https://api.z.ai/api/paas/v4/chat/completions", label: "Z.AI (Free GLM)" },
          { modelsUrl: "https://open.bigmodel.cn/api/paas/v4/models", chatUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions", label: "BigModel (GLM)" }
        ];
        for (const mc of zaiModelChecks) {
          try {
            const mRes = await safeFetchJson(mc.modelsUrl, {
              method: "GET",
              headers: {
                "Authorization": `Bearer ${cleanKey}`,
                "Accept": "application/json",
                "User-Agent": BROWSER_UA
              }
            });
            if (mRes.ok || mRes.status === 429) {
              return res.json({
                success: true,
                endpoint: mc.chatUrl,
                model: "glm-4.6v-flash",
                message: `✓ Connected to ${mc.label}! Key verified and active.`
              });
            }
            if (mRes.status === 403) sawForbidden = true;
          } catch {}
        }

        // Step 2: Chat completions verification across Z.AI endpoints
        const zaiCandidates: Array<{ url: string; model: string; label: string }> = [
          { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.5-flash", label: "Z.AI General (glm-4.5-flash)" },
          { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.6v-flash", label: "Z.AI Vision (glm-4.6v-flash)" },
          { url: "https://api.z.ai/api/paas/v4/chat/completions", model: "glm-4.7-flash", label: "Z.AI General (glm-4.7-flash)" },
          { url: "https://api.z.ai/api/coding/paas/v4/chat/completions", model: "glm-4.5-flash", label: "Z.AI Coding Plan (glm-4.5-flash)" },
          { url: "https://open.bigmodel.cn/api/paas/v4/chat/completions", model: "glm-4.5-flash", label: "BigModel (glm-4.5-flash)" }
        ];
        let lastErrMsg = "Z.AI rejected this API key. Check your key or balance on z.ai.";
        let lastStatus = 401;
        for (const cand of zaiCandidates) {
          try {
            const fetchRes = await safeFetchJson(cand.url, {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${cleanKey}`,
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": BROWSER_UA
              },
              body: JSON.stringify({
                model: cand.model,
                messages: [{ role: "user", content: "ok" }],
                max_tokens: 4
              })
            });

            if (fetchRes.ok) {
              return res.json({
                success: true,
                endpoint: cand.url,
                model: cand.model,
                message: `✓ Connected to ${cand.label}! Key verified and active.`
              });
            }
            lastStatus = fetchRes.status;
            if (fetchRes.status === 403) sawForbidden = true;
            const code = String(fetchRes.data?.error?.code || "");
            const msg = String(fetchRes.data?.error?.message || fetchRes.data?.message || `HTTP ${fetchRes.status}`);
            if (fetchRes.status === 429 && code !== "1113") {
              return res.json({
                success: true,
                endpoint: cand.url,
                model: cand.model,
                message: `✓ Connected to ${cand.label}! Key verified (currently busy rate-limit).`
              });
            }
            if (code === "1113" || msg.toLowerCase().includes("balance") || msg.toLowerCase().includes("resource package")) {
              lastErrMsg = `Z.AI account needs free/active resource package or balance (code ${code || fetchRes.status}): ${msg}`;
            } else {
              lastErrMsg = `Z.AI (${fetchRes.status}): ${msg}`;
            }
          } catch (e: any) {
            lastErrMsg = `Network error connecting to Z.AI: ${e?.message || "timeout"}`;
          }
        }
        return res.json({
          success: false,
          status: lastStatus,
          tryDirect: sawForbidden || lastStatus === 403,
          message: lastErrMsg
        });

      } else if (normalizedProvider === "groq" || normalizedProvider === "mistral") {
        const isGroq = normalizedProvider === "groq";
        const modelsUrl = isGroq
          ? "https://api.groq.com/openai/v1/models"
          : "https://api.mistral.ai/v1/models";
        const chatUrl = isGroq
          ? "https://api.groq.com/openai/v1/chat/completions"
          : "https://api.mistral.ai/v1/chat/completions";
        const fallbackModels = isGroq
          ? ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]
          : ["mistral-small-latest", "pixtral-12b-2409"];

        let sawForbidden = false;
        let lastErrMsg = `Network error testing ${normalizedProvider.toUpperCase()} key.`;
        let lastStatus = 502;

        // Step 1: Fast zero-token GET /models verification (never fails on model-permission 403!)
        try {
          const modelsRes = await safeFetchJson(modelsUrl, {
            method: "GET",
            headers: {
              "Authorization": `Bearer ${cleanKey}`,
              "Accept": "application/json",
              "User-Agent": BROWSER_UA
            }
          });
          if (modelsRes.ok || modelsRes.status === 429) {
            return res.json({
              success: true,
              message: `✓ Connected to ${normalizedProvider.toUpperCase()} successfully!`
            });
          }
          lastStatus = modelsRes.status;
          const msg = String(modelsRes.data?.error?.message || modelsRes.data?.message || `HTTP ${modelsRes.status}`);
          lastErrMsg = `${normalizedProvider.toUpperCase()} rejected this key (${modelsRes.status}): ${msg}`;
          if (modelsRes.status === 401) {
            return res.json({ success: false, status: 401, message: lastErrMsg });
          }
          if (modelsRes.status === 403) sawForbidden = true;
        } catch (e: any) {
          lastErrMsg = `Network error testing ${normalizedProvider.toUpperCase()} key: ${e?.message || "timeout"}`;
        }

        // Step 2: Chat completions fallback
        for (const testModel of fallbackModels) {
          try {
            const chatRes = await safeFetchJson(chatUrl, {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${cleanKey}`,
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": BROWSER_UA
              },
              body: JSON.stringify({
                model: testModel,
                messages: [{ role: "user", content: "ok" }],
                max_tokens: 4
              })
            });
            if (chatRes.ok || chatRes.status === 429) {
              return res.json({
                success: true,
                message: `✓ Connected to ${normalizedProvider.toUpperCase()} successfully!`
              });
            }
            lastStatus = chatRes.status;
            const msg = String(chatRes.data?.error?.message || chatRes.data?.message || `HTTP ${chatRes.status}`);
            lastErrMsg = `${normalizedProvider.toUpperCase()} rejected this key (${chatRes.status}): ${msg}`;
            if (chatRes.status === 401) {
              return res.json({ success: false, status: 401, message: lastErrMsg });
            }
            if (chatRes.status === 403) sawForbidden = true;
          } catch (e: any) {
            lastErrMsg = `Network error testing ${normalizedProvider.toUpperCase()} key.`;
          }
        }

        return res.json({
          success: false,
          status: lastStatus,
          tryDirect: sawForbidden || lastStatus === 403,
          message: lastErrMsg
        });
      }
      return res.json({ success: false, status: 400, message: "Unsupported AI provider." });
    } catch (e: any) {
      return res.json({ success: false, status: 500, tryDirect: true, message: e.message || "Network error testing API key" });
    }
  });

  // Native Server-Side Gemini Stock Metadata SEO Generation
  app.post("/api/generate-metadata", async (req, res) => {
    try {
      const { 
        fileBase64, 
        previewUrl, 
        mimeType, 
        filename, 
        prompt, 
        apiKey, 
        model: requestedModel,
        minTitleWords = 7,
        maxTitleWords = 15,
        minDescriptionWords = 20,
        maxDescriptionWords = 45,
        maxKeywords = 50
      } = req.body;
      const rawEnvKey = (
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY ||
        process.env.API_KEY ||
        ''
      ).trim().replace(/^["']|["']$/g, '');
      const isPlaceholderKey = !rawEnvKey || rawEnvKey.length < 20 || /^(my_gemini_api_key|your_api_key|placeholder|replace_me)/i.test(rawEnvKey);
      const serverEnvKey = isPlaceholderKey ? '' : rawEnvKey;
      
      // Multi-key failover pool: Prioritize active server env key first, then all configured user keys + disk-saved keys
      const rawCandidateKeys: string[] = [];
      if (serverEnvKey) {
        rawCandidateKeys.push(serverEnvKey);
      }

      const inputKeys: any[] = [];
      if (Array.isArray(req.body.apiKeys)) {
        inputKeys.push(...req.body.apiKeys);
      }
      if (req.body.apiKey) {
        inputKeys.push(req.body.apiKey);
      }

      // Also include any Gemini keys persisted in user-settings.json on disk
      try {
        if (fs.existsSync(USER_SETTINGS_FILE)) {
          const savedDisk = JSON.parse(await fs.promises.readFile(USER_SETTINGS_FILE, "utf-8"));
          if (Array.isArray(savedDisk?.apiConfig?.gemini)) {
            inputKeys.push(...savedDisk.apiConfig.gemini);
          }
        }
      } catch {}

      for (const k of inputKeys) {
        if (!k || typeof k !== 'string') continue;
        let c = k.trim().replace(/^["']|["']$/g, '');
        if (c.toLowerCase().startsWith('bearer ')) c = c.slice(7).trim();
        if (c && c.length >= 20 && !rawCandidateKeys.includes(c)) {
          rawCandidateKeys.push(c);
        }
      }

      const nowTs = Date.now();
      const nonInvalidKeys = rawCandidateKeys.filter(k => (invalidKeyCooloffUntil.get(k) || 0) <= nowTs);
      const baseKeysToTry = nonInvalidKeys.length > 0 ? nonInvalidKeys : rawCandidateKeys;
      const keysToTry = lastWorkingGeminiKey && baseKeysToTry.includes(lastWorkingGeminiKey)
        ? [lastWorkingGeminiKey, ...baseKeysToTry.filter(k => k !== lastWorkingGeminiKey)]
        : baseKeysToTry;

      if (keysToTry.length === 0) {
        return res.status(400).json({ error: { message: "No Gemini API key available" } });
      }

      const parts: any[] = [];
      let cleanB64 = '';
      let detectedMime = mimeType || 'image/jpeg';

      if (fileBase64 && typeof fileBase64 === 'string') {
        const match = fileBase64.match(/^data:([^;]+);base64,/);
        if (match && match[1]) {
          detectedMime = match[1];
        }
        const c = fileBase64.replace(/^data:[^;]+;base64,/, '').trim();
        if (c.length > 50) cleanB64 = c;
      }

      // If no local base64 but previewUrl is provided, download directly on server (no CORS issues!)
      if (!cleanB64 && previewUrl && typeof previewUrl === 'string' && previewUrl.startsWith('http')) {
        try {
          const imgRes = await fetch(previewUrl);
          if (imgRes.ok) {
            const arrBuf = await imgRes.arrayBuffer();
            cleanB64 = Buffer.from(arrBuf).toString('base64');
          }
        } catch (fetchErr) {
          console.warn("[API] Could not fetch previewUrl on server:", fetchErr);
        }
      }

      // Strictly ensure cleanB64 is raw base64 raster image data (never SVG, URL, blob URI, or corrupt bytes)
      if (
        detectedMime.toLowerCase().includes('svg') ||
        cleanB64.startsWith('blob:') ||
        cleanB64.startsWith('http:') ||
        cleanB64.includes('://')
      ) {
        cleanB64 = '';
      } else {
        cleanB64 = cleanB64.replace(/[\r\n\t\s]+/g, '');
        if (!/^[A-Za-z0-9+/=]+$/.test(cleanB64.slice(0, 100))) {
          cleanB64 = '';
        }
      }

      const allowedVisionMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']);
      if (!allowedVisionMimes.has(detectedMime.toLowerCase())) {
        detectedMime = 'image/jpeg';
      }

      const hasVisualData = Boolean(cleanB64 && cleanB64.length > 50);
      if (hasVisualData) {
        parts.push({
          inlineData: {
            data: cleanB64,
            mimeType: detectedMime
          }
        });
      }

      const ext = ((filename || '').split('.').pop() || '').toLowerCase();
      const isVideoAsset = Boolean(req.body.isVideo) || ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext);
      const isVectorAsset = Boolean(req.body.isVector) || ['eps', 'ai', 'svg'].includes(ext);
      const keywordStyle: 'mixed' | 'single' | 'double' = req.body.keywordStyle || (req.body.singleWordKeywords ? 'single' : 'mixed');

      const customUserPrompt = req.body.prompt ? String(req.body.prompt).trim() : '';

      const promptText = `${customUserPrompt ? `${customUserPrompt}\n\n=== CORE STOCK METADATA DIRECTIVES ===\n` : ''}You are an elite Stock Photography, Footage & Vector Metadata SEO Specialist.
${isVideoAsset ? `CRITICAL VIDEO FOOTAGE DIRECTIVES:
- This visual frame is a keyframe extracted from high-quality commercial stock video footage (filename: "${filename || 'stock_video'}").
- Examine the visual scene, subject, movement, atmosphere, camera perspective, lighting, and action shown in this frame.
- Title: Formulate an engaging, commercial stock footage title (strictly ${minTitleWords}-${maxTitleWords} words) describing the scene, motion, and visual subjects.
- Keywords: Must include high-demand stock footage keywords (footage, video, motion, 4k, clip, cinematic, b-roll, camera movement, scene, real-time, plus all visible objects, people, colors, and setting). NEVER include vector, illustration, or static photo words!
- Category: Choose from Footage, Nature, Business, Technology, People, Architecture, Travel, Lifestyle.` : isVectorAsset ? `CRITICAL VECTOR ILLUSTRATION DIRECTIVES:
- This asset is a vector illustration/design (filename: "${filename || 'stock_vector'}").
- Keywords MUST include high-demand vector tags (vector, illustration, graphic, design, template, artwork, icon, symbol, editable). Never include camera or photography terms!` : `Carefully examine the VISUAL CONTENT of this asset.
Identify what is actually depicted visually (e.g. character, stickman, cartoon, action, objects, colors, background, setting, emotions, concept).`}
CRITICAL DIRECTIVES:
${hasVisualData ? '- Base your metadata 100% on what is VISUALLY SHOWN in the asset!' : `- Visual frame was not embedded. Analyze filename ("${filename || 'stock_asset'}") and vector/footage context to produce 100% realistic, specific commercial metadata.`}
- Do NOT base metadata on random numbers, dates, or timestamps from the filename!
- Never invent typography, dates, or timestamps unless written text is clearly visible in the image itself.
- HARD DIRECTIVE ON KEYWORDS (STRICT MANDATE & ZERO SENTENCES):
  * EVERY SINGLE KEYWORD MUST BE SEPARATED BY A COMMA AND SPACE: e.g. "tag1, tag2, tag3, tag4"!
  * NEVER write a sentence, paragraph, verb, or description in keywords!
  * MAXIMUM 1 TO 2 WORDS PER KEYWORD TAG. NEVER write 3 or more words together without commas!
${keywordStyle === 'double' ? `  * MANDATORY DOUBLE KEYWORDS (2-WORD PHRASES):
    - Every tag MUST be a 2-word phrase (e.g. "happy birthday", "birthday party", "celebration event", "party cake", "smiling friends")!
    - DO NOT split "happy birthday" into "happy" and "birthday"! It MUST be kept as a 2-word compound phrase!` : keywordStyle === 'single' ? `  * MANDATORY SINGLE KEYWORDS ONLY:
    - Every tag MUST be exactly ONE word only (e.g. "happy, birthday, celebration, party, cake, gifts, balloons")!
    - Never combine words into phrases!` : `  * MANDATORY MIXED KEYWORDS:
    - Include both high-ranking 2-word phrases (e.g. "happy birthday", "birthday party", "festive background") and single keywords (e.g. "celebration", "cake", "balloons")!`}
  * Writing space-separated words without commas is STRICTLY PROHIBITED!
Return ONLY valid JSON with keys:
- title: Commercial stock title (strictly ${minTitleWords}-${maxTitleWords} words) describing what is visually shown. Never use canned boilerplate!
- description: Natural commercial description (${minDescriptionWords}-${maxDescriptionWords} words) describing the visual scene, subject, elements, and commercial utility.
- keywords: (EXACTLY ${maxKeywords || 50} strictly comma-separated individual keywords, each separated by ", ") covering subject, objects, actions, setting, colors, concept, and commercial queries.
- category: A relevant stock category (e.g. ${isVideoAsset ? 'Footage, ' : ''}Illustrations, Cartoons, Business, Concepts, Technology, Nature, People).
- rating: 5.`;
      parts.push({ text: promptText });

      let response: any = null;
      let lastErr: any = null;
      let dropImageForRetry = false;

      const tryGenerateAcrossPool = async (ignoreCooloff: boolean = false) => {
        for (const activeKey of keysToTry) {
          const ai = new GoogleGenAI({ 
            apiKey: activeKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
          });

          const modelsToTry = ignoreCooloff
            ? ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3-flash-preview", "gemini-3.1-flash-lite-preview"]
            : getAvailableGeminiModels(requestedModel, activeKey);

          for (const model of modelsToTry) {
            const callConfig: any = {
              responseMimeType: "application/json",
              systemInstruction: `You are an elite Stock Photography, Footage & Vector Metadata SEO Specialist. You MUST analyze THIS SPECIFIC ASSET. Every asset must produce its own unique title, keywords, category, and its own unique description (${minDescriptionWords}-${maxDescriptionWords} words) based specifically on its subject, distinct objects, specific action, composition, colors, environment, and visible details. Return ONLY valid JSON with keys: title (strictly ${minTitleWords}-${maxTitleWords} commercial words), description (${minDescriptionWords}-${maxDescriptionWords} words), keywords (EXACTLY ${maxKeywords || 50} strictly comma-separated individual keywords), category, rating (5).`
            };
            if (model.startsWith("gemini-2.5-")) {
              callConfig.thinkingConfig = { thinkingBudget: 0 };
            }
            const activeParts = dropImageForRetry ? parts.filter(p => !p.inlineData) : parts;
            try {
              response = await Promise.race([
                ai.models.generateContent({
                  model,
                  contents: activeParts,
                  config: callConfig
                }),
                new Promise((_, reject) =>
                  setTimeout(() => reject(new Error(`Model ${model} timed out after 15s`)), 15000)
                )
              ]);
              if (response?.text) {
                lastWorkingGeminiKey = activeKey;
                return;
              }
            } catch (err: any) {
              lastErr = err;
              const errMsg = String(err?.message || err || '');
              const isQuotaError = err?.status === 429 || errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('resource_exhausted') || errMsg.includes('quota') || errMsg.includes('exceeded your current quota');
              const isAuthError = (err?.status === 400 && errMsg.includes('API_KEY_INVALID')) || err?.status === 401 || err?.status === 403 || errMsg.includes('API_KEY_INVALID') || errMsg.includes('API key not valid') || errMsg.includes('UNAUTHENTICATED') || errMsg.includes('PERMISSION_DENIED');
              const isBadImageError = !isAuthError && (
                err?.status === 400 ||
                errMsg.includes('INVALID_ARGUMENT') ||
                errMsg.includes('Unable to process input image') ||
                errMsg.includes('Unsupported MIME') ||
                errMsg.includes('Request payload size')
              );

              // If Gemini rejected the embedded image bytes (common with Illustrator CMYK/XMP EPS previews),
              // immediately retry the SAME model & key using the rich filename + EPS metadata text prompt!
              if (isBadImageError && !dropImageForRetry && parts.some(p => p.inlineData)) {
                console.warn(`[API] Model ${model} rejected inlineData image (${errMsg.slice(0, 120)}), retrying with text/EPS context immediately.`);
                dropImageForRetry = true;
                try {
                  const textOnlyParts = parts.filter(p => !p.inlineData);
                  response = await Promise.race([
                    ai.models.generateContent({
                      model,
                      contents: textOnlyParts,
                      config: callConfig
                    }),
                    new Promise((_, reject) =>
                      setTimeout(() => reject(new Error(`Model ${model} text-fallback timed out after 20s`)), 20000)
                    )
                  ]);
                  if (response?.text) {
                    lastWorkingGeminiKey = activeKey;
                    return;
                  }
                } catch (fallbackErr: any) {
                  lastErr = fallbackErr;
                }
                continue;
              }
              
              if (isAuthError) {
                console.warn(`[API] Gemini key auth error, cooling off key and rotating to next key in pool:`, errMsg.slice(0, 120));
                invalidKeyCooloffUntil.set(activeKey, Date.now() + 10 * 60 * 1000);
                if (lastWorkingGeminiKey === activeKey) lastWorkingGeminiKey = '';
                break; // Rotate to next API key in pool
              }

              if (isQuotaError) {
                const keyTag = activeKey.slice(-6);
                console.warn(`[API] Quota 429 on model ${model} (key ...${keyTag}), failing over to next model/key:`, errMsg.slice(0, 100));
                modelCooloffUntil.set(`${keyTag}:${model}`, Date.now() + 30000);
                continue; // Try next model (e.g. gemini-2.5-flash-lite / gemini-3.1-flash-lite) on this key, then next key!
              }

              const is503OrTimeout = err?.status === 503 || errMsg.includes('503') || errMsg.includes('UNAVAILABLE') || errMsg.includes('timed out');
              const is404 = err?.status === 404 || errMsg.includes('404') || errMsg.includes('no longer');

              if (is404 || is503OrTimeout) {
                modelCooloffUntil.set(model, Date.now() + 25000);
                continue;
              }
            }
          }
          if (response?.text) return;
          // All models on this key failed (e.g. daily quota exhausted on this key) -> cool off key for 90s if other keys exist
          if (keysToTry.length > 1) {
            invalidKeyCooloffUntil.set(activeKey, Date.now() + 90 * 1000);
            if (lastWorkingGeminiKey === activeKey) lastWorkingGeminiKey = '';
          }
        }
      };

      await tryGenerateAcrossPool(false);

      // If all models/keys experienced a brief 429 burst, pause 1.8s and run one recovery pass
      if (!response?.text) {
        await new Promise(r => setTimeout(r, 1800));
        await tryGenerateAcrossPool(true);
      }

      let parsed: any = null;

      if (response?.text) {
        try {
          const raw = response.text.replace(/```json/gi, '').replace(/```/g, '').trim();
          const tmp = JSON.parse(raw);
          parsed = Array.isArray(tmp) ? tmp[0] : tmp;
        } catch (jsonErr) {
          const match = response.text.match(/\{[\s\S]*\}/);
          if (match) {
            try {
              parsed = JSON.parse(match[0]);
            } catch {}
          }
        }
        if (!parsed && response.text) {
          try {
            const text = response.text;
            const titleMatch = text.match(/"title"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/i);
            const descMatch = text.match(/"description"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/i);
            const kwMatch = text.match(/"keywords"\s*:\s*(?:\[([\s\S]*?)\]|"([^"\\]*(?:\\.[^"\\]*)*)")/i);
            const catMatch = text.match(/"category"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/i);
            if (titleMatch && titleMatch[1]) {
              parsed = {
                title: titleMatch[1].replace(/\\"/g, '"'),
                description: descMatch ? descMatch[1].replace(/\\"/g, '"') : '',
                keywords: kwMatch ? (kwMatch[1] || kwMatch[2] || '').replace(/\\"/g, '"') : '',
                category: catMatch ? catMatch[1].replace(/\\"/g, '"') : 'Objects',
                rating: 5
              };
            }
          } catch {}
        }
      }

      if (parsed) {
        if (parsed.keywords) {
          const rawKwStr = Array.isArray(parsed.keywords)
            ? parsed.keywords.map((k: any) => String(k).trim()).join(', ')
            : String(parsed.keywords);

          // Split by commas, newlines, semicolons, tabs, bullets
          const rawChunks = rawKwStr.split(/[,;\n\r|•\t]+/).map((s: string) => s.trim()).filter(Boolean);
          const cleanTags: string[] = [];
          const seenTags = new Set<string>();

          for (const chunk of rawChunks) {
            const words = chunk
              .replace(/[/\\#@$%*~^{}[\]()<>"'`;!?_.]/g, ' ')
              .split(/\s+/)
              .map((w: string) => w.trim().toLowerCase())
              .filter((w: string) => w.length >= 2 && !['a', 'an', 'the', 'is', 'are', 'was', 'were', 'with', 'in', 'on', 'at', 'by', 'of', 'and'].includes(w));

            let tokens: string[] = [];
            if (keywordStyle === 'single') {
              tokens = words;
            } else if (keywordStyle === 'double') {
              if (words.length >= 2) {
                for (let i = 0; i < words.length - 1; i += 2) {
                  tokens.push(`${words[i]} ${words[i + 1]}`);
                }
              } else if (words.length === 1) {
                tokens.push(words[0]);
              }
            } else {
              // Mixed: keep 2-word phrases intact, unpack 3+ words
              if (words.length === 2) {
                tokens.push(`${words[0]} ${words[1]}`);
              } else if (words.length > 2) {
                tokens.push(`${words[0]} ${words[1]}`);
                for (let i = 2; i < words.length; i++) {
                  tokens.push(words[i]);
                }
              } else if (words.length === 1) {
                tokens.push(words[0]);
              }
            }

            for (const t of tokens) {
              const cleaned = t.trim().toLowerCase();
              if (
                cleaned.length >= 2 &&
                !seenTags.has(cleaned) &&
                !['universal', 'marketplace', 'marketplaces', 'concept', 'commercial', 'stock photo', 'stock image', 'asset', 'vulval'].includes(cleaned)
              ) {
                seenTags.add(cleaned);
                cleanTags.push(cleaned);
              }
            }
          }
          parsed.keywords = cleanTags.slice(0, maxKeywords || 50).join(', ');
        }
        if (typeof parsed.title === 'string') {
          parsed.title = parsed.title.replace(/^["'`\s]+|["'`\s]+$/g, '').trim();
          parsed.title = enforceStockTitleWordLimits(parsed.title, minTitleWords, maxTitleWords, {
            filename,
            category: parsed.category,
            keywords: parsed.keywords
          });
        }
        if (typeof parsed.description === 'string') {
          parsed.description = parsed.description.replace(/^["'`\s]+|["'`\s]+$/g, '').trim();
        }
        if (!parsed.description || parsed.description.length < 15) {
          const ext = (filename || '').split('.').pop()?.toLowerCase() || '';
          const isVector = ['eps', 'ai', 'svg'].includes(ext);
          const isVideo = ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext);
          const nameWords = (filename || 'asset').replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').split(/\s+/).filter(Boolean);
          parsed.description = generateUniqueStockDescription(
            parsed.title || filename || 'Stock Asset',
            nameWords,
            {
              filename,
              isVector,
              isVideo,
              keywords: parsed.keywords,
              minWords: minDescriptionWords,
              maxWords: maxDescriptionWords
            }
          );
        }
      }

      if (!parsed || !parsed.title) {
        return res.status(500).json({
          success: false,
          error: lastErr?.message || "Gemini vision analysis did not return valid metadata. Please retry."
        });
      }

      return res.json({ success: true, metadata: parsed });
    } catch (err: any) {
      console.error("Gemini Metadata Generation error:", err?.message || err);
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to generate AI vision metadata"
      });
    }
  });

  // Native Server-Side Image-to-Prompt Vision Reverse Engineering Endpoint
  app.post("/api/image-to-prompt", async (req, res) => {
    try {
      const { base64Data, mimeType, systemInstruction, customInstructions, apiKey, apiKeys, modelName } = req.body;
      const serverEnvKey = (process.env.GEMINI_API_KEY || '').trim();
      const keysToTry: string[] = [];
      if (Array.isArray(apiKeys)) {
        for (const k of apiKeys) {
          const clean = String(k || '').trim();
          if (clean.length > 10 && !keysToTry.includes(clean)) keysToTry.push(clean);
        }
      }
      if (typeof apiKey === 'string' && apiKey.trim().length > 10 && !keysToTry.includes(apiKey.trim())) {
        keysToTry.push(apiKey.trim());
      }
      if (serverEnvKey && !keysToTry.includes(serverEnvKey)) {
        keysToTry.push(serverEnvKey);
      }
      if (keysToTry.length === 0) {
        return res.status(500).json({ error: { message: "GEMINI_API_KEY not configured on server" } });
      }

      const cleanB64 = (base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();
      const parts: any[] = [];
      if (cleanB64 && cleanB64.length > 50) {
        parts.push({
          inlineData: {
            data: cleanB64,
            mimeType: mimeType || 'image/jpeg'
          }
        });
      }

      const promptText = `${systemInstruction || 'Analyze this image and generate detailed creative prompts.'}\n${customInstructions ? `USER CUSTOM INSTRUCTION: ${customInstructions}` : ""}`;
      parts.push({ text: promptText });

      const modelsToTry = getAvailableGeminiModels(modelName);
      let response: any = null;
      let lastErr: any = null;

      for (const activeKey of keysToTry) {
        const ai = new GoogleGenAI({
          apiKey: activeKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        for (const m of modelsToTry) {
          try {
            response = await Promise.race([
              ai.models.generateContent({
                model: m,
                contents: parts,
                config: {
                  responseMimeType: "application/json",
                  ...(m.startsWith("gemini-2.5-") ? { thinkingConfig: { thinkingBudget: 0 } } : {})
                }
              }),
              new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout on ${m}`)), 15000))
            ]);
            if (response?.text) break;
          } catch (e: any) {
            lastErr = e;
          }
        }
        if (response?.text) break;
      }

      if (!response?.text) {
        throw lastErr || new Error("Failed to generate prompt from image");
      }

      const raw = response.text.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(raw);
      return res.json({ success: true, result: parsed });
    } catch (err: any) {
      console.warn("Server image-to-prompt error:", err?.message || err);
      return res.status(500).json({ error: { message: err?.message || "Failed to analyze image" } });
    }
  });

  // Server-Side Text Prompt Expander Endpoint
  app.post("/api/expand-prompt", async (req, res) => {
    try {
      const { idea, modelName, apiKey, apiKeys } = req.body;
      if (!idea || !String(idea).trim()) {
        return res.status(400).json({ error: { message: "Idea is required" } });
      }

      const serverEnvKey = (
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY ||
        process.env.API_KEY ||
        ''
      ).trim();
      const keysToTry: string[] = [];
      if (Array.isArray(apiKeys)) {
        for (const k of apiKeys) {
          const clean = String(k || '').trim();
          if (clean.length > 10 && !keysToTry.includes(clean)) keysToTry.push(clean);
        }
      }
      if (typeof apiKey === 'string' && apiKey.trim().length > 10 && !keysToTry.includes(apiKey.trim())) {
        keysToTry.push(apiKey.trim());
      }
      if (serverEnvKey && !keysToTry.includes(serverEnvKey)) {
        keysToTry.push(serverEnvKey);
      }
      if (keysToTry.length === 0) {
        return res.status(500).json({ error: { message: "GEMINI_API_KEY not configured on server" } });
      }

      const prompt = `You are an expert generative AI prompt engineer.
Expand this brief idea into 3 masterfully crafted, hyper-detailed prompt variations:
Brief Idea: "${String(idea).trim()}"

Return ONLY a JSON object:
{
  "midjourney": "detailed Midjourney v6.1 prompt with style, lighting, camera and --ar 16:9 --style raw --v 6.1 --stylize 250",
  "photorealistic": "hyperrealistic stock photography prompt, Hasselblad 8k shot, studio lighting, depth of field",
  "cinematic": "cinematic film still, 35mm anamorphic lens, volumetric lighting, epic mood and grading"
}`;

      const modelsToTry = getAvailableGeminiModels(modelName);

      let response: any = null;
      let lastErr: any = null;

      for (const activeKey of keysToTry) {
        const ai = new GoogleGenAI({
          apiKey: activeKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        for (const m of modelsToTry) {
          try {
            response = await Promise.race([
              ai.models.generateContent({
                model: m,
                contents: prompt,
                config: {
                  responseMimeType: "application/json",
                  ...(m.startsWith("gemini-2.5-") ? { thinkingConfig: { thinkingBudget: 0 } } : {})
                }
              }),
              new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout on ${m}`)), 15000))
            ]);
            if (response?.text) break;
          } catch (e: any) {
            lastErr = e;
          }
        }
        if (response?.text) break;
      }

      if (!response?.text) {
        throw lastErr || new Error("Failed to expand prompt");
      }

      const cleaned = (response.text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      return res.json({ success: true, result: parsed });
    } catch (err: any) {
      console.warn("Server expand-prompt error:", err?.message || err);
      return res.status(500).json({ error: { message: err?.message || "Failed to expand prompt" } });
    }
  });

  // ==========================================
  // SERVER-AUTHORITATIVE LICENSE & USER TRACKING SYSTEM
  // ==========================================
  const LICENSES_FILE = path.join(process.cwd(), 'data', 'licenses.json');
  const ADMIN_STATE_FILE = path.join(process.cwd(), 'data', 'admin_state.json');
  const ADMIN_MASTER_LICENSE_KEY = 'ADMIN-SHAMIM-321';
  const MASTER_ADMIN_RECORD = {
    id: 'master-admin-shamim-key',
    key: ADMIN_MASTER_LICENSE_KEY,
    duration: 'lifetime',
    durationDays: 36500,
    clientName: '👑 Master Admin (Shamim) - Permanent Lifetime',
    createdAt: 1774320000000,
    expiresAt: 4927536000000,
    status: 'active',
    activatedAt: 1774320000000,
    activeUsers: []
  };

  function isServerMasterAdminDeleted(): boolean {
    try {
      if (fs.existsSync(ADMIN_STATE_FILE)) {
        const data = fs.readFileSync(ADMIN_STATE_FILE, 'utf8');
        const parsed = JSON.parse(data);
        return Boolean(parsed.deleted);
      }
    } catch {}
    return false;
  }

  function setServerMasterAdminDeleted(deleted: boolean): void {
    try {
      fs.mkdirSync(path.dirname(ADMIN_STATE_FILE), { recursive: true });
      fs.writeFileSync(ADMIN_STATE_FILE, JSON.stringify({ deleted }), 'utf8');
    } catch (err) {
      console.error('Error saving admin state:', err);
    }
  }

  function parseDeviceLabel(ua?: string): string {
    if (!ua) return 'Web Client';
    let browser = 'Browser';
    if (ua.includes('Edg/')) browser = 'Edge';
    else if (ua.includes('Chrome/')) browser = 'Chrome';
    else if (ua.includes('Firefox/')) browser = 'Firefox';
    else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Safari';
    else if (ua.includes('Opera/') || ua.includes('OPR/')) browser = 'Opera';

    let os = 'Device';
    if (ua.includes('Windows NT 10.0')) os = 'Windows 10/11';
    else if (ua.includes('Windows')) os = 'Windows';
    else if (ua.includes('Mac OS X')) os = 'macOS';
    else if (ua.includes('Android')) os = 'Android';
    else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
    else if (ua.includes('Linux')) os = 'Linux';

    return `${browser} on ${os}`;
  }

  function loadLicenses(): any[] {
    try {
      const isDeleted = isServerMasterAdminDeleted();
      if (fs.existsSync(LICENSES_FILE)) {
        const data = fs.readFileSync(LICENSES_FILE, 'utf8');
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          if (isDeleted) {
            return parsed.filter(l => l.key?.toUpperCase() !== ADMIN_MASTER_LICENSE_KEY && l.id !== 'master-admin-shamim-key');
          }
          if (!parsed.some(l => l.key?.toUpperCase() === ADMIN_MASTER_LICENSE_KEY)) {
            parsed.unshift(MASTER_ADMIN_RECORD);
            saveLicenses(parsed);
          }
          return parsed;
        }
      } else {
        const initial = isDeleted ? [] : [MASTER_ADMIN_RECORD];
        saveLicenses(initial);
        return initial;
      }
    } catch (err) {
      console.error('Error loading licenses:', err);
    }
    return [];
  }

  function saveLicenses(list: any[]): void {
    try {
      fs.mkdirSync(path.dirname(LICENSES_FILE), { recursive: true });
      fs.writeFileSync(LICENSES_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (err) {
      console.error('Error saving licenses:', err);
    }
  }

  // 1. GET ALL LICENSES (with live active user counts and devices for Admin Panel)
  app.get('/api/licenses', (req, res) => {
    try {
      const list = loadLicenses();
      const now = Date.now();
      // Calculate online status (heartbeat within 90s)
      const enriched = list.map(item => {
        const users = Array.isArray(item.activeUsers) ? item.activeUsers : [];
        const onlineUsers = users.filter((u: any) => now - (u.lastActiveAt || 0) <= 90000);
        return {
          ...item,
          activeUsers: users,
          activeUsersCount: users.length,
          onlineUsersCount: onlineUsers.length,
          isOnline: onlineUsers.length > 0
        };
      });
      return res.json({ success: true, licenses: enriched });
    } catch (err: any) {
      return res.status(500).json({ error: { message: err?.message || 'Failed to get licenses' } });
    }
  });

  // 2. VALIDATE & ACTIVATE LICENSE KEY
  app.post('/api/licenses/validate', (req, res) => {
    try {
      const { key, sessionId, deviceLabel } = req.body || {};
      const cleanKey = (key || '').trim().toUpperCase();
      if (!cleanKey) {
        return res.status(400).json({ valid: false, message: 'Please enter a license key.' });
      }

      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || '';
      const resolvedDevice = deviceLabel || parseDeviceLabel(userAgent);
      const now = Date.now();

      // Master Admin Key
      if (cleanKey === ADMIN_MASTER_LICENSE_KEY) {
        // Explicitly entering the master admin key reactivates it!
        setServerMasterAdminDeleted(false);
        let licenses = loadLicenses();
        if (!licenses.some(l => l.key?.toUpperCase() === ADMIN_MASTER_LICENSE_KEY)) {
          licenses.unshift(MASTER_ADMIN_RECORD);
          saveLicenses(licenses);
        }
        return res.json({
          valid: true,
          isAdmin: true,
          message: 'Master Admin Key (ADMIN-SHAMIM-321) verified successfully.',
          license: MASTER_ADMIN_RECORD
        });
      }

      const licenses = loadLicenses();
      let record = licenses.find(l => l.key?.toUpperCase() === cleanKey);

      // Algorithmic self-registration fallback if key follows SSM standard
      if (!record && /^SSM-(1M|6M|1Y|LIFE|[0-9]{1,4}D|CUST)-[A-Z0-9]{4,5}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(cleanKey)) {
        const parts = cleanKey.split('-');
        const code = parts[1];
        let duration = '1m';
        let days = 30;
        if (code === '6M') { duration = '6m'; days = 180; }
        else if (code === '1Y') { duration = '1y'; days = 365; }
        else if (code === 'LIFE') { duration = 'lifetime'; days = 36500; }
        else if (code.endsWith('D')) { duration = 'custom'; days = Math.max(1, parseInt(code.replace('D', ''), 10) || 30); }

        record = {
          id: `lic_${now}_${Math.random().toString(36).slice(2, 7)}`,
          key: cleanKey,
          duration,
          durationDays: days,
          clientName: 'Authorized Client',
          createdAt: now,
          expiresAt: duration === 'lifetime' ? now + (100 * 365 * 24 * 60 * 60 * 1000) : now + (days * 24 * 60 * 60 * 1000),
          status: 'active',
          activatedAt: now,
          activeUsers: []
        };
        licenses.unshift(record);
      }

      if (!record) {
        return res.status(404).json({ valid: false, message: 'Invalid license key. Key does not exist.' });
      }

      if (record.status === 'revoked') {
        return res.status(403).json({ valid: false, revoked: true, message: 'This license key has been revoked by the administrator.' });
      }

      if (record.duration !== 'lifetime' && now > record.expiresAt) {
        return res.status(403).json({ valid: false, expired: true, message: 'This license key has expired. Please contact admin to renew.' });
      }

      // Track active user session
      if (!Array.isArray(record.activeUsers)) {
        record.activeUsers = [];
      }

      const activeSessionId = sessionId || `sess_${Math.random().toString(36).slice(2, 9)}`;
      const existingUserIdx = record.activeUsers.findIndex((u: any) => u.sessionId === activeSessionId);

      const sessionObj = {
        sessionId: activeSessionId,
        ip: clientIp,
        userAgent,
        deviceLabel: resolvedDevice,
        activatedAt: existingUserIdx >= 0 ? record.activeUsers[existingUserIdx].activatedAt : now,
        lastActiveAt: now
      };

      if (existingUserIdx >= 0) {
        record.activeUsers[existingUserIdx] = sessionObj;
      } else {
        record.activeUsers.unshift(sessionObj);
      }

      // Limit stored sessions per key to last 50 devices
      if (record.activeUsers.length > 50) {
        record.activeUsers = record.activeUsers.slice(0, 50);
      }

      if (!record.activatedAt) {
        record.activatedAt = now;
      }

      saveLicenses(licenses);

      const daysRemaining = record.duration === 'lifetime' 
        ? 9999 
        : Math.max(0, Math.ceil((record.expiresAt - now) / (1000 * 60 * 60 * 24)));

      return res.json({
        valid: true,
        sessionId: activeSessionId,
        daysRemaining,
        license: {
          key: record.key,
          duration: record.duration,
          durationDays: record.durationDays,
          expiresAt: record.expiresAt,
          activatedAt: record.activatedAt,
          clientName: record.clientName
        },
        message: `License successfully verified! (${record.duration === 'lifetime' ? 'Lifetime Access' : `${record.durationDays} Days Valid`})`
      });
    } catch (err: any) {
      return res.status(500).json({ valid: false, message: err?.message || 'Server error verifying license.' });
    }
  });

  // 3. CONTINUOUS HEARTBEAT & REAL-TIME REVOCATION CHECK
  // Clients ping this every 15s. If Admin deleted the key, it returns valid: false!
  app.post('/api/licenses/heartbeat', (req, res) => {
    try {
      const { key, sessionId, deviceLabel } = req.body || {};
      const cleanKey = (key || '').trim().toUpperCase();
      if (!cleanKey) {
        return res.json({ valid: false, message: 'No license key provided.' });
      }

      const licenses = loadLicenses();
      const record = licenses.find(l => l.key?.toUpperCase() === cleanKey);

      const isMasterKey = cleanKey === ADMIN_MASTER_LICENSE_KEY;
      if (isMasterKey) {
        if (isServerMasterAdminDeleted()) {
          return res.json({
            valid: false,
            terminated: true,
            message: '⚠️ মাস্টার অ্যাডমিন কী মুছে ফেলা হয়েছে। অ্যাপে ঢুকতে অনুগ্রহ করে পুনরায় লাইসেন্স কী দিন।'
          });
        }
        return res.json({ valid: true, isAdmin: true });
      }

      // IF KEY WAS DELETED OR DOES NOT EXIST ON SERVER -> INSTANT TERMINATION!
      if (!record) {
        return res.json({
          valid: false,
          terminated: true,
          message: '⚠️ আপনার লাইসেন্সটি মুছে ফেলা হয়েছে। অনুগ্রহ করে নতুন লাইসেন্স কী দিন।'
        });
      }

      // IF KEY WAS REVOKED -> INSTANT TERMINATION!
      if (record.status === 'revoked') {
        return res.json({
          valid: false,
          terminated: true,
          message: '⚠️ এই লাইসেন্সটি অ্যাডমিন বাতিল করেছেন। অনুগ্রহ করে নতুন লাইসেন্স কী দিন।'
        });
      }

      const now = Date.now();
      if (record.duration !== 'lifetime' && now > record.expiresAt) {
        return res.json({
          valid: false,
          expired: true,
          message: '⚠️ এই লাইসেন্সটির মেয়াদ শেষ হয়েছে। অনুগ্রহ করে নতুন লাইসেন্স কী দিন।'
        });
      }

      // Update user last active timestamp
      if (Array.isArray(record.activeUsers) && sessionId) {
        const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '127.0.0.1';
        const userIdx = record.activeUsers.findIndex((u: any) => u.sessionId === sessionId);
        if (userIdx >= 0) {
          record.activeUsers[userIdx].lastActiveAt = now;
          if (deviceLabel) record.activeUsers[userIdx].deviceLabel = deviceLabel;
        } else {
          record.activeUsers.unshift({
            sessionId,
            ip: clientIp,
            userAgent: req.headers['user-agent'] || '',
            deviceLabel: deviceLabel || parseDeviceLabel(req.headers['user-agent']),
            activatedAt: now,
            lastActiveAt: now
          });
        }
        saveLicenses(licenses);
      }

      return res.json({ valid: true });
    } catch (err: any) {
      return res.json({ valid: true }); // Transient network error won't immediately lock out
    }
  });

  // 4. GENERATE NEW LICENSE (from Admin Panel)
  app.post('/api/licenses/generate', (req, res) => {
    try {
      const { duration, clientName, customDays } = req.body || {};
      const now = Date.now();

      let durationDays = 30;
      switch (duration) {
        case '1m': durationDays = 30; break;
        case '6m': durationDays = 180; break;
        case '1y': durationDays = 365; break;
        case 'lifetime': durationDays = 36500; break;
        case 'custom': durationDays = Math.max(1, Number(customDays) || 30); break;
        default: durationDays = 30;
      }

      const prefixMap: Record<string, string> = {
        '1m': '1M',
        '6m': '6M',
        '1y': '1Y',
        'lifetime': 'LIFE',
        'custom': `${durationDays}D`
      };

      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const randStr = (len: number) => {
        let s = '';
        for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
        return s;
      };

      const timeHex = (now % 10000000).toString(36).toUpperCase().padStart(4, 'X').slice(-4);
      const key = `SSM-${prefixMap[duration] || '1M'}-${timeHex}${randStr(1)}-${randStr(4)}-${randStr(4)}`;

      const expiresAt = duration === 'lifetime' 
        ? now + (100 * 365 * 24 * 60 * 60 * 1000) 
        : now + (durationDays * 24 * 60 * 60 * 1000);

      const record = {
        id: `lic_${now}_${Math.random().toString(36).slice(2, 7)}`,
        key,
        duration: duration || '1m',
        durationDays,
        customDays: duration === 'custom' ? durationDays : undefined,
        clientName: clientName?.trim() || 'Valued User',
        createdAt: now,
        expiresAt,
        status: 'active',
        activeUsers: []
      };

      const licenses = loadLicenses();
      licenses.unshift(record);
      saveLicenses(licenses);

      return res.json({ success: true, license: record });
    } catch (err: any) {
      return res.status(500).json({ error: { message: err?.message || 'Failed to generate license' } });
    }
  });

  // 5. DELETE LICENSE (IMMEDIATELY TERMINATES ALL ACTIVE SESSIONS RUNNING THIS KEY!)
  app.delete('/api/licenses/:id', (req, res) => {
    try {
      const { id } = req.params;
      if (!id) {
        return res.status(400).json({ error: { message: 'License ID or key is required.' } });
      }

      const isMaster = id === ADMIN_MASTER_LICENSE_KEY || id === 'master-admin-shamim-key';
      if (isMaster) {
        setServerMasterAdminDeleted(true);
      }

      let licenses = loadLicenses();
      const target = licenses.find(l => l.id === id || l.key === id);
      
      // Remove from server database
      licenses = licenses.filter(l => l.id !== id && l.key !== id);
      if (isMaster) {
        licenses = licenses.filter(l => l.key !== ADMIN_MASTER_LICENSE_KEY && l.id !== 'master-admin-shamim-key');
      }
      saveLicenses(licenses);

      const deletedKeyName = target ? target.key : id;
      console.log(`[LICENSE] Terminated & Deleted license key: ${deletedKeyName}`);

      return res.json({
        success: true,
        message: `✓ License key ${deletedKeyName} has been permanently deleted from server. All active users running this key are now immediately terminated and locked out!`
      });
    } catch (err: any) {
      return res.status(500).json({ error: { message: err?.message || 'Failed to delete license' } });
    }
  });

  // Also support POST /api/licenses/delete for universal browser compatibility
  app.post('/api/licenses/delete', (req, res) => {
    try {
      const { id } = req.body || {};
      if (!id) {
        return res.status(400).json({ error: { message: 'License ID or key is required.' } });
      }

      const isMaster = id === ADMIN_MASTER_LICENSE_KEY || id === 'master-admin-shamim-key';
      if (isMaster) {
        setServerMasterAdminDeleted(true);
      }

      let licenses = loadLicenses();
      const target = licenses.find(l => l.id === id || l.key === id);

      licenses = licenses.filter(l => l.id !== id && l.key !== id);
      if (isMaster) {
        licenses = licenses.filter(l => l.key !== ADMIN_MASTER_LICENSE_KEY && l.id !== 'master-admin-shamim-key');
      }
      saveLicenses(licenses);

      const deletedKeyName = target ? target.key : id;
      console.log(`[LICENSE] Terminated & Deleted license key: ${deletedKeyName}`);

      return res.json({
        success: true,
        message: `✓ License key ${deletedKeyName} deleted successfully. Active users are now terminated!`
      });
    } catch (err: any) {
      return res.status(500).json({ error: { message: err?.message || 'Failed to delete license' } });
    }
  });

  // 6. REVOKE LICENSE
  app.post('/api/licenses/revoke', (req, res) => {
    try {
      const { id } = req.body || {};
      if (!id || id === ADMIN_MASTER_LICENSE_KEY || id === 'master-admin-shamim-key') {
        return res.status(400).json({ error: { message: 'Master Admin key cannot be revoked.' } });
      }

      const licenses = loadLicenses();
      const target = licenses.find(l => l.id === id || l.key === id);
      if (!target) {
        return res.status(404).json({ error: { message: 'License not found.' } });
      }

      target.status = 'revoked';
      saveLicenses(licenses);

      return res.json({ success: true, message: `License ${target.key} has been revoked.` });
    } catch (err: any) {
      return res.status(500).json({ error: { message: err?.message || 'Failed to revoke license' } });
    }
  });

  // 7. SYNC LOCAL LICENSES TO SERVER (Ensures no previously generated keys are lost)
  app.post('/api/licenses/sync', (req, res) => {
    try {
      const { keys } = req.body || {};
      if (!Array.isArray(keys) || keys.length === 0) {
        return res.json({ success: true, count: 0 });
      }

      const current = loadLicenses();
      let added = 0;

      for (const k of keys) {
        if (!k.key || k.key === ADMIN_MASTER_LICENSE_KEY) continue;
        if (!current.some(c => c.key?.toUpperCase() === k.key?.toUpperCase())) {
          current.push({
            id: k.id || `lic_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            key: k.key,
            duration: k.duration || '1m',
            durationDays: k.durationDays || 30,
            clientName: k.clientName || 'Saved User',
            createdAt: k.createdAt || Date.now(),
            expiresAt: k.expiresAt || (Date.now() + 30 * 24 * 60 * 60 * 1000),
            status: k.status || 'active',
            activatedAt: k.activatedAt,
            activeUsers: []
          });
          added++;
        }
      }

      if (added > 0) {
        saveLicenses(current);
      }

      return res.json({ success: true, addedCount: added, total: current.length });
    } catch (err: any) {
      return res.status(500).json({ error: { message: err?.message || 'Failed to sync' } });
    }
  });

  // Generate 32x32 32-bit RGBA Windows .ICO binary for /favicon.ico and Desktop .EXE
  const buildServerIcoBuffer = (): Buffer => {
    const width = 32;
    const height = 32;
    const xorSize = width * height * 4;
    const andSize = (width * height) / 8;
    const bihSize = 40;
    const imageSize = bihSize + xorSize + andSize;
    const totalSize = 6 + 16 + imageSize;
    const buf = Buffer.alloc(totalSize);

    buf.writeUInt16LE(0, 0);
    buf.writeUInt16LE(1, 2);
    buf.writeUInt16LE(1, 4);

    buf[6] = width;
    buf[7] = height;
    buf[8] = 0;
    buf[9] = 0;
    buf.writeUInt16LE(1, 10);
    buf.writeUInt16LE(32, 12);
    buf.writeUInt32LE(imageSize, 14);
    buf.writeUInt32LE(22, 18);

    buf.writeUInt32LE(bihSize, 22);
    buf.writeInt32LE(width, 26);
    buf.writeInt32LE(height * 2, 30);
    buf.writeUInt16LE(1, 34);
    buf.writeUInt16LE(32, 36);
    buf.writeUInt32LE(0, 38);
    buf.writeUInt32LE(xorSize + andSize, 42);

    const isSChar = (cx: number, cy: number): boolean => {
      if (cy < 0 || cy > 15 || cx < 0 || cx > 8) return false;
      if (cy >= 0 && cy <= 2 && cx >= 1 && cx <= 8) return true;
      if (cy >= 6 && cy <= 8 && cx >= 1 && cx <= 7) return true;
      if (cy >= 13 && cy <= 15 && cx >= 0 && cx <= 7) return true;
      if (cy >= 1 && cy <= 7 && cx >= 0 && cx <= 2) return true;
      if (cy >= 7 && cy <= 14 && cx >= 6 && cx <= 8) return true;
      return false;
    };

    let offset = 62;
    for (let yBottom = 0; yBottom < height; yBottom++) {
      const yTop = height - 1 - yBottom;
      for (let x = 0; x < width; x++) {
        const dx = Math.min(x, width - 1 - x);
        const dy = Math.min(yTop, height - 1 - yTop);
        let r = 7, g = 21, b = 43, a = 255;
        if (dx + dy < 3) {
          r = 0; g = 0; b = 0; a = 0;
        } else if (x <= 1 || x >= width - 2 || yTop <= 1 || yTop >= height - 2 || dx + dy === 3) {
          r = 16; g = 185; b = 129; a = 255;
        } else if (x === 2 || x === width - 3 || yTop === 2 || yTop === height - 3) {
          r = 56; g = 189; b = 248; a = 255;
        } else if (isSChar(x - 6, yTop - 8)) {
          r = 56; g = 189; b = 248; a = 255;
        } else if (isSChar(x - 17, yTop - 8)) {
          r = 52; g = 211; b = 153; a = 255;
        }
        buf[offset++] = b;
        buf[offset++] = g;
        buf[offset++] = r;
        buf[offset++] = a;
      }
    }
    return buf;
  };

  const serverIcoBuf = buildServerIcoBuffer();
  try {
    const publicDir = path.join(process.cwd(), "public");
    if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir, { recursive: true });
    fs.writeFileSync(path.join(publicDir, "favicon.ico"), serverIcoBuf);
  } catch {}

  app.get("/favicon.ico", (_req, res) => {
    res.setHeader("Content-Type", "image/x-icon");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(serverIcoBuf);
  });

  // Endpoint providing the compiled production UI bundle for the Standalone Windows Desktop .EXE Installer
  app.get("/api/desktop-ui-bundle", async (_req, res) => {
    try {
      const distDir = path.join(process.cwd(), "dist");
      const files: Array<{ path: string; base64: string }> = [];

      const indexHtmlPath = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtmlPath)) {
        const htmlBuf = await fs.promises.readFile(indexHtmlPath);
        files.push({ path: "index.html", base64: htmlBuf.toString("base64") });
      }

      const assetsDir = path.join(distDir, "assets");
      if (fs.existsSync(assetsDir)) {
        const entries = await fs.promises.readdir(assetsDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".css"))) {
            const fullPath = path.join(assetsDir, entry.name);
            const fileBuf = await fs.promises.readFile(fullPath);
            files.push({ path: `assets/${entry.name}`, base64: fileBuf.toString("base64") });
          }
        }
      }

      // Include current user-settings.json (API keys & preferences) so Desktop App works out of the box
      if (fs.existsSync(USER_SETTINGS_FILE)) {
        try {
          const raw = await fs.promises.readFile(USER_SETTINGS_FILE, "utf-8");
          const parsed = JSON.parse(raw);
          const payload = {
            success: true,
            settings: parsed.settings || parsed || null,
            apiConfig: parsed.apiConfig || null,
            activeKey: parsed.activeKey || null
          };
          files.push({
            path: "user-settings.json",
            base64: Buffer.from(JSON.stringify(payload), "utf-8").toString("base64")
          });
        } catch {}
      }

      return res.json({ success: true, files });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || "Failed to load desktop UI bundle" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
