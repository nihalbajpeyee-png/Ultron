import { useState } from "react";
import { Shield, Delete } from "lucide-react";
import { hashPin } from "../utils/storage";
import { playChime } from "../utils/audio";

interface LockScreenProps {
  pinHash: string;
  onUnlock: () => void;
  onFailedAttempt: (attempts: number) => void;
}

export function LockScreen({ pinHash, onUnlock, onFailedAttempt }: LockScreenProps) {
  const [digits, setDigits] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const verify = async (code: string) => {
    setChecking(true);
    const enteredHash = await hashPin(code);
    if (enteredHash === pinHash) {
      playChime("unlock");
      setError(null);
      setDigits("");
      setAttempts(0);
      onUnlock();
    } else {
      const next = attempts + 1;
      setAttempts(next);
      playChime("alert");
      setError(
        next >= 3
          ? `Wrong PIN (${next} attempts). Intruder alert logged.`
          : "Galat PIN. Dubara koshish karein."
      );
      setDigits("");
      onFailedAttempt(next);
    }
    setChecking(false);
  };

  const handleDigit = (d: string) => {
    if (checking || digits.length >= 4) return;
    setError(null);
    const next = digits + d;
    setDigits(next);
    if (next.length === 4) {
      verify(next);
    }
  };

  const handleBackspace = () => {
    if (checking) return;
    setDigits((prev) => prev.slice(0, -1));
  };

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0D0F12] px-6 py-8">
      <div className="flex w-full max-w-xs flex-col items-center">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <Shield className="h-7 w-7" />
        </div>

        <h1 className="font-display text-2xl font-semibold text-white">Ultron Locked</h1>
        <p className="mt-1 text-center text-sm text-[#9CA3AF]">
          Apna 4-digit PIN daalein
        </p>

        {/* PIN dots */}
        <div className="my-7 flex items-center gap-4" aria-label={`Entered ${digits.length} of 4 digits`}>
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={`h-3.5 w-3.5 rounded-full border transition-all duration-150 ${
                i < digits.length
                  ? "scale-110 border-amber-400 bg-amber-400"
                  : "border-white/25 bg-transparent"
              }`}
            />
          ))}
        </div>

        {error && (
          <p className="mb-4 min-h-[20px] text-center text-xs font-medium text-rose-400">
            {error}
          </p>
        )}

        <div className="grid w-full grid-cols-3 gap-3">
          {keys.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => handleDigit(k)}
              className="flex h-16 items-center justify-center rounded-2xl border border-white/10 bg-[#15181E] font-display text-2xl font-medium text-white transition-colors hover:bg-[#1E232C] active:scale-95 cursor-pointer tabular-nums"
            >
              {k}
            </button>
          ))}
          <div />
          <button
            type="button"
            onClick={() => handleDigit("0")}
            className="flex h-16 items-center justify-center rounded-2xl border border-white/10 bg-[#15181E] font-display text-2xl font-medium text-white transition-colors hover:bg-[#1E232C] active:scale-95 cursor-pointer tabular-nums"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Delete digit"
            className="flex h-16 items-center justify-center rounded-2xl border border-white/10 bg-[#15181E] text-[#D1D5DB] transition-colors hover:bg-[#1E232C] active:scale-95 cursor-pointer"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
