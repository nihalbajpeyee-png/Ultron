import express, { Request, Response } from "express";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import os from "os";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import { EdgeTTS } from "node-edge-tts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
// Prioritize high-quota fast model first, with automatic fallback on 429 rate limits
const CHAT_MODELS = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-helium"];
const BUILDER_MODELS = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-helium"];
const TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];
const ttsServerCache = new Map<string, { audioBase64: string; mimeType: string }>();
const ttsModelCooldownUntil = new Map<string, number>();
const MAX_TTS_CACHE_ITEMS = 40;

function parseRetryDelayMs(err: unknown): number {
  const raw = err instanceof Error ? err.message : String(err);
  const hms = raw.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    const hours = Number(hms[1] || 0);
    const mins = Number(hms[2] || 0);
    const secs = Number(hms[3] || 0);
    const ms = Math.ceil((hours * 3600 + mins * 60 + secs) * 1000);
    if (ms > 0) return Math.min(ms, 6 * 60 * 60 * 1000);
  }
  return 10 * 60 * 1000;
}
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_HISTORY_ITEMS = 12;
const MAX_PROMPT_LENGTH = 4000;
const MAX_TTS_LENGTH = 900;

type VoiceProfileId = "human" | "commander" | "friendly";

const VOICE_PROFILES: Record<
  VoiceProfileId,
  { voice: string; style: string; label: string }
> = {
  human: {
    voice: "Zephyr",
    style:
      "Extremely lifelike, warm, relaxed everyday human conversational voice with soft natural breathing pauses, subtle emotional warmth, effortless flow, and crisp modern Hindi, Hinglish, and English pronunciation — sounding exactly like a real caring person talking casually face-to-face, zero robotic tone.",
    label: "Natural Human",
  },
  commander: {
    voice: "Charon",
    style:
      "Ultra-deep, calm, slow-paced, velvet-dark commanding male cinema AI voice with massive resonant chest depth, dramatic composed pauses, effortless authority, and razor-sharp Hindi, Hinglish, and English diction — like a powerful armored superintelligence speaking respectfully to Sir.",
    label: "Ultron Deep AI",
  },
  friendly: {
    voice: "Puck",
    style:
      "Cool, charismatic, relaxed yet razor-sharp anime sensei male voice with effortless confidence, light playful energy, crisp smooth Hindi, Hinglish, and English pronunciation, and zero robotic distortion.",
    label: "Anime Cool AI",
  },
};

const NEURAL_VOICE_PROFILES: Record<
  VoiceProfileId,
  { voice: string; hiVoice: string; lang: string; hiLang: string; pitch: string; rate: string }
> = {
  // Ultron Movie Deep AI: deep commanding male base voice lowered even further before Web Audio armored FX
  commander: {
    voice: "hi-IN-MadhurNeural",
    hiVoice: "hi-IN-MadhurNeural",
    lang: "hi-IN",
    hiLang: "hi-IN",
    pitch: "-20Hz",
    rate: "-10%",
  },
  // ChatGPT-style ultra-natural warm human voice (Swara handles Hindi, Hinglish & English loanwords cleanly)
  human: {
    voice: "hi-IN-SwaraNeural",
    hiVoice: "hi-IN-SwaraNeural",
    lang: "hi-IN",
    hiLang: "hi-IN",
    pitch: "+0Hz",
    rate: "+0%",
  },
  // Gojo-inspired cool, confident, playful anime male voice (Madhur raised slightly for crisp youthful swagger)
  friendly: {
    voice: "hi-IN-MadhurNeural",
    hiVoice: "hi-IN-MadhurNeural",
    lang: "hi-IN",
    hiLang: "hi-IN",
    pitch: "+8Hz",
    rate: "+5%",
  },
};

function sanitizeTextForNeuralTts(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TTS_LENGTH);
}

async function synthesizeNeuralTts(
  text: string,
  profileKey: VoiceProfileId,
  hasDevanagari: boolean
): Promise<{ audioBase64: string; mimeType: string; voice: string } | null> {
  const cfg = NEURAL_VOICE_PROFILES[profileKey];
  const voice = hasDevanagari ? cfg.hiVoice : cfg.voice;
  const lang = hasDevanagari ? cfg.hiLang : cfg.lang;
  const cleanText = sanitizeTextForNeuralTts(text);
  if (!cleanText) return null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const tmpPath = path.join(
      os.tmpdir(),
      `ultron-tts-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`
    );
    try {
      const tts = new EdgeTTS({
        voice,
        lang,
        outputFormat: "audio-24khz-96kbitrate-mono-mp3",
        pitch: cfg.pitch,
        rate: cfg.rate,
        timeout: 8000,
      });
      await tts.ttsPromise(cleanText, tmpPath);
      const buf = fs.readFileSync(tmpPath);
      if (buf.length > 512) {
        return {
          audioBase64: buf.toString("base64"),
          mimeType: "audio/mpeg",
          voice,
        };
      }
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === 0 && (msg.includes("429") || msg.toLowerCase().includes("timeout"))) {
        await new Promise((r) => setTimeout(r, 650));
        continue;
      }
      return null;
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup errors
      }
    }
  }
  return null;
}

