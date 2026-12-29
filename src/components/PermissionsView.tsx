import {
  Mic,
  Camera,
  MapPin,
  Bell,
  Volume2,
  AudioWaveform,
  Sun,
  Lock,
  AlertCircle,
  Flashlight,
  Moon,
  Maximize2,
  Wifi,
  Plane,
  Radio,
  Bluetooth,
} from "lucide-react";
import type { AlarmItem, MemoryItem, PermissionSettings, PermissionState } from "../types";
import { AlarmsMemoryCard } from "./AlarmsMemoryCard";

export type BooleanPermissionKey = Exclude<
  keyof PermissionSettings,
  "voiceProfile" | "speechLang" | "voiceVolume"
>;

interface PermissionsViewProps {
  permissions: PermissionSettings;
  statusMap: Record<BooleanPermissionKey, PermissionState>;
  onToggle: (key: BooleanPermissionKey) => void;
  feedback: string | null;
  torchOn: boolean;
  networkLabel: string;
  onToggleTorch: () => void;
  onChangeVolume: (percent: number) => void;
  onScreenBlackout: () => void;
  onToggleFullscreen: () => void;
  memories: MemoryItem[];
  alarms: AlarmItem[];
  onAddMemory: (text: string) => void;
  onDeleteMemory: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
}

const STATUS_LABEL: Record<PermissionState, { text: string; color: string }> = {
  on: { text: "Active", color: "text-emerald-400" },
  off: { text: "Off", color: "text-[#9CA3AF]" },
  blocked: { text: "Blocked in browser", color: "text-rose-400" },
  unsupported: { text: "Not supported", color: "text-[#6B7280]" },
  restricted: { text: "Device restricted", color: "text-amber-400" },
};

