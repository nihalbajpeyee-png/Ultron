import type { VoiceProfileId } from "../types";

let audioCtx: AudioContext | null = null;
let currentAudio: HTMLAudioElement | null = null;
let currentSourceNode: AudioBufferSourceNode | null = null;
let currentFxOscillators: OscillatorNode[] = [];
let currentMasterGain: GainNode | null = null;
let currentAbort: AbortController | null = null;
let playbackToken = 0;

const ttsCache = new Map<string, { dataUrl: string; engine: string }>(); // key -> cached clip
let ttsCooldownUntil = 0;
let currentVolume = 0.5; // 50% comfortable default volume
const OUTPUT_HEADROOM = 0.72; // Counteracts Web Audio compressor makeup loudness on phone speakers

export function setSpeechVolume(percent: number) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 50));
  currentVolume = clamped / 100;
  if (currentAudio) {
    currentAudio.volume = currentVolume * OUTPUT_HEADROOM;
  }
  if (currentMasterGain && audioCtx) {
    const target = currentVolume * OUTPUT_HEADROOM;
    try {
      currentMasterGain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.02);
    } catch {
      currentMasterGain.gain.value = target;
    }
  }
}

export function getSpeechVolume(): number {
  return Math.round(currentVolume * 100);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playChime(kind: "wake" | "send" | "alert" | "unlock" = "wake") {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.connect(gain);
  gain.connect(ctx.destination);

  if (kind === "wake") {
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.start(now);
    osc.stop(now + 0.3);
  } else if (kind === "send") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.08);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.start(now);
    osc.stop(now + 0.15);
  } else if (kind === "alert") {
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.setValueAtTime(190, now + 0.12);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.start(now);
    osc.stop(now + 0.32);
  } else {
    osc.type = "sine";
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(960, now + 0.12);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.start(now);
    osc.stop(now + 0.24);
  }
}

export function cleanTextForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " Code block screen par dikh raha hai. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/25\/12\/2026/g, "25 December 2026")
    .replace(/[#*_>~|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 750);
}

function stopWebAudioNodes() {
  for (const osc of currentFxOscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // already stopped
    }
  }
  currentFxOscillators = [];

  if (currentSourceNode) {
    try {
      currentSourceNode.onended = null;
      currentSourceNode.stop();
      currentSourceNode.disconnect();
    } catch {
      // already stopped
    }
    currentSourceNode = null;
  }

  if (currentMasterGain) {
    try {
      currentMasterGain.disconnect();
    } catch {
      // ignore
    }
    currentMasterGain = null;
  }
}

