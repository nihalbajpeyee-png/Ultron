import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare,
  Gamepad2,
  SlidersHorizontal,
  Shield,
  Mic,
  MicOff,
  Camera,
  Send,
  Volume2,
  Square,
  Wifi,
  WifiOff,
  X,
  ExternalLink,
  AudioWaveform,
  Lock,
  Image as ImageIcon,
} from "lucide-react";
import type {
  AlarmItem,
  ChatMessage,
  IntruderEvent,
  MemoryItem,
  NavTab,
  PermissionSettings,
  PermissionState,
  SavedGame,
  VoiceState,
} from "./types";
import {
  clearGamesStorage,
  clearMessagesStorage,
  loadAlarms,
  loadGames,
  loadIntruderLog,
  loadMemories,
  loadMessages,
  loadPermissions,
  loadPinHash,
  saveAlarms,
  saveGames,
  saveIntruderLog,
  saveMemories,
  saveMessages,
  savePermissions,
  savePinHash,
} from "./utils/storage";
import { playChime, setSpeechVolume, speakText, stopSpeaking } from "./utils/audio";
import {
  downloadAlarmIcs,
  getBatterySummary,
  getNetworkSummary,
  parseVoiceCommand,
  setFullscreen,
  setTorch,
  vibrateFeedback,
} from "./utils/deviceControl";
import { UltronOrb } from "./components/UltronOrb";
import { MessageContent } from "./components/MessageContent";
import { CameraModal } from "./components/CameraModal";
import { LockScreen } from "./components/LockScreen";
import { GameLabView } from "./components/GameLabView";
import { PermissionsView, type BooleanPermissionKey } from "./components/PermissionsView";
import { SecurityView } from "./components/SecurityView";
import { VoiceStudioModal, VOICE_OPTIONS } from "./components/VoiceStudioModal";
import { MediaStudioView } from "./components/MediaStudioView";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { GeneratedImageCard } from "./components/GeneratedImageCard";
import { compressImageForVision } from "./utils/imageCompress";

