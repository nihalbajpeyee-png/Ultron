import type { VoiceState } from "../types";

interface UltronOrbProps {
  state: VoiceState;
  size?: "sm" | "lg";
  onClick?: () => void;
  disabled?: boolean;
}

const STATE_LABEL: Record<VoiceState, string> = {
  idle: "Tap to speak",
  wake: 'Listening for "Hey Ultron"',
  listening: "Listening...",
  thinking: "Thinking...",
  speaking: "Speaking...",
};

export function UltronOrb({ state, size = "lg", onClick, disabled }: UltronOrbProps) {
  const isLg = size === "lg";
  const ringClass =
    state === "listening"
      ? "border-amber-400/70 scale-105"
      : state === "speaking"
      ? "border-amber-500/80 scale-105"
      : state === "thinking"
      ? "border-amber-400/50"
      : state === "wake"
      ? "border-emerald-400/50"
      : "border-white/15";

  const coreClass =
    state === "listening"
      ? "from-amber-400 to-amber-600 shadow-[0_0_48px_rgba(245,158,11,0.45)]"
      : state === "speaking"
      ? "from-amber-300 to-orange-600 shadow-[0_0_52px_rgba(245,158,11,0.5)]"
      : state === "thinking"
      ? "from-amber-500 to-amber-700 shadow-[0_0_32px_rgba(245,158,11,0.3)]"
      : state === "wake"
      ? "from-emerald-500/90 to-teal-700 shadow-[0_0_32px_rgba(16,185,129,0.28)]"
      : "from-[#272C36] to-[#171A21] shadow-[0_12px_36px_rgba(0,0,0,0.45)]";

  return (
    <div className="flex flex-col items-center gap-3 select-none">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={STATE_LABEL[state]}
        className={`group relative flex items-center justify-center rounded-full transition-transform duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-50 ${
          isLg ? "h-32 w-32" : "h-14 w-14"
        } ${onClick && !disabled ? "cursor-pointer active:scale-95" : "cursor-default"}`}
      >
        {/* Outer precision ring */}
        <span
          className={`absolute inset-0 rounded-full border transition-all duration-300 motion-reduce:transition-none ${ringClass} ${
            state === "thinking" ? "animate-spin motion-reduce:animate-none border-dashed" : ""
          } ${
            state === "listening" || state === "speaking"
              ? "animate-pulse motion-reduce:animate-none"
              : ""
          }`}
        />

        {/* Secondary geometric ring */}
        {isLg && (
          <span
            className={`absolute inset-3 rounded-full border border-white/10 transition-transform duration-300 ${
              state === "listening" || state === "speaking" ? "scale-105 border-amber-400/30" : ""
            }`}
          />
        )}

        {/* Inner Core */}
        <span
          className={`relative flex items-center justify-center rounded-full bg-gradient-to-br transition-all duration-300 ${coreClass} ${
            isLg ? "h-20 w-20" : "h-10 w-10"
          }`}
        >
          <svg
            viewBox="0 0 48 48"
            className={isLg ? "h-10 w-10 text-white" : "h-5 w-5 text-white"}
            fill="none"
            aria-hidden="true"
          >
            <circle cx="24" cy="24" r="14" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
            <path
              d="M15 24h3l3-7 6 14 3-7h3"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {isLg && (
        <p className="text-xs font-medium tracking-wide text-[#9CA3AF]">
          {STATE_LABEL[state]}
        </p>
      )}
    </div>
  );
}
