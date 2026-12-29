import type {
  AlarmItem,
  ChatMessage,
  IntruderEvent,
  MemoryItem,
  PermissionSettings,
  SavedGame,
} from "../types";

const KEYS = {
  messages: "ultron_messages_v1",
  games: "ultron_games_v1",
  permissions: "ultron_permissions_v2",
  pinHash: "ultron_pin_hash_v1",
  intruderLog: "ultron_intruder_log_v1",
  memories: "ultron_memory_v1",
  alarms: "ultron_alarms_v1",
};

export const DEFAULT_PERMISSIONS: PermissionSettings = {
  microphone: false, // Mic stays OFF until user taps to speak
  camera: false,
  location: false,
  notifications: false,
  voiceReply: true,
  wakeWord: false, // Never runs 24/7 by default
  liveTalk: false, // Hands-free unlocked-screen continuous talk (user toggles ON)
  screenAwake: false,
  intruderAlert: false,
  voiceProfile: "commander",
  speechLang: "en-IN",
  voiceVolume: 50,
};

function safeGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeSet(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMessages(): ChatMessage[] {
  const list = safeGet<ChatMessage[]>(KEYS.messages, []);
  return Array.isArray(list) ? list.slice(-50) : [];
}

export function saveMessages(messages: ChatMessage[]) {
  const slim = messages.slice(-50).map((m) => ({
    ...m,
    imagePreviewUrl:
      m.imagePreviewUrl && m.imagePreviewUrl.length > 100000 ? undefined : m.imagePreviewUrl,
    generatedImage:
      m.generatedImage && m.generatedImage.dataUrl.length > 220000
        ? undefined
        : m.generatedImage,
  }));
  safeSet(KEYS.messages, slim);
}

export function clearMessagesStorage() {
  try {
    localStorage.removeItem(KEYS.messages);
  } catch {
    // ignore
  }
}

export function loadGames(): SavedGame[] {
  const list = safeGet<SavedGame[]>(KEYS.games, []);
  return Array.isArray(list) ? list.slice(0, 20) : [];
}

export function saveGames(games: SavedGame[]) {
  safeSet(KEYS.games, games.slice(0, 20));
}

export function clearGamesStorage() {
  try {
    localStorage.removeItem(KEYS.games);
  } catch {
    // ignore
  }
}

const VOLUME_50_MIGRATION_KEY = "ultron_vol_50_migrated_v1";

export function loadPermissions(): PermissionSettings {
  const saved = safeGet<Partial<PermissionSettings>>(KEYS.permissions, {});
  const merged: PermissionSettings = {
    ...DEFAULT_PERMISSIONS,
    ...saved,
  };
  try {
    if (!localStorage.getItem(VOLUME_50_MIGRATION_KEY)) {
      if (typeof saved.voiceVolume !== "number" || saved.voiceVolume > 50) {
        merged.voiceVolume = 50;
        savePermissions(merged);
      }
      localStorage.setItem(VOLUME_50_MIGRATION_KEY, "1");
    }
  } catch {
    // ignore storage errors
  }
  return merged;
}

export function savePermissions(settings: PermissionSettings) {
  safeSet(KEYS.permissions, settings);
}

export function loadPinHash(): string | null {
  try {
    return localStorage.getItem(KEYS.pinHash);
  } catch {
    return null;
  }
}

export function savePinHash(hash: string | null) {
  try {
    if (hash) {
      localStorage.setItem(KEYS.pinHash, hash);
    } else {
      localStorage.removeItem(KEYS.pinHash);
    }
  } catch {
    // ignore
  }
}

export function loadIntruderLog(): IntruderEvent[] {
  return safeGet<IntruderEvent[]>(KEYS.intruderLog, []).slice(0, 10);
}

export function saveIntruderLog(events: IntruderEvent[]) {
  safeSet(KEYS.intruderLog, events.slice(0, 10));
}

export function loadMemories(): MemoryItem[] {
  const list = safeGet<MemoryItem[]>(KEYS.memories, []);
  return Array.isArray(list) ? list.slice(0, 50) : [];
}

export function saveMemories(memories: MemoryItem[]) {
  safeSet(KEYS.memories, memories.slice(0, 50));
}

export function loadAlarms(): AlarmItem[] {
  const list = safeGet<AlarmItem[]>(KEYS.alarms, []);
  return Array.isArray(list) ? list.slice(0, 30) : [];
}

export function saveAlarms(alarms: AlarmItem[]) {
  safeSet(KEYS.alarms, alarms.slice(0, 30));
}

export async function hashPin(pin: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(`ultron-pin:${pin}`);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `fb_${pin.split("").reverse().join("")}_${pin.length}`;
}