function isImageRequest(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (!lower || lower.length > 220) return false;
  // Don't hijack editing, filter, game/app building, or questions asking to identify a photo
  if (
    /(filter|crop|trim|resize|game|calculator|to-?do|app\s+banao|is\s+photo\s+mein|ye\s+photo\s+kya|ye\s+kiski|yeh\s+kiski|kiski\s+photo\s+hai|kaun\s+hai\s+is\s+photo|photo\s+samjho|identify|pehchano|kya\s+likha|how\s+to\s+edit)/i.test(
      lower
    )
  ) {
    return false;
  }
  const hasVisualNoun =
    /(photo|photos|pic|pics|picture|pictures|image|images|tasveer|tasvir|wallpaper|logo|icon|poster|sketch|drawing|dp|avatar|फोटो|तस्वीर|लोगो|पिक्चर|इमेज)/i.test(
      lower
    );
  if (!hasVisualNoun) return false;

  // Catch both explicit verbs ("photo dikhao", "logo banao") AND short direct requests ("taj mahal photo", "ek ladki ki photo", "gaming logo")
  const hasRequestVerb =
    /(dikhao|dikha|dikhaye|chahiye|chahie|bhejo|bhej|banao|bana|de\s*do|do\b|la\s*do|lao|nikalo|search|find|show|give|make|create|generate|draw|fetch|download|want|need|दिखाओ|चाहिए|बनाओ|भेजो|दो)/i.test(
      lower
    );
  const wordCount = lower.split(/\s+/).length;
  return hasRequestVerb || wordCount <= 6;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

const QUICK_STARTERS = [
  {
    label: "Solve a Math Problem",
    prompt: "Solve step by step: 3x + 12 = 45, aur 18% of 2500 bhi batao.",
  },
  {
    label: "Build a Subway Game",
    prompt: "Ek fun Subway Runner game banao coins, trains, jump aur slide ke saath.",
  },
  {
    label: "Who Created You?",
    prompt: "Tumko kisne banaya hai aur tum kab bane the? Aaj ki date aur time bhi batao.",
  },
  {
    label: "Write Clean Code",
    prompt: "Python mein ek simple number guessing game ka code likho Hinglish explanation ke saath.",
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("assistant");
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [checkingNet, setCheckingNet] = useState<boolean>(false);

  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages());
  const [games, setGames] = useState<SavedGame[]>(() => loadGames());
  const [permissions, setPermissions] = useState<PermissionSettings>(() => loadPermissions());
  const [pinHash, setPinHash] = useState<string | null>(() => loadPinHash());
  const [isLocked, setIsLocked] = useState<boolean>(() => Boolean(loadPinHash()));
  const [intruderLog, setIntruderLog] = useState<IntruderEvent[]>(() => loadIntruderLog());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());
  const [alarms, setAlarms] = useState<AlarmItem[]>(() => loadAlarms());
  const [ringingAlarm, setRingingAlarm] = useState<AlarmItem | null>(null);

  const [input, setInput] = useState("");
  const [pendingImage, setPendingImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [permissionFeedback, setPermissionFeedback] = useState<string | null>(null);
  const [micBlocked, setMicBlocked] = useState(false);
  const [cameraBlocked, setCameraBlocked] = useState(false);
  const [locationBlocked, setLocationBlocked] = useState(false);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);

  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [voiceStudioOpen, setVoiceStudioOpen] = useState(false);
  const [gameLabPrompt, setGameLabPrompt] = useState("");
  const [pendingMediaFile, setPendingMediaFile] = useState<File | null>(null);
  const [pendingMediaFilter, setPendingMediaFilter] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [screenBlackout, setScreenBlackout] = useState(false);
  const [networkLabel, setNetworkLabel] = useState<string>(() => getNetworkSummary().label);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeActiveRef = useRef(false);
  const directListenRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wakeTriggeredRef = useRef(false);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const sendMessageRef = useRef<
    (textOverride?: string, imgOverride?: typeof pendingImage) => Promise<void>
  >(async () => {});

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  // Real server connectivity check (fixes Android PWA false "Offline" when navigator.onLine lies!)
  const checkConnectivity = useCallback(async () => {
    setNetworkLabel(getNetworkSummary().label);
    setCheckingNet(true);
    try {
      const res = await fetch("/api/health", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        setIsOnline(true);
        return true;
      }
      // Server responded (even non-200) — network IS reachable!
      setIsOnline(true);
      return true;
    } catch {
      // Only mark offline if real health ping actually fails
      setIsOnline(false);
      return false;
    } finally {
      setCheckingNet(false);
    }
  }, []);

  useEffect(() => {
    checkConnectivity();
    const syncNetwork = () => {
      setNetworkLabel(getNetworkSummary().label);
      if (navigator.onLine) {
        setIsOnline(true);
      }
      checkConnectivity();
    };
    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        checkConnectivity();
      }
    };
    const conn = (
      navigator as unknown as {
        connection?: {
          addEventListener?: (e: string, cb: () => void) => void;
          removeEventListener?: (e: string, cb: () => void) => void;
        };
      }
    ).connection;
    window.addEventListener("online", syncNetwork);
    window.addEventListener("offline", syncNetwork);
    document.addEventListener("visibilitychange", handleVisible);
    conn?.addEventListener?.("change", syncNetwork);
    return () => {
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("offline", syncNetwork);
      document.removeEventListener("visibilitychange", handleVisible);
      conn?.removeEventListener?.("change", syncNetwork);
    };
  }, [checkConnectivity]);

  // Sync Ultron master speech volume
  useEffect(() => {
    setSpeechVolume(permissions.voiceVolume);
  }, [permissions.voiceVolume]);

  // Turn off hardware torch cleanly on unmount
  useEffect(() => {
    return () => {
      setTorch(false).catch(() => {});
    };
  }, []);

  // Persist local state
  useEffect(() => saveMessages(messages), [messages]);
  useEffect(() => saveGames(games), [games]);
  useEffect(() => savePermissions(permissions), [permissions]);
  useEffect(() => saveIntruderLog(intruderLog), [intruderLog]);
  useEffect(() => saveMemories(memories), [memories]);
  useEffect(() => saveAlarms(alarms), [alarms]);

  // Live Alarm watcher (checks every 5 seconds while Ultron is open)
  useEffect(() => {
    const id = setInterval(() => {
      const nowMs = Date.now();
      setAlarms((prev) => {
        const due = prev.find((a) => !a.fired && a.triggerAt <= nowMs);
        if (!due) return prev;
        setRingingAlarm(due);
        playChime("alert");
        vibrateFeedback([200, 100, 200, 100, 300]);
        if (
          permissions.notifications &&
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          try {
            new Notification("Ultron AI Alarm", { body: due.label });
          } catch {
            // ignore
          }
        }
        if (permissions.voiceReply && isOnline && !isLocked) {
          speakText(`Sir, aapka alarm baj raha hai: ${due.label}`, {
            voiceProfile: permissions.voiceProfile,
          });
        }
        return prev.map((a) => (a.id === due.id ? { ...a, fired: true } : a));
      });
    }, 5000);
    return () => clearInterval(id);
  }, [permissions.notifications, permissions.voiceReply, permissions.voiceProfile, isOnline, isLocked]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  // Keep Screen Awake (auto-active when Screen Awake, Live Talk, or Wake Word is ON)
  const shouldKeepAwake = permissions.screenAwake || permissions.liveTalk || permissions.wakeWord;
  useEffect(() => {
    let active = true;
    async function syncWakeLock() {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
      };
      if (!nav.wakeLock) return;

      if (shouldKeepAwake && active) {
        try {
          if (!wakeLockRef.current) {
            wakeLockRef.current = await nav.wakeLock.request("screen");
          }
        } catch {
          // Wake lock can fail if page is hidden
        }
      } else if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
    }
    syncWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && shouldKeepAwake) {
        wakeLockRef.current = null;
        syncWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [shouldKeepAwake]);

  const cancelActiveChat = useCallback(() => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    setIsSending(false);
    setVoiceState((prev) =>
      prev === "thinking"
        ? permissions.wakeWord && permissions.microphone && isOnline
          ? "wake"
          : "idle"
        : prev
    );
  }, [permissions.wakeWord, permissions.microphone, isOnline]);

  // Send message with TRUE SSE streaming (instant word-by-word replies + interruptible follow-ups)
  const sendMessage = useCallback(
    async (textOverride?: string, imgOverride?: typeof pendingImage) => {
      const text = (textOverride ?? input).trim();
      const imageToSend = imgOverride !== undefined ? imgOverride : pendingImage;

      if (!text && !imageToSend) return;

      // Instant local device voice commands (work even offline for Torch, Volume, Screen Off, etc.)
      if (text && !imageToSend) {
        const cmd = parseVoiceCommand(text);
        if (cmd) {
          if (textOverride === undefined) setInput("");
          setChatError(null);
          vibrateFeedback(25);

          const postLocalReply = (
            reply: string,
            speakNow = true,
            extra?: Partial<Pick<ChatMessage, "actionLink" | "alarmRef">>
          ) => {
            const nowTs = Date.now();
            const userEntry: ChatMessage = {
              id: `u_${nowTs}`,
              role: "user",
              content: text,
              timestamp: nowTs,
            };
            const assistantEntry: ChatMessage = {
              id: `a_${nowTs + 1}`,
              role: "assistant",
              content: reply,
              timestamp: nowTs + 1,
              ...extra,
            };
            setMessages((prev) => [...prev, userEntry, assistantEntry]);
            if (speakNow && permissions.voiceReply && !isLocked) {
              setSpeakingMessageId(assistantEntry.id);
              setVoiceState("speaking");
              speakText(reply, {
                voiceProfile: permissions.voiceProfile,
                onStart: () => setVoiceState("speaking"),
                onEnd: () => {
                  setSpeakingMessageId(null);
                  setVoiceState(
                    (permissions.wakeWord || permissions.liveTalk) && permissions.microphone
                      ? "wake"
                      : "idle"
                  );
                },
              });
            }
          };

          if (cmd.type === "memory_save") {
            const item: MemoryItem = {
              id: `mem_${Date.now()}`,
              text: cmd.text,
              createdAt: Date.now(),
            };
            setMemories((prev) => [item, ...prev].slice(0, 50));
            postLocalReply(`Ji Sir, maine apni memory mein yaad rakh liya: "${cmd.text}".`);
            return;
          }
          if (cmd.type === "memory_list") {
            if (memories.length === 0) {
              postLocalReply("Sir, abhi meri memory mein kuch save nahi hai. Kahiye: 'Yaad rakho ...'");
            } else {
              const formatted = memories
                .slice(0, 10)
                .map((m, i) => `${i + 1}. ${m.text}`)
                .join("\n");
              postLocalReply(`Ji Sir, mujhe aapke baare mein yeh yaad hai:\n${formatted}`);
            }
            return;
          }
          if (cmd.type === "alarm_set") {
            const alarm: AlarmItem = {
              id: `alm_${Date.now()}`,
              label: cmd.label,
              triggerAt: cmd.triggerAt,
              fired: false,
            };
            setAlarms((prev) => [alarm, ...prev].slice(0, 30));
            const whenText = new Date(alarm.triggerAt).toLocaleString("en-IN", {
              dateStyle: "medium",
              timeStyle: "short",
            });
            postLocalReply(
              `Ji Sir, alarm set kar diya hai: **${whenText}**.\nApp khula hone par yeh bajega — phone band hone par bhi alert ke liye neeche **Add to Phone Calendar (.ics)** button dabayein.`,
              true,
              { alarmRef: alarm }
            );
            return;
          }
          if (cmd.type === "alarm_list") {
            const upcoming = alarms.filter((a) => !a.fired);
            if (upcoming.length === 0) {
              postLocalReply("Sir, abhi koi upcoming alarm set nahi hai. Kahiye: 'Parso subah 7 baje alarm set karo'.");
            } else {
              const listText = upcoming
                .map(
                  (a, i) =>
                    `${i + 1}. ${a.label} — ${new Date(a.triggerAt).toLocaleString("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}`
                )
                .join("\n");
              postLocalReply(`Ji Sir, aapke upcoming alarms:\n${listText}`);
            }
            return;
          }
          if (cmd.type === "video_search") {
            postLocalReply(
              `Ji Sir, "${cmd.query}" ke videos dekhne ke liye neeche button par tap karein:`,
              true,
              { actionLink: { label: `Watch "${cmd.query}" Videos`, url: cmd.url } }
            );
            return;
          }

          if (cmd.type === "torch") {
            const result = await setTorch(cmd.on);
            setTorchOn(cmd.on && result.ok);
            setPermissionFeedback(result.message);
            postLocalReply(result.message);
            return;
          }
          if (cmd.type === "volume_set") {
            setSpeechVolume(cmd.percent);
            setPermissions((prev) => ({ ...prev, voiceVolume: cmd.percent }));
            postLocalReply(
              `Ji Sir, Ultron ki awaaz ${cmd.percent}% set kar di hai. (System phone ringer button alag hota hai.)`,
              cmd.percent > 0
            );
            return;
          }
          if (cmd.type === "volume_delta") {
            const next = Math.max(0, Math.min(100, permissions.voiceVolume + cmd.delta));
            setSpeechVolume(next);
            setPermissions((prev) => ({ ...prev, voiceVolume: next }));
            postLocalReply(`Ji Sir, Ultron ki awaaz ab ${next}% hai.`, next > 0);
            return;
          }
          if (cmd.type === "volume_mute") {
            if (cmd.muted) {
              stopSpeaking();
              setSpeakingMessageId(null);
              setSpeechVolume(0);
              setPermissions((prev) => ({ ...prev, voiceVolume: 0 }));
              postLocalReply("Ji Sir, Ultron voice mute kar di hai.", false);
            } else {
              setSpeechVolume(50);
              setPermissions((prev) => ({ ...prev, voiceVolume: 50 }));
              postLocalReply("Ji Sir, awaaz 50% par wapas chalu kar di hai.", true);
            }
            return;
          }
          if (cmd.type === "screen_blackout") {
            setScreenBlackout(cmd.on);
            postLocalReply(
              cmd.on
                ? "Ji Sir, in-app screen blackout ON kar diya hai. Wapas jagane ke liye screen par kahin bhi tap karein."
                : "Ji Sir, screen wapas ON kar di hai.",
              false
            );
            return;
          }
          if (cmd.type === "keep_awake") {
            setPermissions((prev) => ({ ...prev, screenAwake: cmd.on }));
            postLocalReply("Ji Sir, Keep Screen Awake mode ON kar diya hai.");
            return;
          }
          if (cmd.type === "battery") {
            const msg = await getBatterySummary();
            postLocalReply(msg);
            return;
          }
          if (cmd.type === "network") {
            const info = getNetworkSummary();
            setNetworkLabel(info.label);
            postLocalReply(info.detail);
            return;
          }
          if (cmd.type === "fullscreen") {
            const result = await setFullscreen(cmd.on);
            postLocalReply(result.message);
            return;
          }
          if (cmd.type === "stop_speaking") {
            stopSpeaking();
            setSpeakingMessageId(null);
            setVoiceState(permissions.wakeWord && permissions.microphone && isOnline ? "wake" : "idle");
            return;
          }
          if (cmd.type === "media_filter") {
            setPendingMediaFilter(cmd.presetId);
            setActiveTab("media");
            postLocalReply(
              `Ji Sir, Media Studio kholkar "${cmd.label}" filter apply kar diya hai. Photo ya video chuniye aur edit save kijiye.`
            );
            return;
          }
          if (cmd.type === "navigate") {
            setActiveTab(cmd.tab);
            const names: Record<string, string> = {
              media: "Media Studio",
              games: "App & Game Lab",
              permissions: "Permissions & Device Control",
              security: "Security Center",
              assistant: "Assistant Chat",
            };
            postLocalReply(`Ji Sir, ${names[cmd.tab]} khol diya hai.`);
            return;
          }
          if (cmd.type === "open_camera") {
            setCameraOpen(true);
            postLocalReply("Ji Sir, Camera khol diya hai.");
            return;
          }
          if (cmd.type === "lock_app") {
            if (pinHash) {
              stopSpeaking();
              stopRecognition();
              setIsLocked(true);
            } else {
              setActiveTab("security");
              postLocalReply("Sir, pehle Security tab mein 4-digit PIN set kijiye.");
            }
            return;
          }
          if (cmd.type === "os_restricted") {
            postLocalReply(`Sir, ${cmd.feature}: ${cmd.hint}`);
            return;
          }
        }
      }

      // Never block sending based on stale navigator.onLine — attempt the live call and auto-sync status!
      setChatError(null);

      // Cleanly abort any previous in-flight answer so follow-up questions ALWAYS work immediately
      if (chatAbortRef.current) {
        chatAbortRef.current.abort();
        chatAbortRef.current = null;
      }

      setChatError(null);
      if (textOverride === undefined) setInput("");
      if (imgOverride === undefined) setPendingImage(null);
      stopSpeaking();
      playChime("send");

      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `u_${now}`,
        role: "user",
        content: text || "Is photo ko check karke bataiye.",
        timestamp: now,
        imagePreviewUrl: imageToSend?.previewUrl,
      };

      const assistantId = `a_${now + 1}`;

      // Smart Entity-Aware Photo / AI Image / Logo fetch + Knowledge Card + HTML/SVG code
      if (!imageToSend && text && isImageRequest(text)) {
        setMessages((prev) => [...prev, userMsg]);
        setIsSending(true);
        setVoiceState("thinking");
        const controller = new AbortController();
        chatAbortRef.current = controller;

        try {
          const shortHistory = messagesRef.current.slice(-4).map((m) => ({
            role: m.role,
            content: m.content,
          }));
          const imgRes = await fetch("/api/chat-image", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: text, history: shortHistory }),
            signal: controller.signal,
          });
          const data = await imgRes.json().catch(() => ({}));
          if (!imgRes.ok || !data?.imageDataUrl) {
            if (chatAbortRef.current === controller) {
              setChatError(data?.error || "Photo load nahi ho paayi, Sir. Dubara try kijiye.");
            }
            return;
          }

          const captionText =
            typeof data.caption === "string" && data.caption.trim()
              ? data.caption.trim()
              : "Ji Sir, photo ready hai — is par tap karke gallery mein download kar sakte hain.";

          const assistantMsg: ChatMessage = {
            id: assistantId,
            role: "assistant",
            content: captionText,
            timestamp: Date.now(),
            generatedImage: {
              dataUrl: data.imageDataUrl,
              mimeType: data.mimeType || "image/jpeg",
              filename: data.filename || `ultron-image-${Date.now()}.jpg`,
              sourceLabel: data.sourceLabel || "Internet Photo",
              subjectTitle: typeof data.subjectTitle === "string" ? data.subjectTitle : undefined,
              subjectBio: typeof data.subjectBio === "string" ? data.subjectBio : undefined,
              originalPrompt: text,
              codeSnippet: data.codeSnippet,
              codeLang: data.codeLang === "svg" ? "svg" : "html",
            },
          };

          setMessages((prev) => [...prev, assistantMsg]);
          if (permissions.voiceReply && !isLocked && chatAbortRef.current === controller) {
            setSpeakingMessageId(assistantId);
            setVoiceState("speaking");
            speakText(captionText, {
              voiceProfile: permissions.voiceProfile,
              onStart: () => setVoiceState("speaking"),
              onEnd: () => {
                setSpeakingMessageId(null);
                setVoiceState(
                  (permissions.wakeWord || permissions.liveTalk) && permissions.microphone && isOnline
                    ? "wake"
                    : "idle"
                );
              },
            });
          } else if (chatAbortRef.current === controller) {
            setVoiceState(
              (permissions.wakeWord || permissions.liveTalk) && permissions.microphone ? "wake" : "idle"
            );
          }
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
          setChatError("Internet photo lane mein problem aayi, Sir. Net check kijiye.");
        } finally {
          if (chatAbortRef.current === controller) {
            chatAbortRef.current = null;
            setIsSending(false);
            setVoiceState((prev) =>
              prev === "thinking"
                ? (permissions.wakeWord || permissions.liveTalk) && permissions.microphone && isOnline
                  ? "wake"
                  : "idle"
                : prev
            );
          }
        }
        return;
      }
      const historyPayload = messagesRef.current.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setIsSending(true);
      setVoiceState("thinking");

      const controller = new AbortController();
      chatAbortRef.current = controller;
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        if (chatAbortRef.current === controller) {
          timedOut = true;
          controller.abort();
        }
      }, 45000);

      let accumulatedText = "";
      let suggestGameBuilder = false;
      let assistantInserted = false;

      const chatPayloadBase = {
        message: text,
        history: historyPayload,
        imageBase64: imageToSend?.base64,
        imageMimeType: imageToSend?.mimeType,
        location: permissions.location ? coords : null,
        memories: memories.slice(0, 20).map((m) => m.text),
        clientDateTime: new Date().toLocaleString("en-IN", {
          dateStyle: "full",
          timeStyle: "short",
        }),
      };

      const fetchJsonFallback = async (): Promise<{
        ok: boolean;
        status: number;
        htmlRedirect?: boolean;
        reply?: string;
        suggestGameBuilder?: boolean;
        error?: string;
      }> => {
        const fbRes = await fetch("/api/chat", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ ...chatPayloadBase, stream: false }),
          signal: controller.signal,
        });
        const ct = (fbRes.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("text/html")) {
          return { ok: false, status: fbRes.status, htmlRedirect: true };
        }
        const data = await fbRes.json().catch(() => ({}));
        if (!fbRes.ok) {
          return { ok: false, status: fbRes.status, error: data?.error };
        }
        return {
          ok: true,
          status: fbRes.status,
          reply: typeof data?.reply === "string" ? data.reply.trim() : "",
          suggestGameBuilder: Boolean(data?.suggestGameBuilder),
        };
      };

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({ ...chatPayloadBase, stream: true }),
          signal: controller.signal,
        });

        const contentType = (res.headers.get("content-type") || "").toLowerCase();

        if (contentType.includes("text/html")) {
          setChatError(
            "Sir, aapka mobile data ON hai, lekin app session disconnect hua hai. App ko band karke dubara kholein ya Reload karein."
          );
          return;
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          if (chatAbortRef.current === controller) {
            if (res.status === 404) {
              setChatError(
                "Sir, is URL par Ultron server active nahi hai. App ko shared AI Studio link se kholein."
              );
            } else {
              setChatError(
                errData?.error || `Server error (${res.status}). Ek second baad dubara try kijiye, Sir.`
              );
            }
          }
          return;
        }

        const reader = res.body?.getReader();

        if (reader && contentType.includes("text/event-stream")) {
          const decoder = new TextDecoder();
          let buffer = "";

          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });

              const frames = buffer.split("\n\n");
              buffer = frames.pop() ?? "";

              for (const frame of frames) {
                const line = frame.trim();
                if (!line.startsWith("data:")) continue;
                const jsonStr = line.slice(5).trim();
                if (!jsonStr) continue;

                let evt: { type?: string; text?: string; error?: string; suggestGameBuilder?: boolean };
                try {
                  evt = JSON.parse(jsonStr);
                } catch {
                  continue;
                }

                if (evt.type === "error") {
                  setChatError(evt.error || "Ultron se connect nahi ho paaya, Sir.");
                  return;
                }
                if (evt.type === "delta" && evt.text) {
                  accumulatedText += evt.text;
                  if (!assistantInserted) {
                    assistantInserted = true;
                    setMessages((prev) => [
                      ...prev,
                      {
                        id: assistantId,
                        role: "assistant",
                        content: accumulatedText,
                        timestamp: Date.now(),
                      },
                    ]);
                  } else {
                    const snapshot = accumulatedText;
                    setMessages((prev) =>
                      prev.map((m) => (m.id === assistantId ? { ...m, content: snapshot } : m))
                    );
                  }
                }
                if (evt.type === "done") {
                  suggestGameBuilder = Boolean(evt.suggestGameBuilder);
                }
              }
            }
          } catch (streamErr) {
            if ((streamErr as Error)?.name === "AbortError") throw streamErr;
            // Stream dropped mid-flight on mobile 4G/5G — retry cleanly with JSON fallback if nothing arrived yet
            if (!assistantInserted) {
              const fb = await fetchJsonFallback();
              if (fb.htmlRedirect) {
                setChatError("Sir, app session refresh karein (page reload karein).");
                return;
              }
              if (!fb.ok || !fb.reply) {
                setChatError(fb.error || "Mobile network slow hai, dubara Send karein, Sir.");
                return;
              }
              accumulatedText = fb.reply;
              suggestGameBuilder = Boolean(fb.suggestGameBuilder);
              assistantInserted = true;
              setMessages((prev) => [
                ...prev,
                {
                  id: assistantId,
                  role: "assistant",
                  content: accumulatedText,
                  timestamp: Date.now(),
                  suggestGameBuilder,
                  gamePromptHint: suggestGameBuilder ? text : undefined,
                },
              ]);
            }
          }
        } else {
          const data = await res.json();
          accumulatedText = (data.reply || "").trim();
          suggestGameBuilder = Boolean(data.suggestGameBuilder);
          assistantInserted = true;
          setMessages((prev) => [
            ...prev,
            {
              id: assistantId,
              role: "assistant",
              content: accumulatedText,
              timestamp: Date.now(),
              suggestGameBuilder,
              gamePromptHint: suggestGameBuilder ? text : undefined,
            },
          ]);
        }

        if (assistantInserted && suggestGameBuilder) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, suggestGameBuilder: true, gamePromptHint: text }
                : m
            )
          );
        }

        const finalReply = accumulatedText.trim();
        if (finalReply) setIsOnline(true);
        if (finalReply && permissions.voiceReply && !isLocked && chatAbortRef.current === controller) {
          setSpeakingMessageId(assistantId);
          setVoiceState("speaking");
          speakText(finalReply, {
            voiceProfile: permissions.voiceProfile,
            onStart: () => setVoiceState("speaking"),
            onEnd: () => {
              setSpeakingMessageId(null);
              setVoiceState(
                (permissions.wakeWord || permissions.liveTalk) && permissions.microphone && isOnline
                  ? "wake"
                  : "idle"
              );
            },
          });
        } else if (chatAbortRef.current === controller) {
          setVoiceState(
            (permissions.wakeWord || permissions.liveTalk) && permissions.microphone ? "wake" : "idle"
          );
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          if (timedOut) {
            setChatError(
              "Sir, response mein bahut time lag gaya (slow mobile network). Chhoti photo ya dubara Send try kijiye."
            );
          }
          return;
        }
        // Final automatic retry via non-streaming JSON (fixes transient mobile 4G/5G handoff drops)
        try {
          const fb = await fetchJsonFallback();
          if (fb.htmlRedirect) {
            setChatError("Sir, app session expire ho gaya hai. App Reload karke dubara kholein.");
            return;
          }
          if (fb.ok && fb.reply) {
            assistantInserted = true;
            setMessages((prev) => [
              ...prev,
              {
                id: assistantId,
                role: "assistant",
                content: fb.reply!,
                timestamp: Date.now(),
                suggestGameBuilder: fb.suggestGameBuilder,
                gamePromptHint: fb.suggestGameBuilder ? text : undefined,
              },
            ]);
            setIsOnline(true);
            if (permissions.voiceReply && !isLocked) {
              setSpeakingMessageId(assistantId);
              setVoiceState("speaking");
              speakText(fb.reply, {
                voiceProfile: permissions.voiceProfile,
                onStart: () => setVoiceState("speaking"),
                onEnd: () => {
                  setSpeakingMessageId(null);
                  setVoiceState(
                    (permissions.wakeWord || permissions.liveTalk) && permissions.microphone && isOnline
                      ? "wake"
                      : "idle"
                  );
                },
              });
            }
            return;
          }
        } catch {
          // fall through to clear honest error
        }
        setChatError(
          "Sir, aapka phone internet ON hai par server tak request nahi pahunch paayi (slow 4G/5G, VPN ya purana installed link). Page Reload karein ya dubara bhejein."
        );
      } finally {
        clearTimeout(timeoutId);
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
          setIsSending(false);
          setVoiceState((prev) =>
            prev === "thinking"
              ? (permissions.wakeWord || permissions.liveTalk) && permissions.microphone && isOnline
                ? "wake"
                : "idle"
              : prev
          );
        }
      }
    },
    [
      input,
      pendingImage,
      isOnline,
      permissions.location,
      permissions.voiceReply,
      permissions.voiceProfile,
      permissions.wakeWord,
      permissions.liveTalk,
      permissions.microphone,
      permissions.voiceVolume,
      coords,
      isLocked,
      pinHash,
      memories,
      alarms,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const stopRecognition = useCallback(() => {
    directListenRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  // Continuous Far-Field Voice Engine: supports BOTH "Hey Ultron" wake word AND direct Live Talk (no wake word needed!)
  useEffect(() => {
    const continuousMode = permissions.liveTalk || permissions.wakeWord;
    const shouldRun =
      continuousMode &&
      permissions.microphone &&
      isOnline &&
      !isLocked &&
      !isSending &&
      voiceState !== "speaking" &&
      !directListenRef.current;

    if (!shouldRun) {
      wakeActiveRef.current = false;
      if (!directListenRef.current && recognitionRef.current) {
        stopRecognition();
      }
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    let cancelled = false;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    wakeActiveRef.current = true;
    setVoiceState(permissions.liveTalk ? "listening" : "wake");

    const rec = new Ctor();
    rec.lang = permissions.speechLang;
    rec.continuous = true;
    rec.interimResults = true;
    recognitionRef.current = rec;

    rec.onresult = (event) => {
      if (wakeTriggeredRef.current || cancelled) return;
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      const trimmed = transcript.trim();
      const lower = trimmed.toLowerCase();
      const isFinal = Boolean(event.results[event.results.length - 1]?.isFinal);

      // LIVE TALK MODE: Speak anything from near or far — instant direct reply!
      if (permissions.liveTalk) {
        setLiveTranscript(trimmed);
        if (!isFinal || trimmed.length < 2) return;
        wakeTriggeredRef.current = true;
        setLiveTranscript("");
        stopRecognition();
        sendMessageRef.current(trimmed).finally(() => {
          wakeTriggeredRef.current = false;
        });
        return;
      }

      // WAKE WORD MODE: wait for "Hey Ultron" / "अल्ट्रॉन"
      const wakeMatch = lower.match(
        /(?:\b(?:hey|hello|ok|hi|suno)\s*)?\bultron\b\s*(.*)|(?:हे|सुनो|ओके|हेलो)?\s*अल्ट्रॉन\s*(.*)/i
      );
      if (!wakeMatch) return;

      const afterWake = (wakeMatch[1] || wakeMatch[2] || "").trim().replace(/^[,.\s]+/, "");
      if (afterWake.length > 2 && !isFinal) return;

      wakeTriggeredRef.current = true;
      playChime("wake");
      setActiveTab("assistant");
      stopRecognition();

      if (afterWake.length > 2) {
        setLiveTranscript("");
        wakeTriggeredRef.current = false;
        sendMessageRef.current(afterWake);
      } else {
        setVoiceState("speaking");
        speakText("Ji Sir, main yahin hoon! Boliye kya madad karun?", {
          voiceProfile: permissions.voiceProfile,
          onEnd: () => {
            wakeTriggeredRef.current = false;
            startDirectListen();
          },
        });
      }
    };

    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setMicBlocked(true);
        wakeActiveRef.current = false;
        setPermissions((prev) => ({ ...prev, wakeWord: false, liveTalk: false }));
        setVoiceState("idle");
      }
    };

    rec.onend = () => {
      if (cancelled || !wakeActiveRef.current || directListenRef.current) return;
      // Delay restart slightly so Android Chrome never throws InvalidStateError and silently dies
      restartTimer = setTimeout(() => {
        if (cancelled || !wakeActiveRef.current || directListenRef.current) return;
        try {
          rec.start();
        } catch {
          // ignore restart collision
        }
      }, 260);
    };

    try {
      rec.start();
    } catch {
      // ignore if already running
    }

    return () => {
      cancelled = true;
      if (restartTimer) clearTimeout(restartTimer);
      wakeActiveRef.current = false;
      try {
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore
      }
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    permissions.liveTalk,
    permissions.wakeWord,
    permissions.microphone,
    permissions.speechLang,
    isOnline,
    isLocked,
    isSending,
    voiceState === "speaking",
  ]);

  const requestMicAccess = async (): Promise<boolean> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionFeedback("Is browser mein microphone supported nahi hai.");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      stream.getTracks().forEach((t) => t.stop());
      setMicBlocked(false);
      return true;
    } catch {
      setMicBlocked(true);
      setPermissionFeedback("Microphone permission blocked hai. Browser site settings mein Allow karein.");
      return false;
    }
  };

  const startDirectListen = async () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setChatError("Is browser mein voice input supported nahi hai. Chrome ya Edge try karein.");
      return;
    }

    if (!permissions.microphone) {
      const ok = await requestMicAccess();
      if (!ok) return;
      setPermissions((prev) => ({ ...prev, microphone: true }));
    }

    stopSpeaking();
    stopRecognition();
    directListenRef.current = true;
    setActiveTab("assistant");
    setVoiceState("listening");
    setLiveTranscript("");
    playChime("wake");

    const rec = new Ctor();
    rec.lang = permissions.speechLang;
    rec.continuous = false;
    rec.interimResults = true;
    recognitionRef.current = rec;

    let finalSpoken = "";
    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalSpoken += chunk + " ";
        } else {
          interim += chunk;
        }
      }
      setLiveTranscript((finalSpoken + interim).trim());
    };

    rec.onerror = (event) => {
      directListenRef.current = false;
      if (event.error === "not-allowed") {
        setMicBlocked(true);
        setChatError("Microphone permission deny hai. Permissions tab mein ON karein.");
      }
      setVoiceState("idle");
      setLiveTranscript("");
    };

    rec.onend = () => {
      const spoken = finalSpoken.trim();
      directListenRef.current = false;
      recognitionRef.current = null;
      setLiveTranscript("");
      if (spoken) {
        sendMessageRef.current(spoken);
      } else {
        setVoiceState(permissions.wakeWord && permissions.microphone && isOnline ? "wake" : "idle");
      }
    };

    try {
      rec.start();
    } catch {
      directListenRef.current = false;
      setVoiceState("idle");
    }
  };

  const handleOrbClick = () => {
    if (voiceState === "listening") {
      stopRecognition();
      setVoiceState(permissions.wakeWord && permissions.microphone ? "wake" : "idle");
      return;
    }
    if (voiceState === "speaking") {
      stopSpeaking();
      setSpeakingMessageId(null);
      setVoiceState(permissions.wakeWord && permissions.microphone ? "wake" : "idle");
      return;
    }
    startDirectListen();
  };

  const handleTogglePermission = async (key: BooleanPermissionKey) => {
    setPermissionFeedback(null);
    const nextValue = !permissions[key];

    if (key === "microphone") {
      if (nextValue) {
        const ok = await requestMicAccess();
        if (!ok) return;
        setPermissions((prev) => ({ ...prev, microphone: true }));
        setPermissionFeedback("Microphone ON hai. Ab bolkar Ultron se baat karein.");
      } else {
        stopRecognition();
        setPermissions((prev) => ({ ...prev, microphone: false, wakeWord: false }));
        setVoiceState("idle");
        setPermissionFeedback("Microphone aur wake word OFF kar diye gaye.");
      }
      return;
    }

    if (key === "wakeWord") {
      if (nextValue) {
        if (!speechSupported) {
          setPermissionFeedback("Wake word ke liye Chrome ya Edge browser use karein.");
          return;
        }
        if (!permissions.microphone) {
          const ok = await requestMicAccess();
          if (!ok) return;
          setPermissions((prev) => ({ ...prev, microphone: true, wakeWord: true }));
        } else {
          setPermissions((prev) => ({ ...prev, wakeWord: true }));
        }
        setPermissionFeedback('"Hey Ultron" active hai jab app open ho.');
      } else {
        setPermissions((prev) => ({ ...prev, wakeWord: false }));
        setVoiceState("idle");
      }
      return;
    }

    if (key === "liveTalk") {
      if (nextValue) {
        if (!speechSupported) {
          setPermissionFeedback("Live Talk ke liye Chrome ya Edge browser use karein.");
          return;
        }
        if (!permissions.microphone) {
          const ok = await requestMicAccess();
          if (!ok) return;
          setPermissions((prev) => ({ ...prev, microphone: true, liveTalk: true, voiceReply: true }));
        } else {
          setPermissions((prev) => ({ ...prev, liveTalk: true, voiceReply: true }));
        }
        setPermissionFeedback("Live Talk ON hai — unlocked screen par door se ya pass se seedha boliye, Sir!");
      } else {
        stopRecognition();
        setPermissions((prev) => ({ ...prev, liveTalk: false }));
        setVoiceState(permissions.wakeWord && permissions.microphone ? "wake" : "idle");
        setPermissionFeedback("Live Talk OFF kar diya gaya.");
      }
      return;
    }

    if (key === "camera") {
      if (nextValue) {
        if (!navigator.mediaDevices?.getUserMedia) {
          setPermissionFeedback("Is browser mein camera supported nahi hai.");
          return;
        }
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          stream.getTracks().forEach((t) => t.stop());
          setCameraBlocked(false);
          setPermissions((prev) => ({ ...prev, camera: true }));
          setPermissionFeedback("Camera ON hai. Chat mein Camera button se photo le sakte hain.");
        } catch {
          setCameraBlocked(true);
          setPermissionFeedback("Camera permission blocked hai. Browser settings mein Allow karein.");
        }
      } else {
        setPermissions((prev) => ({ ...prev, camera: false }));
        setPermissionFeedback("Camera access OFF kar diya gaya.");
      }
      return;
    }

    if (key === "location") {
      if (nextValue) {
        if (!navigator.geolocation) {
          setPermissionFeedback("Is browser mein location supported nahi hai.");
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setLocationBlocked(false);
            setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
            setPermissions((prev) => ({ ...prev, location: true }));
            setPermissionFeedback("Location ON hai — local weather aur nearby sawal behtar honge.");
          },
          () => {
            setLocationBlocked(true);
            setPermissionFeedback("Location permission deny hai.");
          },
          { timeout: 8000 }
        );
      } else {
        setCoords(null);
        setPermissions((prev) => ({ ...prev, location: false }));
      }
      return;
    }

    if (key === "notifications") {
      if (nextValue) {
        if (typeof Notification === "undefined") {
          setPermissionFeedback("Is browser mein notifications supported nahi hain.");
          return;
        }
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          setPermissions((prev) => ({ ...prev, notifications: true }));
          setPermissionFeedback("Notifications ON hain.");
          try {
            new Notification("Ultron AI", {
              body: "Notifications ready hain, Sir!",
            });
          } catch {
            // ignore
          }
        } else {
          setPermissionFeedback("Notifications browser mein block kiye gaye hain.");
        }
      } else {
        setPermissions((prev) => ({ ...prev, notifications: false }));
      }
      return;
    }

    if (key === "voiceReply" && !nextValue) {
      stopSpeaking();
      setSpeakingMessageId(null);
    }

    setPermissions((prev) => ({ ...prev, [key]: nextValue }));
  };

  const captureIntruderSnapshot = async (): Promise<string | undefined> => {
    if (!permissions.camera || !navigator.mediaDevices?.getUserMedia) return undefined;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: 320, height: 240 },
        audio: false,
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      await video.play();
      await new Promise((r) => setTimeout(r, 250));
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(video, 0, 0, 320, 240);
      stream.getTracks().forEach((t) => t.stop());
      return canvas.toDataURL("image/jpeg", 0.65);
    } catch {
      return undefined;
    }
  };

  const handleFailedPin = async (attempts: number) => {
    if (attempts < 3 || !permissions.intruderAlert) return;
    const snapshotDataUrl = await captureIntruderSnapshot();
    const ev: IntruderEvent = {
      id: `intr_${Date.now()}`,
      timestamp: Date.now(),
      attempts,
      snapshotDataUrl,
    };
    setIntruderLog((prev) => [ev, ...prev].slice(0, 10));
    if (permissions.notifications && typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification("Ultron Security Alert", {
          body: `${attempts} galat PIN attempts detect hue!`,
        });
      } catch {
        // ignore
      }
    }
  };

  const permissionStatusMap: Record<BooleanPermissionKey, PermissionState> = {
    microphone: !navigator.mediaDevices?.getUserMedia
      ? "unsupported"
      : micBlocked
      ? "blocked"
      : permissions.microphone
      ? "on"
      : "off",
    wakeWord: !speechSupported ? "unsupported" : permissions.wakeWord && permissions.microphone ? "on" : "off",
    liveTalk: !speechSupported ? "unsupported" : permissions.liveTalk && permissions.microphone ? "on" : "off",
    voiceReply: permissions.voiceReply ? "on" : "off",
    camera: !navigator.mediaDevices?.getUserMedia
      ? "unsupported"
      : cameraBlocked
      ? "blocked"
      : permissions.camera
      ? "on"
      : "off",
    location:
      typeof navigator === "undefined" || !navigator.geolocation
        ? "unsupported"
        : locationBlocked
        ? "blocked"
        : permissions.location
        ? "on"
        : "off",
    notifications:
      typeof Notification === "undefined"
        ? "unsupported"
        : Notification.permission === "denied"
        ? "blocked"
        : permissions.notifications && Notification.permission === "granted"
        ? "on"
        : "off",
    screenAwake:
      typeof navigator !== "undefined" && "wakeLock" in navigator
        ? permissions.screenAwake
          ? "on"
          : "off"
        : "unsupported",
    intruderAlert: permissions.intruderAlert ? "on" : "off",
  };

  const activeVoiceLabel =
    VOICE_OPTIONS.find((v) => v.id === permissions.voiceProfile)?.name ?? "Ultron Deep AI";

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "assistant", label: "Assistant", icon: MessageSquare },
    { id: "media", label: "Media", icon: ImageIcon },
    { id: "games", label: "App Lab", icon: Gamepad2 },
    { id: "permissions", label: "Permissions", icon: SlidersHorizontal },
    { id: "security", label: "Security", icon: Shield },
  ];

  const handleOpenCamera = async () => {
    if (!permissions.camera) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setChatError("Is browser mein camera supported nahi hai.");
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: true });
        s.getTracks().forEach((t) => t.stop());
        setCameraBlocked(false);
        setPermissions((prev) => ({ ...prev, camera: true }));
      } catch {
        setCameraBlocked(true);
        setChatError("Camera permission deny hai. Permissions tab mein ON karein.");
        return;
      }
    }
    setCameraOpen(true);
  };

  const handleReplaySpeech = (msg: ChatMessage) => {
    if (speakingMessageId === msg.id) {
      stopSpeaking();
      setSpeakingMessageId(null);
      setVoiceState(permissions.wakeWord && permissions.microphone && isOnline ? "wake" : "idle");
      return;
    }
    setSpeakingMessageId(msg.id);
    setVoiceState("speaking");
    speakText(msg.content, {
      voiceProfile: permissions.voiceProfile,
      onStart: () => setVoiceState("speaking"),
      onEnd: () => {
        setSpeakingMessageId(null);
        setVoiceState(permissions.wakeWord && permissions.microphone && isOnline ? "wake" : "idle");
      },
    });
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#0D0F12] text-[#F3F4F6] lg:flex-row">
      {/* PIN Lock Screen */}
      {isLocked && pinHash && (
        <LockScreen
          pinHash={pinHash}
          onUnlock={() => setIsLocked(false)}
          onFailedAttempt={handleFailedPin}
        />
      )}

      {/* Desktop Left Navigation Rail */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-white/10 bg-[#101318] p-4 lg:flex">
        <div>
          <div className="flex items-center gap-2.5 px-2 py-2">
            <img
              src="/assets/aistudio/image_c33d5545_dcfc0c31.jpg"
              alt="Ultron AI Logo"
              className="h-9 w-9 rounded-xl border border-white/10 object-cover"
            />
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              Ultron AI
            </span>
          </div>

          <nav className="mt-6 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-[#1A1F28] text-white"
                      : "text-[#9CA3AF] hover:bg-white/5 hover:text-[#E5E7EB]"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-amber-400" : ""}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between px-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#9CA3AF]">
              {isOnline ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span className={isOnline ? "text-emerald-400" : "text-amber-400"}>
                {isOnline ? networkLabel : "Offline"}
              </span>
            </span>
            <span className="text-[#6B7280]">
              {permissions.liveTalk && permissions.microphone
                ? "Live ON"
                : permissions.wakeWord && permissions.microphone
                ? "Wake ON"
                : "Mic Auto-Off"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setVoiceStudioOpen(true)}
            className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border border-white/10 px-3 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Volume2 className="h-3.5 w-3.5 text-amber-400" />
              <span className="truncate">{activeVoiceLabel}</span>
            </span>
            <span className="text-[#6B7280]">Change</span>
          </button>

          <PWAInstallButton />

          {pinHash && (
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                stopRecognition();
                setIsLocked(true);
              }}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-white/5 hover:text-white cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Lock Ultron</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Compact Top Bar */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-white/10 bg-[#101318] px-4 pt-safe lg:hidden">
        <div className="flex items-center gap-2 shrink-0">
          <img
            src="/assets/aistudio/image_c33d5545_dcfc0c31.jpg"
            alt="Ultron AI Logo"
            className="h-7 w-7 rounded-lg border border-white/10 object-cover"
          />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            Ultron AI
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => setVoiceStudioOpen(true)}
            aria-label="Open Voice Studio"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#15181E] px-2.5 text-xs font-medium text-[#E5E7EB] hover:bg-[#1E232B] cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Voice</span>
          </button>
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              isOnline ? "text-emerald-400" : "text-amber-400"
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span>{isOnline ? networkLabel : "Offline"}</span>
          </span>
          {pinHash && (
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                stopRecognition();
                setIsLocked(true);
              }}
              aria-label="Lock Ultron"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#D1D5DB] hover:bg-white/10 cursor-pointer"
            >
              <Lock className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {!isOnline && (
          <div className="flex flex-wrap items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium text-amber-200">
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>Server connect nahi ho paaya — aap send karke ya Check Net dabakar try kar sakte hain.</span>
            <button
              type="button"
              onClick={() => checkConnectivity()}
              disabled={checkingNet}
              className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-[#0D0F12] hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              {checkingNet ? "Checking..." : "Check Net"}
            </button>
          </div>
        )}

        {activeTab === "assistant" && (
          <div className="flex h-full flex-col overflow-hidden">
            {/* Scrollable conversation */}
            <div className="flex-1 overflow-y-auto px-4 py-5 lg:px-8">
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {messages.length === 0 ? (
                  <div className="flex flex-col items-center py-6 text-center lg:py-12">
                    <UltronOrb
                      state={voiceState}
                      size="lg"
                      onClick={handleOrbClick}
                    />
                    <h1 className="mt-6 font-display text-3xl font-semibold tracking-tight text-white [text-wrap:balance] lg:text-4xl">
                      Hey Sir, main Ultron hoon
                    </h1>
                    <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#9CA3AF]">
                      Duniya ka koi bhi sawal poochho, math solve karwao, camera se photo dikhao, ya bolo — main game aur code bhi bana dunga.
                    </p>

                    <div className="mt-8 grid w-full max-w-xl gap-2.5 sm:grid-cols-2">
                      {QUICK_STARTERS.map((s) => (
                        <button
                          key={s.label}
                          type="button"
                          onClick={() => sendMessage(s.prompt)}
                          className="flex min-h-[52px] flex-col items-start justify-center rounded-xl border border-white/10 bg-[#15181E] px-4 py-3 text-left transition-colors hover:border-amber-500/40 hover:bg-[#191D25] cursor-pointer"
                        >
                          <span className="text-sm font-medium text-white">{s.label}</span>
                          <span className="mt-0.5 line-clamp-1 text-xs text-[#9CA3AF]">
                            {s.prompt}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-4 py-3 sm:max-w-[78%] ${
                            msg.role === "user"
                              ? "bg-[#222731] text-white"
                              : "border border-white/10 bg-[#15181E] text-[#E5E7EB]"
                          }`}
                        >
                          {msg.imagePreviewUrl && (
                            <img
                              src={msg.imagePreviewUrl}
                              alt="Uploaded snapshot"
                              className="mb-2.5 max-h-56 rounded-xl object-cover"
                            />
                          )}

                          {msg.role === "assistant" ? (
                            <MessageContent content={msg.content} />
                          ) : (
                            <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed">
                              {msg.content}
                            </p>
                          )}

                          {msg.generatedImage && (
                            <GeneratedImageCard
                              image={msg.generatedImage}
                              onEditInMediaStudio={(file) => {
                                setPendingMediaFile(file);
                                setActiveTab("media");
                              }}
                              onRegenerateAi={async (origPrompt) => {
                                if (!isOnline || isSending) return;
                                setIsSending(true);
                                setVoiceState("thinking");
                                try {
                                  const imgRes = await fetch("/api/chat-image", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      prompt: origPrompt,
                                      forceAiGenerate: true,
                                      freshSeed: Date.now(),
                                    }),
                                  });
                                  const data = await imgRes.json().catch(() => ({}));
                                  if (!imgRes.ok || !data?.imageDataUrl) {
                                    setChatError(data?.error || "Nayi AI photo nahi ban paayi, Sir.");
                                    return;
                                  }
                                  const newMsg: ChatMessage = {
                                    id: `a_${Date.now()}`,
                                    role: "assistant",
                                    content: data.caption || "Ji Sir, nayi AI photo ready hai!",
                                    timestamp: Date.now(),
                                    generatedImage: {
                                      dataUrl: data.imageDataUrl,
                                      mimeType: data.mimeType || "image/jpeg",
                                      filename: data.filename || `ultron-ai-${Date.now()}.jpg`,
                                      sourceLabel: data.sourceLabel || "AI Photo · Created by Ultron",
                                      subjectTitle: data.subjectTitle,
                                      subjectBio: data.subjectBio,
                                      originalPrompt: origPrompt,
                                      codeSnippet: data.codeSnippet,
                                      codeLang: data.codeLang === "svg" ? "svg" : "html",
                                    },
                                  };
                                  setMessages((prev) => [...prev, newMsg]);
                                } catch {
                                  setChatError("Nayi AI photo banate samay network error aaya, Sir.");
                                } finally {
                                  setIsSending(false);
                                  setVoiceState(
                                    (permissions.wakeWord || permissions.liveTalk) && permissions.microphone
                                      ? "wake"
                                      : "idle"
                                  );
                                }
                              }}
                            />
                          )}

                          {msg.actionLink && (
                            <a
                              href={msg.actionLink.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-2.5 inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-amber-500 px-3.5 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>{msg.actionLink.label}</span>
                            </a>
                          )}

                          {msg.alarmRef && (
                            <button
                              type="button"
                              onClick={() => downloadAlarmIcs(msg.alarmRef!)}
                              className="mt-2.5 inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                            >
                              <span>Add to Phone Calendar (.ics)</span>
                            </button>
                          )}

                          {/* Grounded web citations */}
                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/10 pt-2.5 text-xs text-[#9CA3AF]">
                              <span>Sources:</span>
                              {msg.sources.map((src) => (
                                <a
                                  key={src.url}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                                >
                                  <span className="max-w-[160px] truncate">{src.title}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ))}
                            </div>
                          )}

                          {/* Assistant actions */}
                          {msg.role === "assistant" && (
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleReplaySpeech(msg)}
                                className="inline-flex min-h-[30px] items-center gap-1.5 text-xs text-[#9CA3AF] transition-colors hover:text-amber-300 cursor-pointer"
                              >
                                {speakingMessageId === msg.id ? (
                                  <>
                                    <Square className="h-3 w-3 fill-current" />
                                    <span>Stop voice</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="h-3.5 w-3.5" />
                                    <span>Speak</span>
                                  </>
                                )}
                              </button>

                              {msg.suggestGameBuilder && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGameLabPrompt(msg.gamePromptHint || "");
                                    setActiveTab("games");
                                  }}
                                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 cursor-pointer"
                                >
                                  <Gamepad2 className="h-3.5 w-3.5" />
                                  <span>Open in App Lab</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}

                    {isSending && messages[messages.length - 1]?.role !== "assistant" && (
                      <div className="flex justify-start">
                        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#15181E] px-4 py-3 text-sm text-[#9CA3AF]">
                          <UltronOrb state="thinking" size="sm" />
                          <span>Ultron soch raha hai, Sir...</span>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {liveTranscript && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
                    “{liveTranscript}”
                  </div>
                )}

                {chatError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-300">
                    {chatError}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* Composer (2-row responsive layout: Send button is ALWAYS 100% visible on mobile) */}
            <div className="border-t border-white/10 bg-[#101318] px-3 py-2.5 lg:px-8">
              <div className="mx-auto max-w-3xl">
                {pendingImage && (
                  <div className="mb-2 flex items-center gap-3 rounded-xl border border-white/10 bg-[#15181E] p-2">
                    <img
                      src={pendingImage.previewUrl}
                      alt="Attached snapshot"
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                    <span className="flex-1 text-xs text-[#D1D5DB]">
                      Photo ready — sawal likhein ya seedha Send dabayein, Sir.
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingImage(null)}
                      aria-label="Remove photo"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    if (file.type.startsWith("video/")) {
                      setPendingMediaFile(file);
                      setActiveTab("media");
                      return;
                    }
                    if (file.type.startsWith("image/")) {
                      compressImageForVision(file)
                        .then((compressed) => {
                          setPendingImage(compressed);
                        })
                        .catch(() => {
                          setChatError("Photo load nahi ho paayi, Sir. Koi aur photo chunein.");
                        });
                    }
                  }}
                />

                {/* Row 1: Wide Input + ALWAYS-VISIBLE Send / Stop button */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendMessage();
                  }}
                  className="flex w-full items-center gap-2 rounded-2xl border border-white/15 bg-[#15181E] p-1.5 focus-within:border-amber-500/60"
                >
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Koi bhi sawal ya math likhein, Sir..."
                    className="min-h-[42px] min-w-0 flex-1 rounded-xl bg-[#15181E] px-3 text-sm text-white placeholder-[#6B7280] focus:outline-none disabled:opacity-50"
                  />

                  {isSending && !input.trim() && !pendingImage ? (
                    <button
                      type="button"
                      onClick={cancelActiveChat}
                      aria-label="Stop response"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/50 bg-amber-500/15 text-amber-300 transition-colors hover:bg-amber-500/25 cursor-pointer"
                    >
                      <Square className="h-4 w-4 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim() && !pendingImage}
                      aria-label="Send message"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-[#0D0F12] transition-colors hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                    >
                      <Send className="h-5 w-5" />
                    </button>
                  )}
                </form>

                {/* Row 2: Roomy quick tools strip (Gallery, Camera, Speak, Live Talk, Voice) */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 bg-[#15181E] px-2 text-xs font-medium text-[#D1D5DB] transition-colors hover:border-amber-500/40 hover:text-white cursor-pointer"
                    >
                      <ImageIcon className="h-4 w-4 text-amber-400" />
                      <span>Gallery</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleOpenCamera}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 bg-[#15181E] px-2 text-xs font-medium text-[#D1D5DB] transition-colors hover:border-amber-500/40 hover:text-white cursor-pointer"
                    >
                      <Camera className="h-4 w-4" />
                      <span className="hidden sm:inline">Camera</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleOrbClick}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
                        voiceState === "listening" && !permissions.liveTalk
                          ? "border-amber-400 bg-amber-500 text-[#0D0F12]"
                          : "border-white/10 bg-[#15181E] text-[#D1D5DB] hover:border-amber-500/40 hover:text-white"
                      }`}
                    >
                      {voiceState === "listening" && !permissions.liveTalk ? (
                        <MicOff className="h-4 w-4" />
                      ) : (
                        <Mic className="h-4 w-4 text-amber-400" />
                      )}
                      <span>{voiceState === "listening" && !permissions.liveTalk ? "Listening" : "Speak"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTogglePermission("liveTalk")}
                      title="Unlocked screen par door se bina button dabaye direct baat karein"
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
                        permissions.liveTalk && permissions.microphone
                          ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-300"
                          : "border-white/10 bg-[#15181E] text-[#D1D5DB] hover:border-amber-500/40 hover:text-white"
                      }`}
                    >
                      <AudioWaveform
                        className={`h-4 w-4 ${
                          permissions.liveTalk && permissions.microphone ? "text-emerald-400 animate-pulse" : "text-amber-400"
                        }`}
                      />
                      <span>{permissions.liveTalk && permissions.microphone ? "Live ON" : "Live Talk"}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    {voiceState === "speaking" ? (
                      <button
                        type="button"
                        onClick={() => {
                          stopSpeaking();
                          setSpeakingMessageId(null);
                          setVoiceState(
                            (permissions.wakeWord || permissions.liveTalk) && permissions.microphone
                              ? "wake"
                              : "idle"
                          );
                        }}
                        className="min-h-[36px] rounded-lg bg-[#15181E] px-2 font-medium text-amber-400 hover:underline cursor-pointer"
                      >
                        Stop voice
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setVoiceStudioOpen(true)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 bg-[#15181E] px-2 text-[#D1D5DB] hover:text-amber-300 cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                        <span className="max-w-[92px] truncate sm:max-w-none">
                          {activeVoiceLabel}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "media" && (
          <MediaStudioView
            isOnline={isOnline}
            initialFile={pendingMediaFile}
            onConsumeInitialFile={() => setPendingMediaFile(null)}
            initialFilter={pendingMediaFilter}
            onConsumeInitialFilter={() => setPendingMediaFilter(null)}
            onSendImageToChat={(base64, mimeType, previewUrl) => {
              setPendingImage({ base64, mimeType, previewUrl });
              setActiveTab("assistant");
            }}
          />
        )}

        {activeTab === "games" && (
          <GameLabView
            isOnline={isOnline}
            games={games}
            initialPrompt={gameLabPrompt}
            onConsumeInitialPrompt={() => setGameLabPrompt("")}
            onSaveGame={(g) => setGames((prev) => [g, ...prev].slice(0, 20))}
            onDeleteGame={(id) => setGames((prev) => prev.filter((g) => g.id !== id))}
          />
        )}

        {activeTab === "permissions" && (
          <PermissionsView
            permissions={permissions}
            statusMap={permissionStatusMap}
            onToggle={handleTogglePermission}
            feedback={permissionFeedback}
            torchOn={torchOn}
            networkLabel={networkLabel}
            onToggleTorch={async () => {
              const result = await setTorch(!torchOn);
              setTorchOn(!torchOn && result.ok);
              setPermissionFeedback(result.message);
            }}
            onChangeVolume={(percent) => {
              setSpeechVolume(percent);
              setPermissions((prev) => ({ ...prev, voiceVolume: percent }));
            }}
            onScreenBlackout={() => setScreenBlackout(true)}
            onToggleFullscreen={async () => {
              const res = await setFullscreen(!document.fullscreenElement);
              setPermissionFeedback(res.message);
            }}
            memories={memories}
            alarms={alarms}
            onAddMemory={(text) =>
              setMemories((prev) => [
                { id: `mem_${Date.now()}`, text, createdAt: Date.now() },
                ...prev,
              ].slice(0, 50))
            }
            onDeleteMemory={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
            onDeleteAlarm={(id) => setAlarms((prev) => prev.filter((a) => a.id !== id))}
          />
        )}

        {activeTab === "security" && (
          <SecurityView
            isOnline={isOnline}
            hasPin={Boolean(pinHash)}
            permissions={permissions}
            intruderLog={intruderLog}
            onSetPin={(hash) => {
              savePinHash(hash);
              setPinHash(hash);
            }}
            onLockNow={() => {
              stopSpeaking();
              stopRecognition();
              setIsLocked(true);
            }}
            onToggleIntruderAlert={() =>
              setPermissions((prev) => ({ ...prev, intruderAlert: !prev.intruderAlert }))
            }
            onClearIntruderLog={() => setIntruderLog([])}
            onClearHistory={() => {
              clearMessagesStorage();
              setMessages([]);
            }}
            onClearGames={() => {
              clearGamesStorage();
              setGames([]);
            }}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="grid h-16 shrink-0 grid-cols-5 items-center border-t border-white/10 bg-[#101318] pb-safe lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 bg-[#101318] text-[10.5px] font-medium transition-colors cursor-pointer ${
                active ? "text-amber-400" : "text-[#9CA3AF]"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Real Camera Vision Modal */}
      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(base64, mimeType, previewUrl) => {
          setPendingImage({ base64, mimeType, previewUrl });
          setActiveTab("assistant");
        }}
      />

      {/* Voice Studio Switcher Modal */}
      <VoiceStudioModal
        open={voiceStudioOpen}
        isOnline={isOnline}
        selectedVoice={permissions.voiceProfile}
        speechLang={permissions.speechLang}
        voiceReplyEnabled={permissions.voiceReply}
        onClose={() => setVoiceStudioOpen(false)}
        onSelectVoice={(voiceProfile) =>
          setPermissions((prev) => ({ ...prev, voiceProfile }))
        }
        onSelectSpeechLang={(speechLang) =>
          setPermissions((prev) => ({ ...prev, speechLang }))
        }
        onToggleVoiceReply={() => handleTogglePermission("voiceReply")}
      />
      {/* Live Alarm Ringing Banner */}
      {ringingAlarm && (
        <div className="fixed inset-x-3 top-4 z-[95] mx-auto max-w-md rounded-2xl border border-amber-400/60 bg-[#15181E] p-4 shadow-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-400">
            Ultron Alarm
          </p>
          <p className="mt-1 text-sm font-medium text-white">{ringingAlarm.label}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                setRingingAlarm(null);
              }}
              className="flex-1 min-h-[40px] rounded-xl bg-amber-500 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer"
            >
              Stop Alarm
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                const snooze: AlarmItem = {
                  id: `alm_${Date.now()}`,
                  label: `${ringingAlarm.label} (Snooze)`,
                  triggerAt: Date.now() + 5 * 60_000,
                  fired: false,
                };
                setAlarms((prev) => [snooze, ...prev].slice(0, 30));
                setRingingAlarm(null);
              }}
              className="flex-1 min-h-[40px] rounded-xl border border-white/15 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
            >
              Snooze 5 min
            </button>
          </div>
        </div>
      )}

      {/* In-App Screen Blackout ("Screen Band Karo" Mode) */}
      {screenBlackout && (
        <button
          type="button"
          onClick={() => setScreenBlackout(false)}
          aria-label="Wake screen"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black text-center cursor-pointer"
        >
          <span className="text-[11px] font-medium tracking-widest text-white/15 uppercase">
            Ultron Screen Off · Tap to wake
          </span>
        </button>
      )}
    </div>
  );
}