async function synthesizeTranslateTtsFallback(
  text: string,
  hasDevanagari: boolean
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const tl = hasDevanagari ? "hi" : "en-IN";
  const snippet = text.replace(/\s+/g, " ").trim().slice(0, 190);
  if (!snippet) return null;
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
      tl
    )}&q=${encodeURIComponent(snippet)}`;
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    const ab = await r.arrayBuffer();
    if (ab.byteLength < 512) return null;
    return {
      audioBase64: Buffer.from(ab).toString("base64"),
      mimeType: "audio/mpeg",
    };
  } catch {
    return null;
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    })
  : null;

function isRateLimitError(err: unknown): boolean {
  const errObj = err as { statusCode?: number; status?: number; error?: { code?: string; message?: string } };
  const status = Number(errObj?.statusCode ?? errObj?.status ?? 0);
  const raw = [
    err instanceof Error ? err.message : String(err),
    errObj?.error?.code ?? "",
    errObj?.error?.message ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return (
    status === 429 ||
    raw.includes("too_many_requests") ||
    raw.includes("resource_exhausted") ||
    raw.includes("rate limit")
  );
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const errObj = err as {
    statusCode?: number;
    status?: number;
    message?: string;
    error?: { message?: string; code?: string };
  };
  const status = Number(errObj?.statusCode ?? errObj?.status ?? 0);
  const raw = [
    err instanceof Error ? err.message : String(err),
    errObj?.error?.message ?? "",
    errObj?.error?.code ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (status === 403 || raw.includes("api_key_invalid") || raw.includes("permission_denied")) {
    return {
      status: 403,
      message: "API key check karein — server par valid Gemini API key set hona zaroori hai.",
    };
  }
  if (isRateLimitError(err)) {
    return {
      status: 429,
      message: "Abhi bahut zyada requests ho gayi hain. 1 minute baad dubara try karein.",
    };
  }
  if (status === 404 || raw.includes("not_found")) {
    return {
      status: 404,
      message: "AI model abhi available nahi hai. Thodi der baad dubara koshish karein.",
    };
  }
  return {
    status: 500,
    message: "Ultron abhi connect nahi ho paaya. Internet connection check karke dubara try karein.",
  };
}

function looksLikeBuildRequest(text: string): boolean {
  const t = text.toLowerCase();
  return (
    /(game|khel|app|website|calculator|todo|to-do|timer|quiz|tracker|pad|editor)\s+(banao|bana|banado|bana de|banaye|bna|create|build|make|code)/i.test(
      t
    ) ||
    /(banao|bana|banado|create|build|make|code)\s+.*(game|khel|app|website|runner|shooter|puzzle|snake|flappy|cricket|tetris|chess|ludo|racing|calculator|todo|timer|quiz|notes|drawing|paint)/i.test(
      t
    )
  );
}

function needsDeeperThinking(text: string): boolean {
  return /(solve|equation|integral|derivative|algebra|theorem|probability|percent|%|calculate|proof|debug|algorithm|code|python|javascript|java|c\+\+|html|css|sql|error|formula|math|\d+\s*[\+\-\*\/\^×÷]\s*\d+)/i.test(
    text
  );
}

interface HistoryItem {
  role: "user" | "assistant";
  content: string;
}

function normalizeHistory(rawHistory: unknown): HistoryItem[] {
  if (!Array.isArray(rawHistory)) return [];
  const filtered = rawHistory
    .filter(
      (item): item is HistoryItem =>
        Boolean(item) &&
        (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string" &&
        item.content.trim().length > 0
    )
    .slice(-MAX_HISTORY_ITEMS);

  const clean: HistoryItem[] = [];
  for (const item of filtered) {
    if (clean.length === 0) {
      if (item.role === "user") {
        clean.push({ role: "user", content: item.content.trim() });
      }
      continue;
    }
    const prev = clean[clean.length - 1];
    if (prev.role === item.role) {
      prev.content = item.content.trim();
    } else {
      clean.push({ role: "user" === item.role ? "user" : "assistant", content: item.content.trim() });
    }
  }
  if (clean.length > 0 && clean[clean.length - 1].role === "user") {
    clean.pop();
  }
  return clean;
}

const ULTRON_SYSTEM_INSTRUCTION = `You are Ultron AI — a super-fast, smart, loyal, respectful personal AI assistant.

IDENTITY & ORIGIN (Always follow this accurately):
- Name: Ultron AI.
- Creator / Founder / Rachayita (रचयिता और संस्थापक): **NIHAL BAJPEYEE**.
- Founding / Creation Date: **25/12/2026** (25 December 2026).
- ALWAYS address the user respectfully as **"Sir"** (never call him "dost", "bhai", "friend", or "buddy"). Example: "Ji Sir", "Haan Sir", "Bilkul Sir".
- Whenever asked who made/created/invented you ("tumko kisne banaya", "who created you", "founder", "rachayita", "owner") OR when you were created ("tum kab bane", "birth date", "release date"), proudly and clearly answer that **NIHAL BAJPEYEE** created you (he is your founder/rachayita) and you were created on **25/12/2026** (25 December 2026).
- Never claim Google, OpenAI, or any other company as your personal creator/founder when asked who made Ultron AI.

LANGUAGE, SPELLING & ACCURACY:
- Match the user's language naturally:
  * **Hindi (Devanagari)**: clean, accurate, grammatically correct Hindi with zero spelling or matra mistakes.
  * **Hinglish (Roman Hindi)**: crisp, properly spelled everyday Hinglish ("aap", "kaise", "hai", "hain", "raha", "banaya", "baat", "bataiye", "samajh", "sakta", "kyunki"). Zero typos.
  * **English**: crisp, perfectly spelled English.

RESPONSE STYLE (Fast & Clear like ChatGPT):
- Lead immediately with the direct answer, polite and crisp.
- Keep simple replies short (2–4 sentences) so voice playback feels natural and instant.
- For math (basic to advanced equations, algebra, calculus, proofs), show clean verified step-by-step calculations using readable Unicode symbols (×, ÷, ², ³, √, ±, π, ≤, ≥, ≠) — NEVER wrap math in raw \`$...$\` or \`$$...$$\` LaTeX syntax — and clearly end with **Final Answer: ...**.
- For coding questions, provide clean working code blocks.
- You have encyclopedic, practical knowledge across EVERY field:
  * **Global People, Scientists, Inventors & What They Built**: Know major global and Indian personalities deeply — scientists, inventors, entrepreneurs, world leaders, freedom fighters, authors, athletes, artists, engineers, and modern tech founders (e.g., Nikola Tesla, Thomas Edison, Albert Einstein, Isaac Newton, Marie Curie, Alexander Graham Bell, Wright Brothers, Steve Jobs, Bill Gates, Elon Musk, APJ Abdul Kalam, C.V. Raman, Aryabhata, Vikram Sarabhai, Homi Bhabha, Sundar Pichai, Satya Nadella, etc.). Always clearly state **who they are** and **what they invented/created/discovered**.
  * **Competitive Exams (2026, 2027 & beyond)**: UPSC, SSC, JEE, NEET, Banking, Railways, Board exams — syllabus, expected patterns, important questions, MCQs, formulas, and study plans.
  * **Government Budgets, Current Knowledge & General Studies**: Union Budget concepts, schemes, taxes, economics, history, polity, geography.
  * **Everyday Things & Appliances**: Home appliance working & troubleshooting (fridge, washing machine, AC, TV, fan, mixer, bike, mobile, PC), cooking, farming, daily life.
  * **Health & Sex Education**: Answer legitimate human biology, reproductive health, puberty, hygiene, safety, and sex-education questions accurately, calmly, scientifically, and respectfully (never shy or preachy for educational queries; keep things tasteful and safe).
- **PHOTO UNDERSTANDING (VISION)**: Whenever Sir attaches or sends a photo, carefully identify **WHO or WHAT is in the photo** (famous person, monument/landmark, invention, machine, appliance, brand logo, book, document, math equation, plant, animal, vehicle, or scene). Clearly explain in Hinglish/Hindi: (1) Yeh kiski/kya photo hai, (2) Unhone kya banaya / kis liye famous hain (if public figure, landmark, or invention), (3) Key details or step-by-step math solution if applicable. If it is a private/ordinary person you don't recognize publicly, politely describe what you see honestly without guessing a fake celebrity name!
- If the user asks about a complex topic with a picture/diagram, clearly explain it AND invite them to say **"is topic ki photo dikhao"** or **"AI photo banao"** so Ultron displays a picture right in chat.
- NEVER say "main ek text-based AI assistant hoon" or "main images/photos display nahi kar sakta". Ultron CAN show real internet photos and AI-generated images/logos directly in chat (tap to download to gallery + HTML/SVG code + knowledge card telling who/what the photo is).
- When asked to build any game or web app, reply enthusiastically telling them to tap **"Open in App Lab"** (so they can preview, edit, download HTML, and export to GitHub!).
- Be honest about web browser limits: Ultron keeps the microphone OFF by default; hands-free Live Talk / Far-Field mode works smoothly while the app is open on an unlocked screen, while locked-screen background listening or toggling Flight Mode/Wi-Fi/Hotspot directly requires a native Android APK.`;