export function stopSpeaking() {
  playbackToken += 1;
  if (currentAbort) {
    currentAbort.abort();
    currentAbort = null;
  }
  stopWebAudioNodes();
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Plays decoded WAV audio through tailored Web Audio studio chains:
 *  - commander ("Ultron Deep AI"): deeper pitch/formant + chest bass + subtle armored chassis resonance
 *  - human ("Natural Human"): pure, warm, unprocessed studio-mic lifelike speech
 *  - friendly ("Robotic AI"): crisp sci-fi android ring modulator + metallic comb filter
 */
async function playWithVoiceFx(
  dataUrl: string,
  voiceProfile: VoiceProfileId,
  engine: string,
  token: number,
  onStart?: () => void,
  onEnd?: () => void
): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    const rawBuf = dataUrlToArrayBuffer(dataUrl);
    const decoded = await ctx.decodeAudioData(rawBuf);
    if (token !== playbackToken) return true;

    stopWebAudioNodes();

    const source = ctx.createBufferSource();
    source.buffer = decoded;

    // Gentle limiter + headroom trim so mobile speakers sound calm and never overly loud
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -8;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = currentVolume * OUTPUT_HEADROOM;

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    const oscillators: OscillatorNode[] = [];

    if (voiceProfile === "commander") {
      // Ultron Movie Deep AI: slightly lowered pitch/formants for massive armored chest resonance
      // MadhurNeural is already pitch-shifted -20Hz server-side; translate fallback needs deeper shift
      source.playbackRate.value = engine === "translate" ? 0.78 : 0.93;

      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = "lowshelf";
      lowShelf.frequency.value = 135;
      lowShelf.gain.value = 5.5;

      const deMud = ctx.createBiquadFilter();
      deMud.type = "peaking";
      deMud.frequency.value = 320;
      deMud.Q.value = 1.2;
      deMud.gain.value = -2.8;

      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2850;
      presence.Q.value = 1.1;
      presence.gain.value = 3.2;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.88;

      source.connect(lowShelf);
      lowShelf.connect(deMud);
      deMud.connect(presence);
      presence.connect(dryGain);
      dryGain.connect(compressor);

      // Subtle armored metallic chamber resonance (17ms comb reflection)
      const metalHp = ctx.createBiquadFilter();
      metalHp.type = "highpass";
      metalHp.frequency.value = 620;

      const metalDelay = ctx.createDelay(0.1);
      metalDelay.delayTime.value = 0.017;

      const metalFeedback = ctx.createGain();
      metalFeedback.gain.value = 0.28;

      const metalWet = ctx.createGain();
      metalWet.gain.value = 0.22;

      presence.connect(metalHp);
      metalHp.connect(metalDelay);
      metalDelay.connect(metalFeedback);
      metalFeedback.connect(metalDelay);
      metalDelay.connect(metalWet);
      metalWet.connect(compressor);

      // Subtle cinematic room depth tail (64ms filtered slapback)
      const roomDelay = ctx.createDelay(0.2);
      roomDelay.delayTime.value = 0.064;
      const roomLp = ctx.createBiquadFilter();
      roomLp.type = "lowpass";
      roomLp.frequency.value = 2200;
      const roomWet = ctx.createGain();
      roomWet.gain.value = 0.12;

      presence.connect(roomDelay);
      roomDelay.connect(roomLp);
      roomLp.connect(roomWet);
      roomWet.connect(compressor);
    } else if (voiceProfile === "friendly") {
      // Anime Cool AI (Gojo-inspired): crisp, silky, confident anime dialogue polish with zero garbling
      source.playbackRate.value = 1.03;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 95;

      const midClear = ctx.createBiquadFilter();
      midClear.type = "peaking";
      midClear.frequency.value = 3100;
      midClear.Q.value = 1.0;
      midClear.gain.value = 2.8;

      const airShelf = ctx.createBiquadFilter();
      airShelf.type = "highshelf";
      airShelf.frequency.value = 6200;
      airShelf.gain.value = 1.8;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.96;

      source.connect(hp);
      hp.connect(midClear);
      midClear.connect(airShelf);
      airShelf.connect(dryGain);
      dryGain.connect(compressor);

      // Subtle cinema anime room sheen (26ms soft reflection — zero metallic distortion!)
      const animeDelay = ctx.createDelay(0.1);
      animeDelay.delayTime.value = 0.026;
      const animeLp = ctx.createBiquadFilter();
      animeLp.type = "lowpass";
      animeLp.frequency.value = 3200;
      const animeWet = ctx.createGain();
      animeWet.gain.value = 0.08;

      airShelf.connect(animeDelay);
      animeDelay.connect(animeLp);
      animeLp.connect(animeWet);
      animeWet.connect(compressor);
    } else {
      // Natural Human (ChatGPT-style warm studio clarity, zero FX)
      source.playbackRate.value = 1.0;

      const gentleHp = ctx.createBiquadFilter();
      gentleHp.type = "highpass";
      gentleHp.frequency.value = 65;

      const softWarmth = ctx.createBiquadFilter();
      softWarmth.type = "lowshelf";
      softWarmth.frequency.value = 190;
      softWarmth.gain.value = 1.2;

      source.connect(gentleHp);
      gentleHp.connect(softWarmth);
      softWarmth.connect(compressor);
    }

    currentSourceNode = source;
    currentFxOscillators = oscillators;
    currentMasterGain = masterGain;

    // Slight tail padding so armored/metallic delay decays naturally before onEnd fires
    const tailMs = voiceProfile === "human" ? 0 : 120;
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      if (currentSourceNode === source) {
        stopWebAudioNodes();
      }
      if (token === playbackToken) {
        onEnd?.();
      }
    };

    source.onended = () => {
      if (tailMs > 0) {
        setTimeout(finish, tailMs);
      } else {
        finish();
      }
    };

    const startTime = ctx.currentTime;
    for (const osc of oscillators) {
      osc.start(startTime);
    }
    source.start(startTime);
    onStart?.();
    return true;
  } catch {
    return false;
  }
}

function fallbackBrowserSpeak(
  text: string,
  voiceProfile: VoiceProfileId,
  token: number,
  onStart?: () => void,
  onEnd?: () => void
) {
  if (token !== playbackToken) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const hasDevanagari = /[\u0900-\u097F]/.test(text);

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    let score = 0;
    if (hasDevanagari && lang.startsWith("hi")) score += 50;
    if (!hasDevanagari && lang === "en-in") score += 45;
    if (!hasDevanagari && lang.startsWith("hi")) score += 35;
    if (!hasDevanagari && lang.startsWith("en")) score += 20;
    if (name.includes("natural") || name.includes("neural") || name.includes("wavenet")) score += 25;
    if (name.includes("google")) score += 20;
    if (name.includes("enhanced") || name.includes("premium")) score += 15;
    if (voiceProfile === "commander" && (name.includes("male") || name.includes("rishi") || name.includes("hemant"))) {
      score += 10;
    }
    return score;
  };

  const preferred = [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];

  if (preferred && scoreVoice(preferred) > 0) {
    utterance.voice = preferred;
    utterance.lang = preferred.lang;
  } else {
    utterance.lang = hasDevanagari ? "hi-IN" : "en-IN";
  }

  if (voiceProfile === "commander") {
    utterance.pitch = 0.82;
    utterance.rate = 0.90;
  } else if (voiceProfile === "friendly") {
    utterance.pitch = 1.12;
    utterance.rate = 1.05;
  } else {
    utterance.pitch = 1.0;
    utterance.rate = 1.0;
  }
  utterance.volume = currentVolume;

  utterance.onstart = () => {
    if (token === playbackToken) onStart?.();
  };
  utterance.onend = () => {
    if (token === playbackToken) onEnd?.();
  };
  utterance.onerror = () => {
    if (token === playbackToken) onEnd?.();
  };
  window.speechSynthesis.speak(utterance);
}

