import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, X, Check } from "lucide-react";

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (base64Data: string, mimeType: string, previewUrl: string) => void;
}

export function CameraModal({ open, onClose, onCapture }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [error, setError] = useState<string | null>(null);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      setSnapshotUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Is browser mein camera access supported nahi hai.");
        return;
      }
      setStarting(true);
      setError(null);
      stopStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        setError("Camera permission deny hai ya camera available nahi hai. Permissions tab mein ON karein.");
      } finally {
        if (!cancelled) setStarting(false);
      }
    }

    if (!snapshotUrl) {
      startCamera();
    }

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, snapshotUrl]);

  if (!open) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const maxWidth = 1024;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    stopStream();
    setSnapshotUrl(dataUrl);
  };

  const handleUsePhoto = () => {
    if (!snapshotUrl) return;
    const base64 = snapshotUrl.split(",")[1] || "";
    onCapture(base64, "image/jpeg", snapshotUrl);
    setSnapshotUrl(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Camera Vision"
    >
      <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#15181E] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white">Camera Vision</h2>
            <p className="text-xs text-[#9CA3AF]">Math copy ya koi bhi cheez ki photo lein</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-[4/3] w-full bg-[#0A0C0F]">
          {error ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-10 w-10 text-[#6B7280]" />
              <p className="max-w-xs text-sm text-[#D1D5DB]">{error}</p>
            </div>
          ) : snapshotUrl ? (
            <img
              src={snapshotUrl}
              alt="Captured preview"
              className="h-full w-full object-contain"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm text-[#D1D5DB]">
                  Starting camera...
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3.5">
          {snapshotUrl ? (
            <>
              <button
                type="button"
                onClick={() => setSnapshotUrl(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Retake</span>
              </button>
              <button
                type="button"
                onClick={handleUsePhoto}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 cursor-pointer"
              >
                <Check className="h-4 w-4" />
                <span>Send to Ultron</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-medium text-[#E5E7EB] transition-colors hover:bg-white/10 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Flip</span>
              </button>
              <button
                type="button"
                onClick={handleSnap}
                disabled={Boolean(error) || starting}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                <span>Capture Photo</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
