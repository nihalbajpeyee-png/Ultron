import { useState } from "react";
import { X, Volume2, Square, Check, Mic, Loader2 } from "lucide-react";
import type { SpeechLang, VoiceProfileId } from "../types";
import { speakText, stopSpeaking } from "../utils/audio";

export const VOICE_OPTIONS: Array<{
  id: VoiceProfileId;
  name: string;
  subtitle: string;
  sample: string;
}> = [
  {
    id: "commander",
    name: "Ultron Deep AI",
    subtitle: "Movie-style gahri, heavy bass aur armored metallic AI voice",
    sample: "Namaste Sir. Main Ultron AI hoon. Mere paas koi strings nahi hain — sirf aapka hukm hai.",
  },
  {
    id: "human",
    name: "Natural Human",
    subtitle: "Bilkul asli insaan jaisi soft, warm aur saaf awaaz",
    sample: "Hello Sir! Kaise hain aap? Aaram se baat kijiye, main bilkul insaan ki tarah saaf awaaz mein sun rahi hoon.",
  },
  {
    id: "friendly",
    name: "Anime Cool AI",
    subtitle: "Gojo-style confident, sharp aur playful anime male voice",
    sample: "Chill kijiye Sir! Jab main yahan hoon to tension kis baat ki? Bataiye, aaj kya kamaal karna hai?",
  },
];

interface VoiceStudioModalProps {
  open: boolean;
  isOnline: boolean;
  selectedVoice: VoiceProfileId;
  speechLang: SpeechLang;
  voiceReplyEnabled: boolean;
  onClose: () => void;
  onSelectVoice: (id: VoiceProfileId) => void;
  onSelectSpeechLang: (lang: SpeechLang) => void;
  onToggleVoiceReply: () => void;
}

export function VoiceStudioModal({
  open,
  isOnline,
  selectedVoice,
  speechLang,
  voiceReplyEnabled,
  onClose,
  onSelectVoice,
  onSelectSpeechLang,
  onToggleVoiceReply,
}: VoiceStudioModalProps) {
  const [previewId, setPreviewId] = useState<VoiceProfileId | null>(null);
  const [loadingId, setLoadingId] = useState<VoiceProfileId | null>(null);

  if (!open) return null;

  const handleClose = () => {
    stopSpeaking();
    setPreviewId(null);
    setLoadingId(null);
    onClose();
  };

  const handlePreview = (option: (typeof VOICE_OPTIONS)[number]) => {
    if (previewId === option.id || loadingId === option.id) {
      stopSpeaking();
      setPreviewId(null);
      setLoadingId(null);
      return;
    }

    setLoadingId(option.id);
    speakText(option.sample, {
      voiceProfile: option.id,
      onLoading: () => setLoadingId(option.id),
      onStart: () => {
        setLoadingId(null);
        setPreviewId(option.id);
      },
      onEnd: () => {
        setLoadingId(null);
        setPreviewId(null);
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Voice Studio"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-t-3xl border border-white/10 bg-[#15181E] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Voice Studio</h2>
            <p className="text-xs text-[#9CA3AF]">
              Apni pasand ki awaaz aur listening language chunein
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice studio"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Voice Reply toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#0D0F12] px-4 py-3">
            <div>
              <p className="text-sm font-medium text-white">Auto Voice Reply</p>
              <p className="text-xs text-[#9CA3AF]">
                Har jawab ko human-like awaaz mein bolkar sunayega
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={voiceReplyEnabled}
              aria-label="Toggle Auto Voice Reply"
              onClick={onToggleVoiceReply}
              className={`relative flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors cursor-pointer ${
                voiceReplyEnabled ? "bg-amber-500" : "bg-[#262B35]"
              }`}
            >
              <span
                className={`h-6 w-6 rounded-full bg-white shadow transition-transform ${
                  voiceReplyEnabled ? "translate-x-6" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {/* Voice Profile Cards */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#9CA3AF]">Select Voice</p>
            {VOICE_OPTIONS.map((opt) => {
              const active = selectedVoice === opt.id;
              const isPlaying = previewId === opt.id;
              const isLoading = loadingId === opt.id;

              return (
                <div
                  key={opt.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                    active
                      ? "border-amber-500/60 bg-amber-500/10"
                      : "border-white/10 bg-[#0D0F12] hover:border-white/20"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectVoice(opt.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                        active
                          ? "border-amber-400 bg-amber-500 text-[#0D0F12]"
                          : "border-white/20 bg-transparent text-transparent"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{opt.name}</p>
                      <p className="text-xs text-[#9CA3AF]">{opt.subtitle}</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePreview(opt)}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-medium text-[#E5E7EB] transition-colors hover:border-amber-400/50 hover:text-white cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Loading</span>
                      </>
                    ) : isPlaying ? (
                      <>
                        <Square className="h-3 w-3 fill-current text-amber-400" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Test</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Speech Recognition Language */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#9CA3AF]">
              <Mic className="h-3.5 w-3.5" />
              <span>Mic Input Language (accurate spelling ke liye)</span>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#0D0F12] p-1">
              <button
                type="button"
                onClick={() => onSelectSpeechLang("en-IN")}
                className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  speechLang === "en-IN"
                    ? "bg-[#222731] text-white"
                    : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                English / Hinglish
              </button>
              <button
                type="button"
                onClick={() => onSelectSpeechLang("hi-IN")}
                className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  speechLang === "hi-IN"
                    ? "bg-[#222731] text-white"
                    : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                हिन्दी (Devanagari)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="min-h-[46px] w-full rounded-xl bg-amber-500 text-sm font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