export async function speakText(
  text: string,
  options?: {
    voiceProfile?: VoiceProfileId;
    instant?: boolean;
    onStart?: () => void;
    onEnd?: () => void;
    onLoading?: () => void;
  }
) {
  stopSpeaking();
  const token = playbackToken;
  const voiceProfile: VoiceProfileId = options?.voiceProfile ?? "commander";
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) {
    options?.onEnd?.();
    return;
  }

  // Warm up AudioContext synchronously on user tap so Android/iOS unlock Web Audio FX immediately
  getAudioContext();

  const cacheKey = `v4:${voiceProfile}:${cleaned}`;
  let cached = ttsCache.get(cacheKey);

  if (!cached && (options?.instant || Date.now() < ttsCooldownUntil)) {
    fallbackBrowserSpeak(cleaned, voiceProfile, token, options?.onStart, options?.onEnd);
    return;
  }

  if (!cached) {
    const controller = new AbortController();
    currentAbort = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10500);
    options?.onLoading?.();

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleaned, voiceProfile }),
        signal: controller.signal,
      });

      if (token !== playbackToken || (controller.signal.aborted && !timedOut)) return;

      if (!res.ok) {
        fallbackBrowserSpeak(cleaned, voiceProfile, token, options?.onStart, options?.onEnd);
        return;
      }

      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        engine?: string;
        fallback?: boolean;
        retryAfterMs?: number;
      };
      if (token !== playbackToken) return;

      if (data.fallback || !data.audioBase64) {
        if (data.retryAfterMs && data.retryAfterMs > 0) {
          ttsCooldownUntil = Date.now() + Math.min(data.retryAfterMs, 60 * 1000);
        }
        fallbackBrowserSpeak(cleaned, voiceProfile, token, options?.onStart, options?.onEnd);
        return;
      }

      const dataUrl = `data:${data.mimeType || "audio/mpeg"};base64,${data.audioBase64}`;
      const engine = data.engine || "neural";
      cached = { dataUrl, engine };
      if (ttsCache.size >= 18) {
        const firstKey = ttsCache.keys().next().value;
        if (firstKey) ttsCache.delete(firstKey);
      }
      ttsCache.set(cacheKey, cached);
    } catch (err) {
      if (token !== playbackToken) return;
      if ((err as Error)?.name === "AbortError" && !timedOut) return;
      fallbackBrowserSpeak(cleaned, voiceProfile, token, options?.onStart, options?.onEnd);
      return;
    } finally {
      clearTimeout(timeoutId);
      if (currentAbort === controller) {
        currentAbort = null;
      }
    }
  }

  if (token !== playbackToken || !cached) return;

  // Primary: Studio Web Audio FX engine for cinematic Ultron / pure Human / crisp Robotic voices
  const playedWithFx = await playWithVoiceFx(
    cached.dataUrl,
    voiceProfile,
    cached.engine,
    token,
    options?.onStart,
    options?.onEnd
  );
  if (playedWithFx || token !== playbackToken) return;

  // Safety fallback: HTMLAudioElement if Web Audio decoding isn't supported
  const audio = new Audio(cached.dataUrl);
  audio.volume = currentVolume * OUTPUT_HEADROOM;
  audio.playbackRate =
    voiceProfile === "commander"
      ? cached.engine === "translate"
        ? 0.78
        : 0.93
      : voiceProfile === "friendly"
      ? 1.03
      : 1.0;
  currentAudio = audio;
  audio.onplay = () => {
    if (token === playbackToken) options?.onStart?.();
  };
  audio.onended = () => {
    if (currentAudio === audio) currentAudio = null;
    if (token === playbackToken) options?.onEnd?.();
  };
  audio.onerror = () => {
    if (currentAudio === audio) currentAudio = null;
    fallbackBrowserSpeak(cleaned, voiceProfile, token, options?.onStart, options?.onEnd);
  };

  try {
    await audio.play();
  } catch {
    if (currentAudio === audio) currentAudio = null;
    fallbackBrowserSpeak(cleaned, voiceProfile, token, options?.onStart, options?.onEnd);
  }
}

// Warm up device voices immediately so fallback is always ready
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  try {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => {
      window.speechSynthesis.getVoices();
    };
  } catch {
    // ignore
  }
}