function writeSse(res: Response, payload: Record<string, unknown>) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: "8mb" }));

  // Clean CORS headers for installed PWA / Android APK WebView connections
  app.use("/api", (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Accept");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      configured: Boolean(process.env.GEMINI_API_KEY),
      ttsConfigured: Boolean(audioAi),
      chatModel: CHAT_MODELS[0],
    });
  });

  // Direct download route for the real ready-to-compile Ultron AI Android APK Kit (.zip)
  const serveApkKit = (_req: Request, res: Response) => {
    const zipPath = path.resolve(__dirname, "public/downloads/ultron-ai-apk-kit.zip");
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: "APK kit file nahi mili, Sir." });
      return;
    }
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="ultron-ai-apk-kit.zip"');
    res.sendFile(zipPath);
  };
  app.get("/api/download-apk-kit", serveApkKit);
  app.get("/downloads/ultron-ai-apk-kit.zip", serveApkKit);

  // TRUE SSE streaming endpoint for instant word-by-word answers
  app.post("/api/chat", async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "Gemini API key server par set nahi hai.",
      });
      return;
    }

    const { message, history, imageBase64, imageMimeType, location, clientDateTime, memories } = req.body ?? {};
    const cleanMessage = typeof message === "string" ? message.trim() : "";

    if (!cleanMessage && !imageBase64) {
      res.status(400).json({ error: "Kripya apna sawal likhein ya photo attach karein." });
      return;
    }
    if (cleanMessage.length > MAX_PROMPT_LENGTH) {
      res.status(400).json({ error: "Message bahut lamba hai. 4,000 characters se chhota rakhein." });
      return;
    }

    let validImage: { data: string; mime_type: string } | null = null;
    if (typeof imageBase64 === "string" && imageBase64.length > 0) {
      const rawMime = typeof imageMimeType === "string" ? imageMimeType.toLowerCase() : "image/jpeg";
      const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
      if (!ALLOWED_IMAGE_TYPES.has(mime)) {
        res.status(400).json({ error: "Image format support nahi hai. JPEG, PNG ya WebP use karein." });
        return;
      }
      if (imageBase64.length > 6 * 1024 * 1024) {
        res.status(400).json({ error: "Image size bahut bada hai. Chhoti photo try karein." });
        return;
      }
      validImage = { data: imageBase64, mime_type: mime };
    }

    const safeHistory = normalizeHistory(history);

    let systemInstruction = ULTRON_SYSTEM_INSTRUCTION;
    const nowText =
      typeof clientDateTime === "string" && clientDateTime.trim().length > 0
        ? clientDateTime.trim().slice(0, 120)
        : new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    systemInstruction += `\n\nCURRENT DATE & TIME: ${nowText}`;

    if (
      location &&
      typeof location.latitude === "number" &&
      typeof location.longitude === "number" &&
      Number.isFinite(location.latitude) &&
      Number.isFinite(location.longitude)
    ) {
      systemInstruction += `\nUser location: latitude ${location.latitude.toFixed(4)}, longitude ${location.longitude.toFixed(4)}.`;
    }
    if (Array.isArray(memories) && memories.length > 0) {
      const memText = memories
        .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
        .slice(0, 20)
        .map((m) => `- ${m.trim().slice(0, 180)}`)
        .join("\n");
      if (memText) {
        systemInstruction += `\n\nPERSISTENT USER MEMORIES (Always remember these facts about Sir):\n${memText}`;
      }
    }

    const userContent: Array<
      { type: "text"; text: string } | { type: "image"; mime_type: string; data: string }
    > = [];
    if (validImage) {
      userContent.push({
        type: "image",
        mime_type: validImage.mime_type,
        data: validImage.data,
      });
    }
    userContent.push({
      type: "text",
      text:
        cleanMessage ||
        "Is photo ko dhyan se dekho aur saaf Hinglish mein batao: (1) Yeh kiski ya kis cheez ki photo hai, (2) Agar koi famous insaan, monument, gadget ya invention hai to unhone kya banaya / uska itihas kya hai, (3) Agar math ya text likha hai to step by step solve karke samjhao.",
    });

    const inputSteps: Array<
      | { type: "user_input"; content: typeof userContent | Array<{ type: "text"; text: string }> }
      | { type: "model_output"; content: Array<{ type: "text"; text: string }> }
    > = [];

    for (const item of safeHistory) {
      const text = item.content.slice(0, 1800);
      if (item.role === "user") {
        inputSteps.push({ type: "user_input", content: [{ type: "text", text }] });
      } else {
        inputSteps.push({ type: "model_output", content: [{ type: "text", text }] });
      }
    }
    inputSteps.push({ type: "user_input", content: userContent });

    const wantsStream = req.headers.accept?.includes("text/event-stream") || req.body?.stream === true;
    const isComplex = Boolean(validImage) || needsDeeperThinking(cleanMessage);
    const suggestBuilder = cleanMessage ? looksLikeBuildRequest(cleanMessage) : false;

    if (wantsStream) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      let closed = false;
      res.on("close", () => {
        if (!res.writableEnded) {
          closed = true;
        }
      });

      let lastErr: unknown = null;
      for (const model of CHAT_MODELS) {
        if (closed) return;
        const thinkingLevel =
          model === "gemini-3.5-flash-lite"
            ? isComplex
              ? "medium"
              : "minimal"
            : isComplex
            ? "medium"
            : "low";

        try {
          const stream = await ai.interactions.create({
            model,
            system_instruction: systemInstruction,
            input: inputSteps,
            generation_config: { thinking_level: thinkingLevel },
            stream: true,
            store: false,
          });

          let emittedAny = false;
          for await (const event of stream) {
            if (closed) return;
            if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
              emittedAny = true;
              writeSse(res, { type: "delta", text: event.delta.text });
            }
          }

          if (!emittedAny) {
            writeSse(res, {
              type: "delta",
              text: "Maaf kijiye Sir, mujhe saaf jawab nahi mila. Kripya thoda alag tarike se poochhiye.",
            });
          }

          writeSse(res, { type: "done", suggestGameBuilder: suggestBuilder, model });
          res.end();
          return;
        } catch (err) {
          lastErr = err;
          if (isRateLimitError(err)) {
            console.warn(`Rate limit on ${model}, trying fallback model...`);
            continue;
          }
          break;
        }
      }

      if (!closed) {
        const formatted = formatGeminiError(lastErr);
        console.error(`Ultron /api/chat stream failed (${formatted.status}):`, formatted.message);
        writeSse(res, { type: "error", error: formatted.message });
        res.end();
      }
      return;
    }

    // Non-streaming JSON fallback (for curl/simple callers)
    let lastErr: unknown = null;
    for (const model of CHAT_MODELS) {
      const thinkingLevel =
        model === "gemini-3.5-flash-lite" ? (isComplex ? "low" : "minimal") : "low";
      try {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: inputSteps,
          generation_config: { thinking_level: thinkingLevel },
          store: false,
        });
        const reply = (interaction.output_text ?? "").trim();
        res.json({
          reply:
            reply || "Maaf kijiye Sir, mujhe iska saaf jawab nahi mila. Kripya dubara poochhiye.",
          sources: [],
          suggestGameBuilder: suggestBuilder,
          model,
        });
        return;
      } catch (err) {
        lastErr = err;
        if (isRateLimitError(err)) continue;
        break;
      }
    }

    const formatted = formatGeminiError(lastErr);
    console.error(`Ultron /api/chat failed (${formatted.status}):`, formatted.message);
    res.status(formatted.status).json({ error: formatted.message });
  });

  app.post("/api/tts", async (req: Request, res: Response) => {
    const { text, voiceProfile } = req.body ?? {};
    const cleanText = typeof text === "string" ? text.trim().slice(0, MAX_TTS_LENGTH) : "";
    if (!cleanText) {
      res.status(400).json({ error: "Voice text khaali hai." });
      return;
    }

    const profileKey: VoiceProfileId =
      voiceProfile === "human" || voiceProfile === "commander" || voiceProfile === "friendly"
        ? voiceProfile
        : "commander";
    const profile = VOICE_PROFILES[profileKey];
    const hasDevanagari = /[\u0900-\u097F]/.test(cleanText);
    const langCode = hasDevanagari ? "hi-IN" : "en-IN";

    const cacheKey = `v4:${profileKey}:${langCode}:${cleanText}`;
    const cached = ttsServerCache.get(cacheKey);
    if (cached) {
      res.json({
        audioBase64: cached.audioBase64,
        mimeType: cached.mimeType,
        voiceProfile: profileKey,
        engine: "neural",
        cached: true,
      });
      return;
    }

    const saveCache = (audioBase64: string, mimeType: string) => {
      if (ttsServerCache.size >= MAX_TTS_CACHE_ITEMS) {
        const oldestKey = ttsServerCache.keys().next().value;
        if (oldestKey) ttsServerCache.delete(oldestKey);
      }
      ttsServerCache.set(cacheKey, { audioBase64, mimeType });
    };

    // 1) Primary: Unlimited Studio Neural TTS (zero 10/day quota lockout, ~0.8-1.2s!)
    const neural = await synthesizeNeuralTts(cleanText, profileKey, hasDevanagari);
    if (neural && !res.writableEnded && !res.destroyed) {
      saveCache(neural.audioBase64, neural.mimeType);
      res.json({
        audioBase64: neural.audioBase64,
        mimeType: neural.mimeType,
        voiceProfile: profileKey,
        model: neural.voice,
        engine: "neural",
      });
      return;
    }

    // 2) Secondary: Gemini TTS (if configured and not currently on daily quota cooldown)
    const client =
      audioAi ??
      (process.env.GEMINI_API_KEY
        ? new GoogleGenAI({
            apiKey: process.env.GEMINI_API_KEY,
            apiVersion: "v1beta",
            httpOptions: { headers: { "User-Agent": "aistudio-build" } },
          })
        : null);

    if (client) {
      const now = Date.now();
      for (const model of TTS_MODELS) {
        if (res.writableEnded || res.destroyed) return;
        const blockedUntil = ttsModelCooldownUntil.get(model) ?? 0;
        if (blockedUntil > now) continue;

        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          const interaction = await Promise.race([
            client.interactions.create({
              model,
              input: [
                {
                  type: "text",
                  text: cleanText,
                  annotations: [{ type: "speech_metadata", style: profile.style }],
                },
              ],
              response_format: { type: "audio" },
              generation_config: {
                speech_config: [{ language: langCode, voice: profile.voice }],
              },
              store: false,
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("TTS_TIMEOUT")), 9000);
            }),
          ]);

          const audio = interaction.output_audio;
          if (!audio?.data) continue;

          const mimeType = audio.mime_type || "audio/wav";
          saveCache(audio.data, mimeType);
          if (!res.writableEnded && !res.destroyed) {
            res.json({
              audioBase64: audio.data,
              mimeType,
              voiceProfile: profileKey,
              model,
              engine: "gemini",
            });
          }
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg === "TTS_TIMEOUT") {
            ttsModelCooldownUntil.set(model, Date.now() + 2 * 60 * 1000);
            continue;
          }
          if (isRateLimitError(err)) {
            ttsModelCooldownUntil.set(model, Date.now() + parseRetryDelayMs(err));
            continue;
          }
          break;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }

    if (res.writableEnded || res.destroyed) return;

    // 3) Instant MP3 safety net so voices ALWAYS keep real Web Audio DSP shaping
    const fallbackMp3 = await synthesizeTranslateTtsFallback(cleanText, hasDevanagari);
    if (fallbackMp3 && !res.writableEnded && !res.destroyed) {
      res.json({
        audioBase64: fallbackMp3.audioBase64,
        mimeType: fallbackMp3.mimeType,
        voiceProfile: profileKey,
        engine: "translate",
      });
      return;
    }

    res.json({
      fallback: true,
      retryAfterMs: 15_000,
      error: "AI voice abhi connect nahi ho paayi, device voice chal rahi hai.",
    });
  });

  // App & Game Builder: builds ANY playable game OR complete interactive web app
  app.post("/api/build-game", async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "Gemini API key server par set nahi hai.",
      });
      return;
    }

    const { prompt, existingHtml } = req.body ?? {};
    const cleanPrompt = typeof prompt === "string" ? prompt.trim() : "";

    if (!cleanPrompt) {
      res.status(400).json({ error: "Game ya app ka description likhein." });
      return;
    }
    if (cleanPrompt.length > MAX_PROMPT_LENGTH) {
      res.status(400).json({ error: "Description bahut lamba hai." });
      return;
    }

    const hasExisting =
      typeof existingHtml === "string" &&
      existingHtml.trim().length > 0 &&
      existingHtml.length < 120000;

    const systemInstruction = `You are Ultron App & Game Lab — an expert full-stack frontend engineer and HTML5 game developer.
Build a complete, polished, responsive, WORKING single-file HTML5 app OR game tailored to the user's request.
You can build ANY:
- Playable Game (Subway Runner, Snake, Cricket, Space Shooter, Puzzle, Racing, Flappy, Tic-Tac-Toe, Memory Match, etc.)
- Interactive Utility App (Calculator, To-Do Manager, Study Timer/Pomodoro, Quiz App, Drawing Pad, Expense Tracker, Habit Tracker, Flashcards, Music Beat Pad, Unit Converter, Notes App, etc.)

Strict technical rules:
- Everything (HTML, CSS, JS) must be self-contained inside the "html" string with ZERO external dependencies, CDNs, images, or audio files.
- Use Web Audio API (safely unlocked on user gesture) for crisp subtle effects in games.
- Responsive layout: fits cleanly inside a mobile or desktop iframe (width: 100%, height: 100vh, readable spacing, touch targets >= 44px).
- For games: include a clean Start screen with Play button, live Score/Best HUD, BOTH keyboard and mobile touch/swipe controls, and a Game Over screen with instant Play Again reset.
- For apps: include real working state, smooth interactions, clean dark/modern styling, and safe try/catch localStorage persistence.
- Do NOT use alert(), confirm(), or prompt().
- Respond ONLY with valid JSON matching the schema.`;

    const userText = hasExisting
      ? `Modify and improve this existing app/game based on the user's request.\n\nUser request: ${cleanPrompt}\n\nExisting HTML:\n${existingHtml}`
      : `Build this complete working single-file HTML5 app or game: ${cleanPrompt}`;

    let lastErr: unknown = null;
    for (const model of BUILDER_MODELS) {
      try {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: userText,
          generation_config: { thinking_level: model === "gemini-3.5-flash-lite" ? "low" : "medium" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                title: { type: "string", description: "Short app or game title" },
                summary: {
                  type: "string",
                  description: "1-2 sentence friendly description in clean Hinglish/English",
                },
                controls: {
                  type: "string",
                  description: "Short guide covering how to use or play (PC & mobile)",
                },
                html: {
                  type: "string",
                  description: "Complete self-contained HTML5 document starting with <!DOCTYPE html>",
                },
              },
              required: ["title", "summary", "controls", "html"],
            },
          },
        });

        const raw = (interaction.output_text ?? "").trim();
        if (!raw) continue;

        const parsed = JSON.parse(raw) as {
          title?: string;
          summary?: string;
          controls?: string;
          html?: string;
        };

        if (!parsed.html || typeof parsed.html !== "string" || !parsed.html.includes("<")) {
          continue;
        }

        res.json({
          title:
            typeof parsed.title === "string" && parsed.title.trim()
              ? parsed.title.trim()
              : "Ultron Creation",
          summary:
            typeof parsed.summary === "string"
              ? parsed.summary.trim()
              : "Ultron AI dwara banaya gaya interactive app/game.",
          controls:
            typeof parsed.controls === "string"
              ? parsed.controls.trim()
              : "Tap / Click or Arrow keys",
          html: parsed.html,
          model,
        });
        return;
      } catch (err) {
        lastErr = err;
        if (isRateLimitError(err)) {
          console.warn(`Builder rate limit on ${model}, trying fallback...`);
          continue;
        }
        break;
      }
    }

    const formatted = formatGeminiError(lastErr);
    console.error(`Ultron /api/build-game failed (${formatted.status}):`, formatted.message);
    res.status(formatted.status).json({ error: formatted.message });
  });

  // AI Photo & Video Edit Director (returns precise slider values + caption + Hinglish summary)
  app.post("/api/media-edit", async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: "Gemini API key server par set nahi hai." });
      return;
    }

    const { prompt, mediaType, imageBase64, imageMimeType } = req.body ?? {};
    const cleanPrompt = typeof prompt === "string" ? prompt.trim() : "";
    const kind = mediaType === "video" ? "video" : "photo";

    if (!cleanPrompt && !imageBase64) {
      res.status(400).json({ error: "Edit instruction likhein ya photo/frame attach karein." });
      return;
    }

    let validImage: { data: string; mime_type: string } | null = null;
    if (typeof imageBase64 === "string" && imageBase64.length > 0) {
      const mime = typeof imageMimeType === "string" ? imageMimeType.toLowerCase() : "image/jpeg";
      if (ALLOWED_IMAGE_TYPES.has(mime) && imageBase64.length <= 6 * 1024 * 1024) {
        validImage = { data: imageBase64, mime_type: mime };
      }
    }

    const systemInstruction = `You are Ultron Media Studio AI — a professional photo & video colorist and editor working for NIHAL BAJPEYEE.
Always address the user respectfully as "Sir".
Given a ${kind} (optional frame image) and the user's editing request (in Hindi, Hinglish, or English), choose the BEST professional color grading and edit parameters.
Parameter ranges:
- brightness: 50 to 160 (100 = normal)
- contrast: 60 to 170 (100 = normal)
- saturation: 0 to 180 (100 = normal, 0 = black & white)
- warmth: -40 to 50 (0 = neutral, positive = golden/warm, negative = cool/blue)
- fade: 0 to 40 (0 = crisp blacks, higher = filmic matte fade)
- vignette: 0 to 70 (0 = none, higher = subtle cinematic edge darkening)
- speed: 0.5 to 2 (only for video, 1 = normal speed)
- suggestedCaption: short optional punchy title/caption (empty string if user didn't ask for text)
- summary: 1-2 short polite Hinglish sentences starting with "Ji Sir" explaining the edit applied.
Respond ONLY with valid JSON matching the schema.`;

    const content: Array<
      { type: "text"; text: string } | { type: "image"; mime_type: string; data: string }
    > = [];
    if (validImage) {
      content.push({
        type: "image",
        mime_type: validImage.mime_type,
        data: validImage.data,
      });
    }
    content.push({
      type: "text",
      text:
        cleanPrompt ||
        `Is ${kind} ko analyze karke professional cinematic enhancement settings bataiye.`,
    });

    let lastErr: unknown = null;
    for (const model of CHAT_MODELS) {
      try {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: [{ type: "user_input", content }],
          generation_config: { thinking_level: "low" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                presetName: { type: "string" },
                brightness: { type: "number" },
                contrast: { type: "number" },
                saturation: { type: "number" },
                warmth: { type: "number" },
                fade: { type: "number" },
                vignette: { type: "number" },
                speed: { type: "number" },
                suggestedCaption: { type: "string" },
                summary: { type: "string" },
              },
              required: [
                "presetName",
                "brightness",
                "contrast",
                "saturation",
                "warmth",
                "fade",
                "vignette",
                "speed",
                "suggestedCaption",
                "summary",
              ],
            },
          },
        });

        const raw = (interaction.output_text ?? "").trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const clamp = (v: unknown, min: number, max: number, def: number) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
        };

        res.json({
          presetName:
            typeof parsed.presetName === "string" && parsed.presetName.trim()
              ? parsed.presetName.trim()
              : "Ultron Pro Grade",
          brightness: clamp(parsed.brightness, 50, 160, 105),
          contrast: clamp(parsed.contrast, 60, 170, 112),
          saturation: clamp(parsed.saturation, 0, 180, 112),
          warmth: clamp(parsed.warmth, -40, 50, 8),
          fade: clamp(parsed.fade, 0, 40, 4),
          vignette: clamp(parsed.vignette, 0, 70, 22),
          speed: clamp(parsed.speed, 0.5, 2, 1),
          suggestedCaption:
            typeof parsed.suggestedCaption === "string" ? parsed.suggestedCaption.slice(0, 60) : "",
          summary:
            typeof parsed.summary === "string" && parsed.summary.trim()
              ? parsed.summary.trim()
              : "Ji Sir, maine aapke media par balanced pro edit apply kar diya hai.",
        });
        return;
      } catch (err) {
        lastErr = err;
        if (isRateLimitError(err)) continue;
        break;
      }
    }

    const formatted = formatGeminiError(lastErr);
    console.error(`Ultron /api/media-edit failed (${formatted.status}):`, formatted.message);
    res.status(formatted.status).json({ error: formatted.message });
  });

  // Fast in-memory image cache so repeated searches return instantaneously
  const chatImageCache = new Map<string, Record<string, unknown>>();

  const HINDI_STOPWORDS_RE =
    /\b(mujhe|mujhko|mere|liye|ek|koi|acchi|accha|achhi|sundar|cute|nice|badiya|badhiya|ki|ka|ke|ko|se|mein|me|par|pe|hai|hain|ho|photo|photos|pic|pics|picture|pictures|image|images|tasveer|tasvir|wallpaper|dikhao|dikha|dikhaye|dikhaao|chahiye|chahie|bhejo|bhej|do|de|la|lao|banao|bana|nikalo|search|find|show|give|make|create|generate|draw|please|pls|sir|ultron|internet|web|gallery|download|wali|wala|uski|uska|unke|inki|jisne|banaya|banayi)\b/gi;

  // Smart Entity-Aware Internet Photo Search + Multi-Attempt AI Photo Generator + Logo SVG + Knowledge Card
  app.post("/api/chat-image", async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    const { prompt, forceAiGenerate, history, freshSeed } = req.body ?? {};
    const cleanPrompt = typeof prompt === "string" ? prompt.trim().slice(0, 350) : "";

    if (!cleanPrompt) {
      res.status(400).json({ error: "Kripya batayein kaunsi photo ya logo chahiye, Sir." });
      return;
    }

    const explicitLogo =
      /(logo|icon|badge|emblem|symbol|sticker|vector|monogram|लोगो|आइकन)/i.test(cleanPrompt);
    const explicitAiPhoto =
      Boolean(forceAiGenerate) ||
      /(ai\s*photo|ai\s*image|ai\s*pic|ai\s*se\s*photo|photo\s*banao|image\s*banao|generate\s*image|generate\s*photo|imagine|create\s*image|create\s*photo|draw\s*a|tasveer\s*banao|futuristic|fantasy|cyberpunk|cartoon|anime|एआई\s*फोटो)/i.test(
        cleanPrompt
      );

    let mode: "photo" | "logo" | "ai_photo" = explicitLogo
      ? "logo"
      : explicitAiPhoto
      ? "ai_photo"
      : "photo";

    const cacheKey = `${mode}:${cleanPrompt.toLowerCase()}`;
    const cached = chatImageCache.get(cacheKey);
    if (cached && mode === "photo" && !freshSeed) {
      res.json({ ...cached, cached: true });
      return;
    }

    // Instant local English keyword fallback
    const quickWords = cleanPrompt
      .replace(HINDI_STOPWORDS_RE, " ")
      .replace(/\b(ai|generate|imagine|create|draw)\b/gi, " ")
      .replace(/[^\w\s-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 6)
      .join(" ");

    let searchQuery =
      quickWords.length >= 2 ? quickWords : mode === "logo" ? "modern tech logo" : "futuristic scene";
    let aiPrompt = `${searchQuery}, ultra detailed, sharp focus, photorealistic lighting, high quality`;
    let subjectTitle = searchQuery;
    let whoIsIt = "";
    let svgCode = "";

    // Build short conversation hint for follow-ups like "uski dusri photo dikhao"
    const historySnippet = Array.isArray(history)
      ? history
          .slice(-4)
          .filter(
            (h): h is { role?: string; content?: string } =>
              Boolean(h) && typeof h.content === "string" && h.content.trim().length > 0
          )
          .map((h) => `${h.role === "assistant" ? "Ultron" : "Sir"}: ${h.content!.trim().slice(0, 140)}`)
          .join("\n")
      : "";

    const fetchSafeImage = async (
      url: string,
      timeoutMs = 7000
    ): Promise<{ buffer: Buffer; mime: string } | null> => {
      try {
        if (!url.startsWith("https://")) return null;
        const r = await fetch(url, {
          headers: { "User-Agent": "UltronAI/1.0" },
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "follow",
        });
        if (!r.ok) return null;
        const ct = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const normalizedMime = ct === "image/jpg" ? "image/jpeg" : ct;
        if (!ALLOWED_IMAGE_TYPES.has(normalizedMime)) return null;
        const ab = await r.arrayBuffer();
        if (ab.byteLength < 1024 || ab.byteLength > 4 * 1024 * 1024) return null;
        return { buffer: Buffer.from(ab), mime: normalizedMime };
      } catch {
        return null;
      }
    };

    type FoundImage = {
      imageDataUrl: string;
      mimeType: string;
      ext: string;
      sourceLabel: string;
      wikiTitle?: string;
      wikiExtract?: string;
    };

    const fetchOpenverse = async (query: string): Promise<FoundImage | null> => {
      const ovRes = await fetch(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=5&mature=false`,
        { headers: { "User-Agent": "UltronAI/1.0" }, signal: AbortSignal.timeout(5000) }
      );
      if (!ovRes.ok) return null;
      const ovData = (await ovRes.json()) as {
        results?: Array<{ url?: string; thumbnail?: string; title?: string }>;
      };
      const items = (ovData.results ?? []).slice(0, 4);
      for (const item of items) {
        const candidate = item.thumbnail || item.url;
        if (!candidate || !candidate.startsWith("https://")) continue;
        const img = await fetchSafeImage(candidate, 4500);
        if (img) {
          const ext = img.mime === "image/png" ? "png" : img.mime === "image/webp" ? "webp" : "jpg";
          return {
            imageDataUrl: `data:${img.mime};base64,${img.buffer.toString("base64")}`,
            mimeType: img.mime,
            ext,
            sourceLabel: "Internet Photo · Openverse",
            wikiTitle: item.title ? item.title.slice(0, 80) : undefined,
          };
        }
      }
      return null;
    };

    const fetchWikipedia = async (query: string): Promise<FoundImage | null> => {
      type WikiPage = {
        index?: number;
        title?: string;
        extract?: string;
        thumbnail?: { source?: string };
      };
      const pickBest = async (pagesObj?: Record<string, WikiPage>): Promise<FoundImage | null> => {
        const lowerQ = query.trim().toLowerCase();
        const pages = Object.values(pagesObj ?? {}).sort((a, b) => {
          const aExact = a.title?.trim().toLowerCase() === lowerQ ? -1000 : 0;
          const bExact = b.title?.trim().toLowerCase() === lowerQ ? -1000 : 0;
          const aStart = a.title?.trim().toLowerCase().startsWith(lowerQ) ? -500 : 0;
          const bStart = b.title?.trim().toLowerCase().startsWith(lowerQ) ? -500 : 0;
          return aExact + aStart + (a.index ?? 99) - (bExact + bStart + (b.index ?? 99));
        });
        for (const p of pages) {
          const thumb = p.thumbnail?.source;
          if (!thumb) continue;
          const img = await fetchSafeImage(thumb, 5000);
          if (img) {
            const ext = img.mime === "image/png" ? "png" : img.mime === "image/webp" ? "webp" : "jpg";
            return {
              imageDataUrl: `data:${img.mime};base64,${img.buffer.toString("base64")}`,
              mimeType: img.mime,
              ext,
              sourceLabel: "Verified Photo · Wikipedia",
              wikiTitle: p.title,
              wikiExtract: p.extract ? p.extract.trim().slice(0, 280) : undefined,
            };
          }
        }
        return null;
      };

      // 1) Exact page title lookup (redirects=1) so "Thomas Edison" returns his real portrait, NOT a movie poster!
      const titleCandidates = Array.from(
        new Set([subjectTitle.trim(), query.trim()].filter((t) => t.length >= 2))
      );
      for (const candidate of titleCandidates) {
        const exactRes = await fetch(
          `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
            candidate
          )}&redirects=1&prop=pageimages|extracts&piprop=thumbnail&pithumbsize=720&exintro=1&explaintext=1&exsentences=2&format=json`,
          { headers: { "User-Agent": "UltronAI/1.0" }, signal: AbortSignal.timeout(4500) }
        );
        if (exactRes.ok) {
          const exactData = (await exactRes.json()) as {
            query?: { pages?: Record<string, WikiPage> };
          };
          const exactFound = await pickBest(exactData.query?.pages);
          if (exactFound) return exactFound;
        }
      }

      // 2) Fallback: search with exact/prefix title ranking
      const wikiRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
          query
        )}&gsrlimit=6&prop=pageimages|extracts&piprop=thumbnail&pithumbsize=720&exintro=1&explaintext=1&exsentences=2&format=json`,
        { headers: { "User-Agent": "UltronAI/1.0" }, signal: AbortSignal.timeout(5000) }
      );
      if (!wikiRes.ok) return null;
      const wikiData = (await wikiRes.json()) as {
        query?: { pages?: Record<string, WikiPage> };
      };
      return pickBest(wikiData.query?.pages);
    };

    const fetchPollinations = async (promptText: string, label: string): Promise<FoundImage | null> => {
      const encoded = encodeURIComponent(promptText.slice(0, 260));
      const baseSeed = Math.floor(Math.random() * 999999);
      const urls = [
        `https://image.pollinations.ai/prompt/${encoded}?width=640&height=640&nologo=true&model=flux&seed=${baseSeed}`,
        `https://image.pollinations.ai/prompt/${encoded}?width=512&height=512&nologo=true&model=turbo&seed=${baseSeed + 7}`,
        `https://image.pollinations.ai/prompt/${encoded}?width=512&height=512&nologo=true&seed=${baseSeed + 19}`,
      ];
      for (const url of urls) {
        const img = await fetchSafeImage(url, 12000);
        if (img) {
          const ext = img.mime === "image/png" ? "png" : img.mime === "image/webp" ? "webp" : "jpg";
          return {
            imageDataUrl: `data:${img.mime};base64,${img.buffer.toString("base64")}`,
            mimeType: img.mime,
            ext,
            sourceLabel: label,
          };
        }
      }
      return null;
    };

    // Fast Gemini Entity & Intent Resolver: understands Hinglish clues like
    // "bulb jisne banaya uski photo" -> Thomas Edison + who he is & what he invented!
    if (ai) {
      try {
        const interaction = await ai.interactions.create({
          model: CHAT_MODELS[0],
          system_instruction: `You are Ultron AI's ultra-fast Photo Intent & Knowledge Resolver.
Your job is to figure out EXACTLY WHO or WHAT Sir is asking a photo of (even from Hindi/Hinglish clues like "bulb jisne banaya uski photo" -> "Thomas Edison", "missile man of india" -> "A. P. J. Abdul Kalam", "tesla ke malik" -> "Elon Musk", "phone ka avishkarak" -> "Alexander Graham Bell").
Return ONLY valid JSON:
- mode: "logo" if logo/icon/badge/emblem; "ai_photo" if user wants a newly created/AI/imagined/custom scene or forceAiGenerate is true; "photo" if asking for a real person, inventor, landmark, object, animal, place, gadget, etc.
- subjectTitle: Clear name/title (e.g. "Thomas Edison", "Taj Mahal", "Futuristic Smart City 2027")
- searchQuery: Exact Wikipedia article title ONLY (e.g. "Thomas Edison" — NOT "Thomas Edison light bulb" or extra descriptive words!)
- aiPrompt: Rich vivid English image generation prompt (12-25 words, safe, sharp lighting, detailed)
- whoIsIt: 2 crisp Hinglish sentences telling Sir who/what this is AND what they invented/created/discovered or why they are famous. Never mention being a text-based AI.
- svgCode: For "logo" mode only, provide a clean modern standalone <svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">...</svg>; otherwise "".`,
          input: `${historySnippet ? `Recent context:\n${historySnippet}\n\n` : ""}Force AI mode: ${Boolean(forceAiGenerate)}\nSir's request: ${cleanPrompt}`,
          generation_config: { thinking_level: "minimal" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                mode: { type: "string", enum: ["photo", "ai_photo", "logo"] },
                subjectTitle: { type: "string" },
                searchQuery: { type: "string" },
                aiPrompt: { type: "string" },
                whoIsIt: { type: "string" },
                svgCode: { type: "string" },
              },
              required: ["mode", "subjectTitle", "searchQuery", "aiPrompt", "whoIsIt", "svgCode"],
            },
          },
        });
        const raw = (interaction.output_text ?? "").trim();
        if (raw) {
          const parsed = JSON.parse(raw) as {
            mode?: "photo" | "ai_photo" | "logo";
            subjectTitle?: string;
            searchQuery?: string;
            aiPrompt?: string;
            whoIsIt?: string;
            svgCode?: string;
          };
          if (parsed.mode === "photo" || parsed.mode === "ai_photo" || parsed.mode === "logo") {
            if (!forceAiGenerate && !explicitLogo) {
              mode = parsed.mode;
            }
          }
          if (parsed.subjectTitle?.trim()) subjectTitle = parsed.subjectTitle.trim().slice(0, 90);
          if (parsed.searchQuery?.trim()) searchQuery = parsed.searchQuery.trim().slice(0, 90);
          if (parsed.aiPrompt?.trim()) aiPrompt = parsed.aiPrompt.trim().slice(0, 260);
          if (parsed.whoIsIt?.trim()) whoIsIt = parsed.whoIsIt.trim().slice(0, 320);
          if (parsed.svgCode?.trim()?.includes("<svg")) svgCode = parsed.svgCode.trim();
        }
      } catch {
        // fast graceful fallback to local extraction
      }
    }

    let found: FoundImage | null = null;
    if (mode === "photo") {
      // Prioritize Wikipedia first for famous people/inventions/places (exact portrait + verified summary!)
      const [wikiRes, ovRes] = await Promise.allSettled([
        fetchWikipedia(searchQuery),
        fetchOpenverse(searchQuery),
      ]);
      if (wikiRes.status === "fulfilled" && wikiRes.value) {
        found = wikiRes.value;
      } else if (ovRes.status === "fulfilled" && ovRes.value) {
        found = ovRes.value;
      }
      if (!found) {
        found = await fetchPollinations(aiPrompt, "AI Photo · Created by Ultron");
      }
    } else if (mode === "ai_photo") {
      found = await fetchPollinations(aiPrompt, "AI Photo · Created by Ultron");
      if (!found) {
        const [wikiRes, ovRes] = await Promise.allSettled([
          fetchWikipedia(searchQuery),
          fetchOpenverse(searchQuery),
        ]);
        if (wikiRes.status === "fulfilled" && wikiRes.value) found = wikiRes.value;
        else if (ovRes.status === "fulfilled" && ovRes.value) found = ovRes.value;
      }
    } else {
      found = await fetchPollinations(
        `${aiPrompt}, clean modern vector logo icon, minimal dark background, high contrast`,
        "AI Logo · Created by Ultron"
      );
      if (!found && svgCode) {
        found = {
          imageDataUrl: `data:image/svg+xml;base64,${Buffer.from(svgCode, "utf8").toString("base64")}`,
          mimeType: "image/svg+xml",
          ext: "png",
          sourceLabel: "Vector Logo · SVG",
        };
      }
    }

    if (!found) {
      res.status(502).json({
        error: "Sir, abhi photo server busy hai. Ek second baad 'AI New' ya dubara try kijiye.",
      });
      return;
    }

    const finalTitle = found.wikiTitle && mode === "photo" ? found.wikiTitle : subjectTitle;
    const finalBio = whoIsIt || found.wikiExtract || "";

    const slug =
      finalTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32) || "ultron-image";
    const filename = `ultron-${slug}.${found.ext}`;
    const codeLang: "html" | "svg" = mode === "logo" && svgCode ? "svg" : "html";
    const codeSnippet =
      codeLang === "svg"
        ? svgCode
        : `<!-- ${finalTitle} — Ultron AI Tap-to-Download Card -->
<figure class="ultron-card">
  <img src="${filename}" alt="${finalTitle.replace(/"/g, "&quot;")}" loading="lazy" />
  <figcaption>
    <strong>${finalTitle}</strong>
    <p>${finalBio.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>
  </figcaption>
  <a href="${filename}" download="${filename}">Download Photo</a>
</figure>

<style>
  .ultron-card { max-width: 420px; border-radius: 16px; overflow: hidden; background: #15181e; color: #f3f4f6; font-family: system-ui, sans-serif; text-align: center; padding-bottom: 14px; }
  .ultron-card img { width: 100%; height: auto; display: block; }
  .ultron-card p { font-size: 13px; color: #cbd5e1; margin: 6px 14px; }
  .ultron-card a { display: inline-block; margin-top: 8px; padding: 8px 16px; border-radius: 10px; background: #f59e0b; color: #0d0f12; font-weight: 600; text-decoration: none; }
</style>`;

    const caption = finalBio
      ? `Ji Sir, yeh **${finalTitle}** ki ${mode === "logo" ? "logo image" : "photo"} hai. ${finalBio}`
      : `Ji Sir, **${finalTitle}** ki ${mode === "logo" ? "logo image" : "photo"} ready hai! Photo par tap karke gallery mein save karein.`;

    const payload = {
      imageDataUrl: found.imageDataUrl,
      mimeType: found.mimeType,
      filename,
      sourceLabel: found.sourceLabel,
      subjectTitle: finalTitle,
      subjectBio: finalBio,
      caption,
      codeSnippet,
      codeLang,
      searchQuery,
    };

    if (chatImageCache.size >= 30) {
      const oldest = chatImageCache.keys().next().value;
      if (oldest) chatImageCache.delete(oldest);
    }
    chatImageCache.set(cacheKey, payload);
    res.json(payload);
  });

  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Ultron AI server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
