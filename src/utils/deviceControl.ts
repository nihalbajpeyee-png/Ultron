import type { AlarmItem } from "../types";

export type VoiceCommandAction =
  | { type: "torch"; on: boolean }
  | { type: "volume_set"; percent: number }
  | { type: "volume_delta"; delta: number }
  | { type: "volume_mute"; muted: boolean }
  | { type: "screen_blackout"; on: boolean }
  | { type: "keep_awake"; on: boolean }
  | { type: "battery" }
  | { type: "network" }
  | { type: "fullscreen"; on: boolean }
  | { type: "navigate"; tab: "assistant" | "media" | "games" | "permissions" | "security" }
  | { type: "media_filter"; presetId: string; label: string }
  | { type: "memory_save"; text: string }
  | { type: "memory_list" }
  | { type: "alarm_set"; label: string; triggerAt: number }
  | { type: "alarm_list" }
  | { type: "video_search"; query: string; url: string }
  | { type: "open_camera" }
  | { type: "lock_app" }
  | { type: "stop_speaking" }
  | { type: "os_restricted"; feature: string; hint: string };

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIcsDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(
    d.getUTCHours()
  )}${pad2(d.getUTCMinutes())}00Z`;
}

export function downloadAlarmIcs(alarm: AlarmItem) {
  const start = toIcsDate(alarm.triggerAt);
  const end = toIcsDate(alarm.triggerAt + 10 * 60 * 1000);
  const safeLabel = alarm.label.replace(/[\r\n]+/g, " ");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ultron AI//NIHAL BAJPEYEE//EN",
    "BEGIN:VEVENT",
    `UID:${alarm.id}@ultron-ai`,
    `DTSTAMP:${toIcsDate(Date.now())}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${safeLabel}`,
    "DESCRIPTION:Alarm set via Ultron AI",
    "BEGIN:VALARM",
    "TRIGGER:-PT0M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${safeLabel}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ultron-alarm-${alarm.id}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

let activeTorchStream: MediaStream | null = null;
let torchOnState = false;

export function isTorchActive(): boolean {
  return torchOnState;
}

export async function setTorch(on: boolean): Promise<{ ok: boolean; message: string }> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      message: "Sir, is browser mein Torch supported nahi hai. Android Chrome mein try kijiye.",
    };
  }

  if (!on) {
    if (activeTorchStream) {
      try {
        const track = activeTorchStream.getVideoTracks()[0];
        if (track) {
          await track.applyConstraints({
            advanced: [{ torch: false } as MediaTrackConstraintSet],
          });
        }
      } catch {
        // ignore constraint reset errors
      }
      activeTorchStream.getTracks().forEach((t) => t.stop());
      activeTorchStream = null;
    }
    torchOnState = false;
    return { ok: true, message: "Ji Sir, torch band kar diya hai." };
  }

  try {
    if (!activeTorchStream) {
      activeTorchStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
    }
    const track = activeTorchStream.getVideoTracks()[0];
    if (!track) {
      throw new Error("No video track");
    }
    const capabilities = track.getCapabilities?.() as { torch?: boolean } | undefined;
    if (capabilities && capabilities.torch === false) {
      activeTorchStream.getTracks().forEach((t) => t.stop());
      activeTorchStream = null;
      return {
        ok: false,
        message: "Sir, is device ke camera mein web Torch support nahi mila. Phone ka Quick Settings torch use karein.",
      };
    }

    await track.applyConstraints({
      advanced: [{ torch: true } as MediaTrackConstraintSet],
    });
    torchOnState = true;
    return { ok: true, message: "Ji Sir, torch jala diya hai." };
  } catch (err) {
    if (activeTorchStream) {
      activeTorchStream.getTracks().forEach((t) => t.stop());
      activeTorchStream = null;
    }
    torchOnState = false;
    const name = (err as { name?: string })?.name || "";
    if (name === "NotAllowedError") {
      return {
        ok: false,
        message: "Sir, torch ke liye Camera permission Allow karni hogi.",
      };
    }
    return {
      ok: false,
      message: "Sir, is device ya browser mein web torch toggle supported nahi hai. Android Chrome mein kaam karta hai.",
    };
  }
}

export async function getBatterySummary(): Promise<string> {
  const nav = navigator as unknown as {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (!nav.getBattery) {
    return "Sir, is browser mein battery percentage read karne ki permission nahi hai.";
  }
  try {
    const bat = await nav.getBattery();
    const pct = Math.round(bat.level * 100);
    return bat.charging
      ? `Ji Sir, battery ${pct}% hai aur abhi charging par hai.`
      : `Ji Sir, battery abhi ${pct}% hai.`;
  } catch {
    return "Sir, battery status read nahi ho paaya.";
  }
}

export function getNetworkSummary(): { label: string; detail: string } {
  if (typeof navigator === "undefined" || !navigator.onLine) {
    return { label: "Offline", detail: "Sir, mobile data / Wi-Fi band hai. Net ON kijiye." };
  }
  const conn = (
    navigator as unknown as {
      connection?: { effectiveType?: string; type?: string; downlink?: number };
    }
  ).connection;

  if (!conn) {
    return {
      label: "Online",
      detail: "Ji Sir, internet connected hai aur Ultron mobile data / Wi-Fi se juda hua hai.",
    };
  }

  const eff = (conn.effectiveType || "").toUpperCase();
  const netType = (conn.type || "").toLowerCase();
  const badge =
    netType === "wifi"
      ? "Wi-Fi"
      : eff === "4G" || eff === "3G" || eff === "2G" || eff === "5G"
      ? eff
      : "Online";
  const speedPart =
    typeof conn.downlink === "number" && conn.downlink > 0
      ? ` (~${conn.downlink.toFixed(1)} Mbps)`
      : "";
  return {
    label: badge,
    detail: `Ji Sir, Ultron ${badge}${speedPart} se connected hai aur ready hai.`,
  };
}

export function vibrateFeedback(pattern: number | number[] = 30) {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

export async function setFullscreen(on: boolean): Promise<{ ok: boolean; message: string }> {
  try {
    if (on) {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      return { ok: true, message: "Ji Sir, fullscreen mode ON kar diya hai." };
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    }
    return { ok: true, message: "Ji Sir, fullscreen mode band kar diya hai." };
  } catch {
    return { ok: false, message: "Sir, fullscreen toggle is browser mein block hai." };
  }
}

export function parseVoiceCommand(rawText: string): VoiceCommandAction | null {
  const original = rawText.trim();
  const text = original.toLowerCase();
  if (!text || text.length > 180) return null;

  // 0a. Memory (Yaddash) save / list
  const memSaveMatch = original.match(
    /^(?:yaad\s*rakho|yaad\s*rakhna|remember(?:\s+that)?|note\s*kar\s*lo|save\s*(?:to\s*)?memory|याद\s*रखो|याद\s*रखना)[:\s,-]+(.+)/i
  );
  if (memSaveMatch && memSaveMatch[1].trim().length >= 3) {
    return { type: "memory_save", text: memSaveMatch[1].trim().slice(0, 180) };
  }
  if (
    /(kya\s*yaad\s*hai|memory\s*(?:dikhao|list|show)|mere\s*baare\s*mein\s*kya\s*yaad|क्या\s*याद\s*है|मेमोरी\s*दिखाओ)/i.test(
      text
    )
  ) {
    return { type: "memory_list" };
  }

  // 0b. Alarm & Reminder Scheduler ("parson 7:00 baje ka alarm set karo", "10 minute baad reminder")
  if (/(alarm|reminder|अलार्म|रिमाइंडर)/i.test(text)) {
    if (/(dikhao|list|check|show|kaun|कौन|दिखाओ)/i.test(text) && !/(set|laga|karo|लगा)/i.test(text)) {
      return { type: "alarm_list" };
    }

    const now = new Date();
    const target = new Date(now.getTime());
    let matchedTime = false;

    // Relative minutes/hours: "10 minute baad", "2 ghante baad"
    const relMin = text.match(/(\d{1,3})\s*(?:min|minute|minutes|मिनट)/i);
    const relHr = text.match(/(\d{1,2})\s*(?:ghante|ghanta|hour|hours|hr|घंटे|घंटा)/i);
    if (relMin && /(baad|later|in\s+\d|बाद)/i.test(text)) {
      target.setTime(now.getTime() + Number(relMin[1]) * 60_000);
      matchedTime = true;
    } else if (relHr && /(baad|later|in\s+\d|बाद)/i.test(text)) {
      target.setTime(now.getTime() + Number(relHr[1]) * 3600_000);
      matchedTime = true;
    } else {
      // Relative day: aaj / kal / parso / parson
      let dayOffset = 0;
      if (/(parso|parson|day\s*after\s*tomorrow|परसों|परसो)/i.test(text)) {
        dayOffset = 2;
      } else if (/(kal|tomorrow|कल)/i.test(text)) {
        dayOffset = 1;
      }

      const timeMatch = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)?/i);
      if (timeMatch) {
        let hour = Number(timeMatch[1]);
        const minute = Number(timeMatch[2] || 0);
        const meridiem = (timeMatch[3] || "").toLowerCase();
        const isEvening = /(shaam|sham|raat|evening|night|pm|शाम|रात)/i.test(text);
        const isMorning = /(subah|morning|am|सुबह)/i.test(text);

        if (meridiem === "pm" || (isEvening && hour < 12)) {
          if (hour < 12) hour += 12;
        } else if (meridiem === "am" || (isMorning && hour === 12)) {
          if (hour === 12) hour = 0;
        }

        if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
          target.setDate(now.getDate() + dayOffset);
          target.setHours(hour, minute, 0, 0);
          if (dayOffset === 0 && target.getTime() <= now.getTime()) {
            target.setDate(target.getDate() + 1);
          }
          matchedTime = true;
        }
      }
    }

    if (matchedTime) {
      return {
        type: "alarm_set",
        label: original.slice(0, 70),
        triggerAt: target.getTime(),
      };
    }
  }

  // 0c. Video Search Link ("koi video dikhao", "YouTube video search")
  if (/(video|वीडियो)/i.test(text) && /(dikhao|search|find|chahiye|play|chalao|youtube|दिखाओ|चाहिए)/i.test(text) && !/edit/i.test(text)) {
    const cleanQ = original
      .replace(/\b(mujhe|ek|koi|video|videos|dikhao|search|find|chahiye|play|chalao|internet|se|ki|ka|ke|par|youtube|sir|ultron|वीडियो|दिखाओ)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const query = cleanQ || original;
    return {
      type: "video_search",
      query,
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    };
  }

  // 1. OS-Restricted Hardware Controls (honest response + Quick Settings hint)
  if (/(flight\s*mode|airplane\s*mode|aeroplane\s*mode|फ्लाइट\s*मोड|एरोप्लेन\s*मोड)/i.test(text)) {
    return {
      type: "os_restricted",
      feature: "Flight Mode",
      hint: "Android / iOS security ki wajah se koi bhi browser app Flight Mode seedhe ON/OFF nahi kar sakti. Kripya screen ke upar se Quick Settings panel swipe karke Flight Mode toggle karein.",
    };
  }
  if (/(hot\s*spot|हॉटस्पॉट)/i.test(text) && /(on|off|chalu|band|kholo|start|stop|kar)/i.test(text)) {
    return {
      type: "os_restricted",
      feature: "Hotspot",
      hint: "Browser security ki wajah se Hotspot direct toggle allowed nahi hai. Please upar se Quick Settings neeche karke Hotspot ON/OFF karein.",
    };
  }
  if (/(wi[\s-]?fi|वाई[\s-]?फाई|वाईफाई)/i.test(text) && /(on|off|chalu|band|kholo|start|stop|kar)/i.test(text)) {
    return {
      type: "os_restricted",
      feature: "Wi-Fi",
      hint: "Web app direct phone Wi-Fi radio ON/OFF nahi kar sakti. Kripya Android Quick Settings se Wi-Fi toggle karein — Ultron apne aap usse connect ho jayega.",
    };
  }
  if (/(bluetooth|ब्लूटूथ)/i.test(text) && /(on|off|chalu|band|kholo|kar)/i.test(text)) {
    return {
      type: "os_restricted",
      feature: "Bluetooth",
      hint: "Browser security rules ke karan Bluetooth directly toggle nahi ho sakta. Kripya Quick Settings panel se Bluetooth ON/OFF karein.",
    };
  }
  if (/(mobile\s*data|net\s*band|data\s*off|data\s*on|इंटरनेट\s*बंद|डेटा\s*बंद)/i.test(text)) {
    return {
      type: "os_restricted",
      feature: "Mobile Data",
      hint: "Security ki wajah se web app Mobile Data switch nahi kar sakti. Kripya Quick Settings se data ON/OFF karein.",
    };
  }

  // 2. Torch / Flashlight (REAL via MediaDevices Torch Constraint)
  if (/(torch|flashlight|flash\s*light|टॉर्च|फ्लैशलाइट|लाइट)/i.test(text)) {
    if (/(band|off|close|bujha|stop|बंद|ऑफ)/i.test(text)) {
      return { type: "torch", on: false };
    }
    if (/(jala|on|chalu|open|start|जला|ऑन|चालू)/i.test(text)) {
      return { type: "torch", on: true };
    }
  }

  // 3. Volume / Awaaz Control (REAL for Ultron's voice output)
  const volPercentMatch = text.match(
    /(?:volume|awaaz|awaz|sound|voice|आवाज|आवाज़|वॉल्यूम)\D{0,16}(\d{1,3})\s*(?:%|percent|प्रतिशत)?/i
  );
  if (volPercentMatch) {
    const pct = Math.max(0, Math.min(100, Number(volPercentMatch[1])));
    return { type: "volume_set", percent: pct };
  }
  if (/(\d{1,3})\s*(?:%|percent|प्रतिशत)\s*(?:volume|awaaz|awaz|sound|आवाज|आवाज़|वॉल्यूम)/i.test(text)) {
    const m = text.match(/(\d{1,3})/);
    if (m) {
      const pct = Math.max(0, Math.min(100, Number(m[1])));
      return { type: "volume_set", percent: pct };
    }
  }
  if (/(mute|chup\s*ho|awaaz\s*band|awaz\s*band|silent|चुप|म्यूट)/i.test(text)) {
    return { type: "volume_mute", muted: true };
  }
  if (/(unmute|awaaz\s*kholo|awaz\s*chalu|आवाज\s*खोलो)/i.test(text)) {
    return { type: "volume_mute", muted: false };
  }
  if (/(volume|awaaz|awaz|आवाज|आवाज़|वॉल्यूम)/i.test(text)) {
    if (/(badha|up|zyada|tez|louder|increase|बढ़ा|ज्यादा|तेज)/i.test(text)) {
      return { type: "volume_delta", delta: 20 };
    }
    if (/(kam|down|dheere|slow|lower|decrease|कम|धीरे)/i.test(text)) {
      return { type: "volume_delta", delta: -20 };
    }
  }

  // 4. Screen Blackout / Dim Off Mode & Keep Screen Awake
  if (/(screen|display|स्क्रीन)/i.test(text) && /(band|off|black|dark|सो|बंद|ऑफ)/i.test(text)) {
    return { type: "screen_blackout", on: true };
  }
  if (/(screen|display|स्क्रीन)/i.test(text) && /(jag|awake|on\s*rakh|chalu\s*rakh|जगा|चालू\s*रख)/i.test(text)) {
    return { type: "keep_awake", on: true };
  }
  if (/(screen|display|स्क्रीन)/i.test(text) && /(on|chalu|kholo|ऑन|चालू)/i.test(text)) {
    return { type: "screen_blackout", on: false };
  }

  // 5. Stop speaking
  if (/^(stop|ruk\s*jao|ruko|band\s*karo|chup|रुको|बंद\s*करो)$/i.test(text)) {
    return { type: "stop_speaking" };
  }

  // 6. Battery & Network check
  if (/(battery|बैटरी|charge\s*kitna|चार्ज\s*कितना)/i.test(text)) {
    return { type: "battery" };
  }
  if (/(net\s*status|internet\s*check|network\s*status|data\s*status|नेट\s*चेक)/i.test(text)) {
    return { type: "network" };
  }

  // 7. Fullscreen
  if (/full\s*screen/i.test(text)) {
    if (/(exit|off|band|close)/i.test(text)) return { type: "fullscreen", on: false };
    return { type: "fullscreen", on: true };
  }

  // 8. Voice Photo/Video Filter Commands
  if (/(filter|फ़िल्टर|फिल्टर|effect|इफेक्ट|auto\s*enhance)/i.test(text)) {
    if (/(cinematic|सिनेमैटिक|movie)/i.test(text)) {
      return { type: "media_filter", presetId: "cinematic", label: "Cinematic" };
    }
    if (/(golden|gold|warm|गोल्डन)/i.test(text)) {
      return { type: "media_filter", presetId: "golden", label: "Golden Hour" };
    }
    if (/(black\s*(?:and|&)\s*white|b&w|noir|ब्लैक)/i.test(text)) {
      return { type: "media_filter", presetId: "noir", label: "Noir B&W" };
    }
    if (/(vibrant|bright|sharp|brilliant|वाइब्रेंट)/i.test(text)) {
      return { type: "media_filter", presetId: "vibrant", label: "Vibrant" };
    }
    if (/(cool|blue|matte|कूल)/i.test(text)) {
      return { type: "media_filter", presetId: "cool", label: "Cool Matte" };
    }
    if (/(neon|cyber|नियॉन)/i.test(text)) {
      return { type: "media_filter", presetId: "neon", label: "Neon" };
    }
    if (/(vintage|retro|old|विंटेज)/i.test(text)) {
      return { type: "media_filter", presetId: "vintage", label: "Vintage" };
    }
    if (/(reset|hatao|normal|original|हटाओ)/i.test(text)) {
      return { type: "media_filter", presetId: "original", label: "Original" };
    }
    return { type: "media_filter", presetId: "auto", label: "Auto Pro" };
  }

  // 9. Instant App Navigation & Actions
  if (/(media\s*studio|photo\s*edit|video\s*edit|editor\s*kholo|फोटो\s*एडिट|वीडियो\s*एडिट)/i.test(text)) {
    return { type: "navigate", tab: "media" };
  }
  if (/(app\s*lab|game\s*lab|game\s*studio|lab\s*kholo)/i.test(text)) {
    return { type: "navigate", tab: "games" };
  }
  if (/(permission|परमिशन)/i.test(text) && /(kholo|open|dikhao|setting|tab|खोलो)/i.test(text)) {
    return { type: "navigate", tab: "permissions" };
  }
  if (/(security|pin\s*lock|सिक्योरिटी)/i.test(text) && /(kholo|open|dikhao|setting|tab|खोलो)/i.test(text)) {
    return { type: "navigate", tab: "security" };
  }
  if (/(camera|कैमरा)/i.test(text) && /(kholo|open|chalu|खोलो|चालू)/i.test(text)) {
    return { type: "open_camera" };
  }
  if (/(lock\s*ultron|app\s*lock\s*karo|ultron\s*lock)/i.test(text)) {
    return { type: "lock_app" };
  }

  return null;
}
