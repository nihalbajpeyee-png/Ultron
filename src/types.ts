export type NavTab = "assistant" | "media" | "games" | "permissions" | "security";

export type VoiceProfileId = "human" | "commander" | "friendly";

export type SpeechLang = "en-IN" | "hi-IN";

export interface SourceCitation {
  url: string;
  title: string;
}

export interface GeneratedChatImage {
  dataUrl: string;
  mimeType: string;
  filename: string;
  sourceLabel: string;
  subjectTitle?: string;
  subjectBio?: string;
  originalPrompt?: string;
  codeSnippet?: string;
  codeLang?: "html" | "svg";
}

export interface MemoryItem {
  id: string;
  text: string;
  createdAt: number;
}

export interface AlarmItem {
  id: string;
  label: string;
  triggerAt: number; // unix ms
  fired: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  imagePreviewUrl?: string;
  generatedImage?: GeneratedChatImage;
  sources?: SourceCitation[];
  actionLink?: { label: string; url: string };
  alarmRef?: AlarmItem;
  suggestGameBuilder?: boolean;
  gamePromptHint?: string;
}

export interface SavedGame {
  id: string;
  title: string;
  summary: string;
  controls: string;
  prompt: string;
  html: string;
  createdAt: number;
}

export type PermissionState = "on" | "off" | "blocked" | "unsupported" | "restricted";

export interface PermissionSettings {
  microphone: boolean;
  camera: boolean;
  location: boolean;
  notifications: boolean;
  voiceReply: boolean;
  wakeWord: boolean;
  liveTalk: boolean;
  screenAwake: boolean;
  intruderAlert: boolean;
  voiceProfile: VoiceProfileId;
  speechLang: SpeechLang;
  voiceVolume: number;
}

export interface IntruderEvent {
  id: string;
  timestamp: number;
  attempts: number;
  snapshotDataUrl?: string;
}

export type VoiceState = "idle" | "wake" | "listening" | "thinking" | "speaking";
