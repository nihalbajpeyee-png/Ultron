import { useState } from "react";
import {
  Shield,
  Lock,
  Wifi,
  WifiOff,
  Trash2,
  Camera,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Copy,
  Check,
  Plus,
} from "lucide-react";
import type { IntruderEvent, PermissionSettings } from "../types";
import { hashPin } from "../utils/storage";
import { PWAInstallButton } from "./PWAInstallButton";

interface GeneratedAppKey {
  id: string;
  label: string;
  value: string;
  createdAt: number;
}

const KEYS_STORAGE_ID = "ultron_generated_keys_v1";

function loadGeneratedKeys(): GeneratedAppKey[] {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE_ID);
    const parsed = raw ? (JSON.parse(raw) as GeneratedAppKey[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveGeneratedKeys(list: GeneratedAppKey[]) {
  try {
    localStorage.setItem(KEYS_STORAGE_ID, JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore storage quota errors
  }
}

function createSecureAppKey(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let token = "";
  for (const b of bytes) token += chars[b % chars.length];
  return `ult_live_${token}`;
}

interface SecurityViewProps {
  isOnline: boolean;
  hasPin: boolean;
  permissions: PermissionSettings;
  intruderLog: IntruderEvent[];
  onSetPin: (hash: string | null) => void;
  onLockNow: () => void;
  onToggleIntruderAlert: () => void;
  onClearIntruderLog: () => void;
  onClearHistory: () => void;
  onClearGames: () => void;
}

export function SecurityView({
  isOnline,
  hasPin,
  permissions,
  intruderLog,
  onSetPin,
  onLockNow,
  onToggleIntruderAlert,
  onClearIntruderLog,
  onClearHistory,
  onClearGames,
}: SecurityViewProps) {
  const [pinInput, setPinInput] = useState("");
  const [confirmInput, setConfirmInput] = useState("");
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [appKeys, setAppKeys] = useState<GeneratedAppKey[]>(() => loadGeneratedKeys());
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  const handleGenerateKey = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newKeyLabel.trim() || `My App Key #${appKeys.length + 1}`;
    const entry: GeneratedAppKey = {
      id: `key_${Date.now()}`,
      label,
      value: createSecureAppKey(),
      createdAt: Date.now(),
    };
    const next = [entry, ...appKeys].slice(0, 20);
    setAppKeys(next);
    saveGeneratedKeys(next);
    setNewKeyLabel("");
  };

  const handleCopyKey = async (entry: GeneratedAppKey) => {
    try {
      await navigator.clipboard.writeText(entry.value);
      setCopiedKeyId(entry.id);
      setTimeout(() => setCopiedKeyId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleDeleteKey = (id: string) => {
    const next = appKeys.filter((k) => k.id !== id);
    setAppKeys(next);
    saveGeneratedKeys(next);
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMessage(null);
    setPinError(null);
    if (!/^\d{4}$/.test(pinInput)) {
      setPinError("Exactly 4 digits (0-9) ka PIN daalein.");
      return;
    }
    if (pinInput !== confirmInput) {
      setPinError("Dono PIN match nahi kar rahe.");
      return;
    }
    const hashed = await hashPin(pinInput);
    onSetPin(hashed);
    setPinInput("");
    setConfirmInput("");
    setPinMessage("PIN lock save ho gaya! Ab Ultron protected hai.");
  };

  const handleRemovePin = () => {
    onSetPin(null);
    setPinMessage("PIN lock hata diya gaya.");
    setPinError(null);
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="font-display text-xl font-semibold text-white lg:text-2xl">
            Security & Privacy
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Apne Ultron AI ko 4-digit PIN, intruder alert, aur local privacy controls se safe rakhein.
          </p>
        </div>

        {/* Status overview */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-[#15181E] p-4">
            <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              {isOnline ? (
                <Wifi className="h-4 w-4 text-emerald-400" />
              ) : (
                <WifiOff className="h-4 w-4 text-amber-400" />
              )}
              <span>Connection</span>
            </div>
            <p className="mt-2 font-display text-lg font-semibold text-white">
              {isOnline ? "Online" : "Offline"}
            </p>
            <p className="text-xs text-[#9CA3AF]">
              {isOnline ? "Net ON hai — AI ready" : "Data ON hone par chalega"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#15181E] p-4">
            <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              <Lock className="h-4 w-4 text-amber-400" />
              <span>App PIN Lock</span>
            </div>
            <p className="mt-2 font-display text-lg font-semibold text-white">
              {hasPin ? "Enabled" : "Not Set"}
            </p>
            <p className="text-xs text-[#9CA3AF]">
              {hasPin ? "SHA-256 encrypted locally" : "4-digit PIN set karein"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#15181E] p-4">
            <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              <Camera className="h-4 w-4 text-amber-400" />
              <span>Intruder Alerts</span>
            </div>
            <p className="mt-2 font-display text-lg font-semibold text-white tabular-nums">
              {intruderLog.length}
            </p>
            <p className="text-xs text-[#9CA3AF]">
              {permissions.intruderAlert ? "Monitoring ON" : "Monitoring OFF"}
            </p>
          </div>
        </div>

        {/* App PIN Setup */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                In-App PIN Lock
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Koi aur Ultron AI kholkar aapki chats ya games na dekh paaye.
              </p>
            </div>
            {hasPin && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onLockNow}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>Lock Now</span>
                </button>
                <button
                  type="button"
                  onClick={handleRemovePin}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-white/15 px-3 text-xs font-medium text-[#D1D5DB] hover:bg-white/10 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleSavePin} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder={hasPin ? "New 4-digit PIN" : "Enter 4-digit PIN"}
              className="min-h-[44px] rounded-xl border border-white/10 bg-[#0D0F12] px-3.5 text-sm text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none tabular-nums"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="Confirm PIN"
              className="min-h-[44px] rounded-xl border border-white/10 bg-[#0D0F12] px-3.5 text-sm text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none tabular-nums"
            />
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white/10 px-5 text-sm font-medium text-white transition-colors hover:bg-white/15 cursor-pointer"
            >
              {hasPin ? "Update PIN" : "Set PIN"}
            </button>
          </form>

          {pinError && <p className="mt-2.5 text-xs font-medium text-rose-400">{pinError}</p>}
          {pinMessage && (
            <p className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {pinMessage}
            </p>
          )}
        </section>

        {/* Intruder Alert */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Intruder Alert
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                3 baar galat PIN daalne par alert log karega (aur Camera ON ho to local warning photo save karega).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={permissions.intruderAlert}
              aria-label="Toggle Intruder Alert"
              onClick={onToggleIntruderAlert}
              className={`relative flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors duration-200 cursor-pointer ${
                permissions.intruderAlert ? "bg-amber-500" : "bg-[#262B35]"
              }`}
            >
              <span
                className={`h-6 w-6 rounded-full bg-white shadow transition-transform duration-200 ${
                  permissions.intruderAlert ? "translate-x-6" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {intruderLog.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D1D5DB]">Recent Events</span>
                <button
                  type="button"
                  onClick={onClearIntruderLog}
                  className="text-xs text-[#9CA3AF] hover:text-rose-400 cursor-pointer"
                >
                  Clear log
                </button>
              </div>
              {intruderLog.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center gap-3 rounded-xl border border-white/8 bg-[#0D0F12] p-2.5"
                >
                  {ev.snapshotDataUrl ? (
                    <img
                      src={ev.snapshotDataUrl}
                      alt="Intruder snapshot"
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-rose-500/10 text-rose-400">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 text-xs">
                    <p className="font-medium text-white">
                      {ev.attempts} wrong PIN attempts
                    </p>
                    <p className="text-[#9CA3AF] tabular-nums">
                      {new Date(ev.timestamp).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Personal App Key Generator */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Personal App Key Generator
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                Apne khud ke apps, games ya backend projects ke liye secure access keys generate karein (Google/Gemini cloud keys sirf Google AI Studio mein banti hain).
              </p>
            </div>
          </div>

          <form onSubmit={handleGenerateKey} className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              maxLength={40}
              value={newKeyLabel}
              onChange={(e) => setNewKeyLabel(e.target.value)}
              placeholder="Project / Game name (e.g. Subway Game)"
              className="min-h-[42px] flex-1 rounded-xl border border-white/10 bg-[#0D0F12] px-3.5 text-xs text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Generate Key</span>
            </button>
          </form>

          {appKeys.length > 0 && (
            <div className="space-y-2">
              {appKeys.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0D0F12] px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white truncate">{item.label}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-amber-300 truncate">
                      {item.value.slice(0, 16)}••••••{item.value.slice(-6)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyKey(item)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-white/10 px-2.5 text-[11px] font-medium text-[#E5E7EB] hover:bg-white/10 cursor-pointer"
                    >
                      {copiedKeyId === item.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedKeyId === item.id ? "Copied" : "Copy"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteKey(item.id)}
                      aria-label={`Delete ${item.label}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B7280] hover:bg-white/10 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* About & Connectivity */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-5 space-y-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/assets/aistudio/image_c33d5545_dcfc0c31.jpg"
              alt="Ultron AI Logo"
              className="h-14 w-14 shrink-0 rounded-2xl border border-white/10 object-cover"
            />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                About Ultron AI & Mobile Install
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Founder: <strong className="font-medium text-white">NIHAL BAJPEYEE</strong> · Created: <strong className="font-medium text-white">25/12/2026</strong>
              </p>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-[#9CA3AF]">
            Download / Install karne ke baad mobile home screen par yahi Ultron AI logo dikhega, aur jab bhi aapka phone Wi-Fi ya Mobile Data (4G/5G) se juda hoga, Ultron seedha online kaam karega.
          </p>
          <div className="max-w-xs">
            <PWAInstallButton />
          </div>
        </section>

        {/* Data Cleanup */}
        <section className="rounded-2xl border border-white/10 bg-[#15181E] p-5">
          <h2 className="font-display text-base font-semibold text-white">
            Local Privacy Controls
          </h2>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">
            Aapki chat history aur saved games sirf aapke device ke browser mein stored hain.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#E5E7EB] hover:border-rose-400/50 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              <span>Clear Chat History</span>
            </button>
            <button
              type="button"
              onClick={onClearGames}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#E5E7EB] hover:border-rose-400/50 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              <span>Clear Saved Games</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
