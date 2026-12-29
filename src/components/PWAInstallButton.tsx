import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (isInstalled) return null;

  const handleInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
      return;
    }
    setShowGuide(true);
  };

  if (!deferredPrompt && !isIOS && compact) return null;

  return (
    <>
      <button
        type="button"
        onClick={handleInstall}
        className={
          compact
            ? "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 px-2.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 cursor-pointer whitespace-nowrap"
            : "flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3 text-xs font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 cursor-pointer"
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{compact ? "Install" : "Install App (Logo)"}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#15181E] p-5 text-left shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/aistudio/image_c33d5545_dcfc0c31.jpg"
                  alt="Ultron AI Logo"
                  className="h-12 w-12 rounded-xl object-cover border border-white/10"
                />
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Install Ultron AI
                  </h3>
                  <p className="text-xs text-[#9CA3AF]">Mobile Home Screen App</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-[#D1D5DB]">
              {isIOS
                ? "Safari toolbar mein Share button dabayein, phir “Add to Home Screen” chunein."
                : "Chrome mein upar Menu (⋮) dabayein aur “Add to Home screen” / “Install app” select karein."}
            </p>
            <p className="mt-2 text-[11px] text-[#9CA3AF]">
              Install hone ke baad mobile par aapka naya Ultron AI logo dikhega aur yeh hamesha aapke Mobile Data / Wi-Fi se seedha connect rahega.
            </p>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 min-h-[40px] w-full rounded-xl bg-amber-500 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer"
            >
              Samajh gaya
            </button>
          </div>
        </div>
      )}
    </>
  );
}