export function PermissionsView({
  permissions,
  statusMap,
  onToggle,
  feedback,
  torchOn,
  networkLabel,
  onToggleTorch,
  onChangeVolume,
  onScreenBlackout,
  onToggleFullscreen,
  memories,
  alarms,
  onAddMemory,
  onDeleteMemory,
  onDeleteAlarm,
}: PermissionsViewProps) {
  const controls: Array<{
    key: Exclude<BooleanPermissionKey, "intruderAlert">;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: "microphone",
      title: "Microphone (Tap-to-Speak)",
      desc: "Default OFF rehta hai. Sirf mic button dabane par on hota hai aur bolne ke baad turant band ho jata hai.",
      icon: Mic,
    },
    {
      key: "wakeWord",
      title: 'Far-Field "Hey Ultron" Mode',
      desc: 'Default OFF (battery safe). ON karne par app khuli hone par door ki awaaz (auto-gain boost) sunkar bolega: "Ji Sir, main yahin hoon!"',
      icon: AudioWaveform,
    },
    {
      key: "liveTalk",
      title: "Live Talk (Hands-Free Continuous)",
      desc: "Unlocked screen par app khuli hone par bina 'Hey Ultron' bole door se ya pass se direct baat karein — Ultron sunkar turant jawab dega aur fir se sunne lagega.",
      icon: Radio,
    },
    {
      key: "voiceReply",
      title: "Voice Reply (Human TTS)",
      desc: "Ultron har jawab ko natural human ya deep male voice mein bolkar sunayega.",
      icon: Volume2,
    },
    {
      key: "camera",
      title: "Camera Vision & Torch",
      desc: "Math copy, object, intruder snapshot aur Flashlight (Torch) control ke liye camera.",
      icon: Camera,
    },
    {
      key: "location",
      title: "Location",
      desc: "Weather aur aas-paas ki jagah batane ke liye.",
      icon: MapPin,
    },
    {
      key: "notifications",
      title: "Notifications",
      desc: "Alerts aur security notifications bhejne ke liye.",
      icon: Bell,
    },
    {
      key: "screenAwake",
      title: "Keep Screen Awake",
      desc: "Use karte samay phone screen band na ho.",
      icon: Sun,
    },
  ];

  const osRestrictedItems = [
    {
      icon: Plane,
      label: "Flight Mode",
      note: "Browser OS security ke karan Flight Mode toggle nahi kar sakta — Quick Settings se karein.",
    },
    {
      icon: Wifi,
      label: "Wi-Fi & Mobile Data Switch",
      note: "Ultron aapke active Mobile Data / Wi-Fi se khud juda rehta hai, par radio switch Android OS se hota hai.",
    },
    {
      icon: Radio,
      label: "Hotspot",
      note: "Mobile Hotspot ON/OFF sirf Android Quick Settings ya native Android app kar sakti hai.",
    },
    {
      icon: Bluetooth,
      label: "Bluetooth & OS Volume",
      note: "System Bluetooth aur phone ringer slider browser se lock hota hai; upar Ultron voice volume control 0–100% live hai.",
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 py-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-white lg:text-2xl">
            Permissions & Device Control
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Voice ya button se Torch, Voice Volume, Screen Blackout aur har browser permission turant control karein.
          </p>
        </div>

        {feedback && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{feedback}</span>
          </div>
        )}

        {/* Instant Working Browser Device Controls */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-4 lg:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Live Device Controls</h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Wifi className="h-3.5 w-3.5" />
              <span>{networkLabel}</span>
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={onToggleTorch}
              className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer ${
                torchOn
                  ? "border-amber-400 bg-amber-500 text-[#0D0F12]"
                  : "border-white/10 bg-[#0D0F12] text-[#E5E7EB] hover:border-amber-500/40"
              }`}
            >
              <Flashlight className="h-4 w-4" />
              <span>{torchOn ? "Torch ON" : "Torch OFF"}</span>
            </button>

            <button
              type="button"
              onClick={onScreenBlackout}
              className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0D0F12] px-3 text-sm font-medium text-[#E5E7EB] transition-colors hover:border-amber-500/40 cursor-pointer"
            >
              <Moon className="h-4 w-4 text-amber-400" />
              <span>Screen Band</span>
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0D0F12] px-3 text-sm font-medium text-[#E5E7EB] transition-colors hover:border-amber-500/40 cursor-pointer"
            >
              <Maximize2 className="h-4 w-4 text-amber-400" />
              <span>Fullscreen</span>
            </button>
          </div>

          {/* Voice Volume Control */}
          <div className="space-y-2 rounded-xl border border-white/8 bg-[#0D0F12] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-white">
                <Volume2 className="h-4 w-4 text-amber-400" />
                <span>Ultron Voice Volume</span>
              </span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                {permissions.voiceVolume}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={permissions.voiceVolume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label="Ultron voice volume"
              className="h-2 w-full accent-amber-500 cursor-pointer"
            />
            <p className="text-[11px] text-[#9CA3AF]">
              Voice command try karein: “Torch jala do”, “Awaaz 50% kar do”, “Screen band karo”, “Battery kitni hai”, “Media Studio kholo”.
            </p>
          </div>
        </section>

        {/* Memory (Yaddash) & Alarms */}
        <AlarmsMemoryCard
          memories={memories}
          alarms={alarms}
          onAddMemory={onAddMemory}
          onDeleteMemory={onDeleteMemory}
          onDeleteAlarm={onDeleteAlarm}
        />

        {/* Real interactive browser permissions */}
        <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/10 bg-[#15181E]">
          {controls.map((item) => {
            const Icon = item.icon;
            const enabled = permissions[item.key];
            const state = statusMap[item.key];
            const meta = STATUS_LABEL[state];
            const isDisabled = state === "unsupported";

            return (
              <div
                key={item.key}
                className="flex min-h-[72px] items-center justify-between gap-4 px-4 py-3.5 lg:px-5"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      enabled && state === "on"
                        ? "bg-amber-500/15 text-amber-400"
                        : "bg-white/5 text-[#9CA3AF]"
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-medium text-white">{item.title}</h2>
                      <span className="text-[#4B5563]" aria-hidden="true">·</span>
                      <span className={`text-xs font-medium ${meta.color}`}>{meta.text}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#9CA3AF]">{item.desc}</p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`Toggle ${item.title}`}
                  disabled={isDisabled}
                  onClick={() => onToggle(item.key)}
                  className={`relative flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-40 cursor-pointer ${
                    enabled ? "bg-amber-500" : "bg-[#262B35]"
                  }`}
                >
                  <span
                    className={`h-6 w-6 rounded-full bg-white shadow transition-transform duration-200 ${
                      enabled ? "translate-x-6" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        {/* Honest OS-Restricted Hardware Controls */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-5 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
              <Lock className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-white">
                  System Hardware Controls & Lock Screen
                </h2>
                <span className="text-[#4B5563]" aria-hidden="true">·</span>
                <span className="text-xs font-medium text-amber-400">Device restricted</span>
              </div>
              <p className="text-xs leading-relaxed text-[#9CA3AF]">
                Android aur iOS browser security rules ki wajah se koi bhi web app neeche diye gaye system switches directly ON/OFF nahi kar sakti. Voice bolne par Ultron aapko clear guide karta hai — aur real native Android switches ke liye aap App Lab / GitHub se native APK wrap kar sakte hain.
              </p>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {osRestrictedItems.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-xl border border-white/8 bg-[#0D0F12] p-3"
                >
                  <div className="flex items-center gap-2 text-xs font-medium text-white">
                    <Icon className="h-3.5 w-3.5 text-amber-400" />
                    <span>{item.label}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#9CA3AF]">{item.note}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
