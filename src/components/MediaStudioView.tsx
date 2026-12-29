import { useEffect, useRef, useState } from "react";
import {
  Image as ImageIcon,
  Video as VideoIcon,
  Upload,
  Download,
  RotateCw,
  FlipHorizontal2,
  Wand2,
  RefreshCcw,
  Loader2,
  MessageSquare,
  Camera,
} from "lucide-react";

interface EditParams {
  brightness: number; // 50..160
  contrast: number; // 60..170
  saturation: number; // 0..180
  warmth: number; // -40..50
  fade: number; // 0..40
  vignette: number; // 0..70
}

const DEFAULT_EDIT: EditParams = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  fade: 0,
  vignette: 0,
};

const PRESETS: Array<{ id: string; label: string; params: EditParams }> = [
  { id: "original", label: "Original", params: DEFAULT_EDIT },
  {
    id: "auto",
    label: "Auto Pro",
    params: { brightness: 108, contrast: 114, saturation: 116, warmth: 6, fade: 0, vignette: 14 },
  },
  {
    id: "cinematic",
    label: "Cinematic",
    params: { brightness: 96, contrast: 124, saturation: 92, warmth: 14, fade: 10, vignette: 40 },
  },
  {
    id: "golden",
    label: "Golden Hour",
    params: { brightness: 106, contrast: 108, saturation: 122, warmth: 28, fade: 4, vignette: 18 },
  },
  {
    id: "vibrant",
    label: "Vibrant",
    params: { brightness: 106, contrast: 116, saturation: 145, warmth: 4, fade: 0, vignette: 8 },
  },
  {
    id: "noir",
    label: "Noir B&W",
    params: { brightness: 102, contrast: 138, saturation: 0, warmth: 0, fade: 6, vignette: 45 },
  },
  {
    id: "cool",
    label: "Cool Matte",
    params: { brightness: 100, contrast: 106, saturation: 88, warmth: -22, fade: 18, vignette: 20 },
  },
  {
    id: "neon",
    label: "Neon",
    params: { brightness: 108, contrast: 132, saturation: 158, warmth: -18, fade: 0, vignette: 28 },
  },
  {
    id: "vintage",
    label: "Vintage",
    params: { brightness: 102, contrast: 96, saturation: 78, warmth: 32, fade: 22, vignette: 35 },
  },
  {
    id: "crisp",
    label: "Crisp",
    params: { brightness: 110, contrast: 126, saturation: 112, warmth: 0, fade: 0, vignette: 10 },
  },
];

type AspectOption = "original" | "1:1" | "4:5" | "16:9";

interface MediaStudioViewProps {
  isOnline: boolean;
  initialFile?: File | null;
  onConsumeInitialFile?: () => void;
  initialFilter?: string | null;
  onConsumeInitialFilter?: () => void;
  onSendImageToChat: (base64: string, mimeType: string, previewUrl: string) => void;
}

function buildCssFilter(p: EditParams): string {
  const sepia = p.warmth > 0 ? Math.min(0.45, p.warmth / 110) : 0;
  const hueRotate = p.warmth < 0 ? Math.max(-28, p.warmth * 0.7) : 0;
  const contrastEff = p.contrast - p.fade * 0.55;
  const brightnessEff = p.brightness + p.fade * 0.45;
  return `brightness(${brightnessEff}%) contrast(${Math.max(60, contrastEff)}%) saturate(${p.saturation}%) sepia(${Math.round(sepia * 100)}%) hue-rotate(${hueRotate}deg)`;
}

export function MediaStudioView({
  isOnline,
  initialFile,
  onConsumeInitialFile,
  initialFilter,
  onConsumeInitialFilter,
  onSendImageToChat,
}: MediaStudioViewProps) {
  const [mode, setMode] = useState<"photo" | "video">("photo");
  const [edit, setEdit] = useState<EditParams>(DEFAULT_EDIT);
  const [activePreset, setActivePreset] = useState("original");
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [aspect, setAspect] = useState<AspectOption>("original");
  const [caption, setCaption] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Photo state
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Video state
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [videoSpeed, setVideoSpeed] = useState(1);
  const [videoMuted, setVideoMuted] = useState(false);
  const [exportingVideo, setExportingVideo] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cleanup object URLs
  useEffect(() => {
    return () => {
      if (videoSrc && videoSrc.startsWith("blob:")) URL.revokeObjectURL(videoSrc);
    };
  }, [videoSrc]);

  // Draw edited photo on canvas whenever params change
  useEffect(() => {
    if (mode !== "photo" || !photoSrc) return;
    const img = photoImgRef.current;
    const canvas = photoCanvasRef.current;
    if (!img || !canvas || !img.complete || img.naturalWidth === 0) return;

    const rotated90 = rotation % 180 !== 0;
    const srcW = rotated90 ? img.naturalHeight : img.naturalWidth;
    const srcH = rotated90 ? img.naturalWidth : img.naturalHeight;

    let cropRatio = srcW / srcH;
    if (aspect === "1:1") cropRatio = 1;
    else if (aspect === "4:5") cropRatio = 4 / 5;
    else if (aspect === "16:9") cropRatio = 16 / 9;

    const maxDim = 1280;
    let outW = srcW;
    let outH = srcH;
    if (aspect !== "original") {
      if (srcW / srcH > cropRatio) {
        outH = srcH;
        outW = Math.round(srcH * cropRatio);
      } else {
        outW = srcW;
        outH = Math.round(srcW / cropRatio);
      }
    }

    const scale = Math.min(1, maxDim / Math.max(outW, outH));
    canvas.width = Math.max(1, Math.round(outW * scale));
    canvas.height = Math.max(1, Math.round(outH * scale));

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.filter = buildCssFilter(edit);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipX ? -1 : 1, 1);

    const drawScale = Math.max(
      canvas.width / (rotated90 ? img.naturalHeight : img.naturalWidth),
      canvas.height / (rotated90 ? img.naturalWidth : img.naturalHeight)
    );
    const dw = img.naturalWidth * drawScale;
    const dh = img.naturalHeight * drawScale;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    // Subtle filmic vignette
    if (edit.vignette > 0) {
      const grad = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        Math.min(canvas.width, canvas.height) * 0.3,
        canvas.width / 2,
        canvas.height / 2,
        Math.max(canvas.width, canvas.height) * 0.72
      );
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${(edit.vignette / 100) * 0.85})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Optional text overlay caption
    if (caption.trim()) {
      const fontSize = Math.max(18, Math.round(canvas.width * 0.045));
      ctx.save();
      ctx.font = `600 ${fontSize}px "Outfit", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.shadowColor = "rgba(0,0,0,0.75)";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(caption.trim(), canvas.width / 2, canvas.height - Math.round(fontSize * 0.8));
      ctx.restore();
    }
  }, [mode, photoSrc, edit, rotation, flipX, aspect, caption]);

  // Apply playback speed & trim loop to video
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = videoSpeed;
    v.muted = videoMuted;
  }, [videoSpeed, videoMuted, videoSrc]);

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setAiNote(null);

    if (file.type.startsWith("video/")) {
      if (videoSrc && videoSrc.startsWith("blob:")) URL.revokeObjectURL(videoSrc);
      const url = URL.createObjectURL(file);
      setMode("video");
      setVideoSrc(url);
      setTrimStart(0);
      setTrimEnd(0);
      setVideoSpeed(1);
    } else if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          setMode("photo");
          setPhotoSrc(reader.result);
          setRotation(0);
          setFlipX(false);
          setAspect("original");
        }
      };
      reader.readAsDataURL(file);
    } else {
      setError("Kripya gallery se valid photo ya video select kijiye.");
    }
  };

  useEffect(() => {
    if (initialFile) {
      handleFilePicked(initialFile);
      onConsumeInitialFile?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  useEffect(() => {
    if (!initialFilter) return;
    const found = PRESETS.find((p) => p.id === initialFilter);
    if (found) {
      setEdit(found.params);
      setActivePreset(found.id);
      setAiNote(`Ji Sir, "${found.label}" filter apply ho gaya hai! Photo ya video chuniye aur download karein.`);
    }
    onConsumeInitialFilter?.();
  }, [initialFilter, onConsumeInitialFilter]);

  const getCurrentFrameBase64 = (): string | undefined => {
    if (mode === "photo" && photoImgRef.current && photoImgRef.current.complete) {
      const img = photoImgRef.current;
      const c = document.createElement("canvas");
      const scale = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d");
      ctx?.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.8).split(",")[1];
    }
    if (mode === "video" && videoRef.current && videoRef.current.videoWidth > 0) {
      const v = videoRef.current;
      const c = document.createElement("canvas");
      const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext("2d");
      ctx?.drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.8).split(",")[1];
    }
    return undefined;
  };

  const handleAiEdit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isOnline) {
      setError("Net band hai. AI Auto-Edit ke liye internet ON kijiye.");
      return;
    }
    if (!photoSrc && !videoSrc) {
      setError("Pehle gallery se koi photo ya video chuniye, Sir.");
      return;
    }

    setAiBusy(true);
    setError(null);
    setAiNote(null);

    try {
      const frame = getCurrentFrameBase64();
      const res = await fetch("/api/media-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt:
            aiPrompt.trim() ||
            `Is ${mode} ko professional cinematic aur sharp banaiye.`,
          mediaType: mode,
          imageBase64: frame,
          imageMimeType: "image/jpeg",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "AI edit apply nahi ho paaya, Sir.");
        return;
      }

      setEdit({
        brightness: data.brightness,
        contrast: data.contrast,
        saturation: data.saturation,
        warmth: data.warmth,
        fade: data.fade,
        vignette: data.vignette,
      });
      if (mode === "video" && typeof data.speed === "number") {
        setVideoSpeed(data.speed);
      }
      if (data.suggestedCaption) {
        setCaption(data.suggestedCaption);
      }
      setActivePreset("ai");
      setAiNote(`${data.presetName}: ${data.summary}`);
      setAiPrompt("");
    } catch {
      setError("Server se connect nahi ho paaya. Network check kijiye, Sir.");
    } finally {
      setAiBusy(false);
    }
  };

  const handleDownloadPhoto = () => {
    const canvas = photoCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `ultron-edited-${Date.now()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const handleSendToChat = () => {
    const canvas = photoCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    const base64 = dataUrl.split(",")[1] || "";
    onSendImageToChat(base64, "image/jpeg", dataUrl);
  };

  const handleExtractVideoFrame = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.filter = buildCssFilter(edit);
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL("image/png");
    setPhotoSrc(dataUrl);
    setMode("photo");
    setEdit(DEFAULT_EDIT);
    setActivePreset("original");
    setAiNote("Ji Sir, video frame photo editor mein open ho gaya hai.");
  };

  const handleExportVideo = async () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0 || exportingVideo) return;
    if (typeof MediaRecorder === "undefined") {
      setError("Is browser mein direct video export support nahi hai. Frame extract ya Chrome use kijiye.");
      return;
    }

    setExportingVideo(true);
    setError(null);
    setAiNote("Video clip export ho rahi hai, Sir — kripya tab open rakhein...");

    try {
      const start = trimStart;
      const end = trimEnd > start ? trimEnd : videoDuration || v.duration;
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.max(2, Math.round(v.videoWidth * scale));
      canvas.height = Math.max(2, Math.round(v.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");

      const stream = canvas.captureStream(24);
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
          ? "video/webm;codecs=vp9"
          : "video/webm",
      });

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      });

      v.currentTime = start;
      v.playbackRate = videoSpeed;
      await new Promise((r) => setTimeout(r, 150));

      recorder.start();
      await v.play();

      let raf = 0;
      const renderLoop = () => {
        if (v.paused || v.ended || v.currentTime >= end) {
          v.pause();
          recorder.stop();
          return;
        }
        ctx.save();
        ctx.filter = buildCssFilter(edit);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        ctx.restore();

        if (edit.vignette > 0) {
          const grad = ctx.createRadialGradient(
            canvas.width / 2,
            canvas.height / 2,
            Math.min(canvas.width, canvas.height) * 0.3,
            canvas.width / 2,
            canvas.height / 2,
            Math.max(canvas.width, canvas.height) * 0.72
          );
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(1, `rgba(0,0,0,${(edit.vignette / 100) * 0.8})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        if (caption.trim()) {
          const fontSize = Math.max(16, Math.round(canvas.width * 0.042));
          ctx.save();
          ctx.font = `600 ${fontSize}px "Outfit", system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.fillStyle = "#FFFFFF";
          ctx.shadowColor = "rgba(0,0,0,0.75)";
          ctx.shadowBlur = 10;
          ctx.fillText(caption.trim(), canvas.width / 2, canvas.height - fontSize);
          ctx.restore();
        }
        raf = requestAnimationFrame(renderLoop);
      };
      raf = requestAnimationFrame(renderLoop);

      const blob = await donePromise;
      cancelAnimationFrame(raf);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ultron-video-${Date.now()}.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setAiNote("Ji Sir, edited video download ho gayi!");
    } catch {
      setError("Video export mein dikkat aayi, Sir. Chhoti clip ya Chrome try kijiye.");
    } finally {
      setExportingVideo(false);
    }
  };

  const cssFilter = buildCssFilter(edit);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          handleFilePicked(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* Hidden source image element for clean canvas drawing */}
      {photoSrc && (
        <img
          ref={photoImgRef}
          src={photoSrc}
          alt=""
          className="hidden"
          onLoad={() => {
            // trigger canvas redraw by nudging state gently
            setEdit((prev) => ({ ...prev }));
          }}
        />
      )}

      {/* Header */}
      <div className="border-b border-white/10 px-4 py-4 lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold text-white lg:text-2xl">
              Media Studio
            </h1>
            <p className="text-sm text-[#9CA3AF]">
              Gallery se photo ya video chuniye aur AI se cinematic edit karke download kijiye.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg bg-[#15181E] p-0.5 border border-white/10">
              <button
                type="button"
                onClick={() => setMode("photo")}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                  mode === "photo" ? "bg-[#222731] text-white" : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Photo</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("video")}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                  mode === "video" ? "bg-[#222731] text-white" : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                <VideoIcon className="h-3.5 w-3.5" />
                <span>Video</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>Open Gallery</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Editor Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 lg:px-8">
        <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[1fr_320px]">
          {/* Preview Canvas */}
          <div className="flex flex-col gap-3">
            <div className="relative flex min-h-[340px] items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#0A0C0F] p-3 lg:min-h-[460px]">
              {mode === "photo" ? (
                photoSrc ? (
                  <canvas
                    ref={photoCanvasRef}
                    className="max-h-[480px] max-w-full rounded-lg object-contain shadow-lg"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-col items-center gap-3 p-8 text-center cursor-pointer"
                  >
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#15181E] text-amber-400">
                      <ImageIcon className="h-7 w-7" />
                    </div>
                    <p className="font-display text-base font-semibold text-white">
                      Gallery se Photo chuniye
                    </p>
                    <p className="max-w-xs text-xs text-[#9CA3AF]">
                      AI Auto-Enhance, Cinematic filters, Crop, Rotate, Caption aur HD PNG download
                    </p>
                  </button>
                )
              ) : videoSrc ? (
                <div className="relative w-full max-w-2xl overflow-hidden rounded-xl">
                  <video
                    ref={videoRef}
                    src={videoSrc}
                    controls
                    playsInline
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration || 0;
                      setVideoDuration(d);
                      setTrimStart(0);
                      setTrimEnd(d);
                    }}
                    onTimeUpdate={(e) => {
                      if (trimEnd > trimStart && e.currentTarget.currentTime > trimEnd) {
                        e.currentTarget.currentTime = trimStart;
                      }
                    }}
                    style={{ filter: cssFilter }}
                    className="max-h-[460px] w-full rounded-xl bg-black object-contain"
                  />
                  {caption.trim() && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-12 text-center">
                      <span className="font-display text-lg font-semibold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                        {caption.trim()}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-col items-center gap-3 p-8 text-center cursor-pointer"
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#15181E] text-amber-400">
                    <VideoIcon className="h-7 w-7" />
                  </div>
                  <p className="font-display text-base font-semibold text-white">
                    Gallery se Video chuniye
                  </p>
                  <p className="max-w-xs text-xs text-[#9CA3AF]">
                    AI Color Grade, Trim, Speed control, Frame capture aur clip export (.webm)
                  </p>
                </button>
              )}
            </div>

            {/* AI Auto-Edit prompt bar */}
            <form onSubmit={handleAiEdit} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={
                  mode === "photo"
                    ? "AI Edit bolo: e.g. cinematic golden look, bright & sharp, B&W..."
                    : "AI Video Edit: e.g. moody cinematic slow-mo ya vibrant travel reel..."
                }
                className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#15181E] px-4 text-sm text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={aiBusy || (!photoSrc && !videoSrc) || !isOnline}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                {aiBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Editing...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" />
                    <span>AI Auto-Edit</span>
                  </>
                )}
              </button>
            </form>

            {aiNote && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                {aiNote}
              </p>
            )}
            {error && (
              <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </p>
            )}
          </div>

          {/* Controls Sidebar */}
          <aside className="space-y-4 rounded-2xl border border-white/10 bg-[#15181E] p-4">
            {/* Presets */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA3AF]">Presets</span>
                <button
                  type="button"
                  onClick={() => {
                    setEdit(DEFAULT_EDIT);
                    setActivePreset("original");
                    setRotation(0);
                    setFlipX(false);
                    setAspect("original");
                    setCaption("");
                    setVideoSpeed(1);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  <RefreshCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setEdit(preset.params);
                      setActivePreset(preset.id);
                    }}
                    className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      activePreset === preset.id
                        ? "bg-amber-500 text-[#0D0F12]"
                        : "bg-[#0D0F12] text-[#D1D5DB] hover:bg-white/10"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Sliders */}
            <div className="space-y-2.5 border-t border-white/10 pt-3">
              {(
                [
                  { key: "brightness", label: "Brightness", min: 50, max: 160 },
                  { key: "contrast", label: "Contrast", min: 60, max: 170 },
                  { key: "saturation", label: "Saturation", min: 0, max: 180 },
                  { key: "warmth", label: "Warmth", min: -40, max: 50 },
                  { key: "fade", label: "Matte Fade", min: 0, max: 40 },
                  { key: "vignette", label: "Vignette", min: 0, max: 70 },
                ] as const
              ).map((slider) => (
                <label key={slider.key} className="block">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-[#D1D5DB]">{slider.label}</span>
                    <span className="font-mono text-[#9CA3AF] tabular-nums">
                      {edit[slider.key]}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    value={edit[slider.key]}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setActivePreset("custom");
                      setEdit((prev) => ({ ...prev, [slider.key]: val }));
                    }}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#262B35] accent-amber-500"
                  />
                </label>
              ))}
            </div>

            {/* Photo Transform / Crop */}
            {mode === "photo" && (
              <div className="space-y-2.5 border-t border-white/10 pt-3">
                <span className="text-xs font-medium text-[#9CA3AF]">Crop & Transform</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(["original", "1:1", "4:5", "16:9"] as AspectOption[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setAspect(opt)}
                      className={`min-h-[32px] rounded-lg text-[11px] font-medium cursor-pointer ${
                        aspect === opt
                          ? "bg-[#262B35] text-white"
                          : "bg-[#0D0F12] text-[#9CA3AF] hover:text-white"
                      }`}
                    >
                      {opt === "original" ? "Auto" : opt}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-white/10 text-xs font-medium text-[#E5E7EB] hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Rotate
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlipX((f) => !f)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-white/10 text-xs font-medium text-[#E5E7EB] hover:bg-white/10 cursor-pointer"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    Flip
                  </button>
                </div>
              </div>
            )}

            {/* Video Speed & Trim */}
            {mode === "video" && videoSrc && (
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[#9CA3AF]">
                    Speed
                  </span>
                  <div className="grid grid-cols-5 gap-1">
                    {[0.5, 1, 1.25, 1.5, 2].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => setVideoSpeed(sp)}
                        className={`min-h-[32px] rounded-lg font-mono text-[11px] cursor-pointer ${
                          videoSpeed === sp
                            ? "bg-amber-500 text-[#0D0F12] font-semibold"
                            : "bg-[#0D0F12] text-[#D1D5DB] hover:bg-white/10"
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>

                {videoDuration > 0 && (
                  <div className="space-y-2">
                    <label className="block text-xs">
                      <span className="text-[#D1D5DB] tabular-nums">
                        Start: {trimStart.toFixed(1)}s
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, videoDuration - 0.5)}
                        step={0.1}
                        value={trimStart}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimStart(Math.min(v, trimEnd - 0.5));
                        }}
                        className="mt-1 h-1.5 w-full accent-amber-500"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="text-[#D1D5DB] tabular-nums">
                        End: {trimEnd.toFixed(1)}s
                      </span>
                      <input
                        type="range"
                        min={Math.min(videoDuration, trimStart + 0.5)}
                        max={videoDuration}
                        step={0.1}
                        value={trimEnd}
                        onChange={(e) => setTrimEnd(Number(e.target.value))}
                        className="mt-1 h-1.5 w-full accent-amber-500"
                      />
                    </label>
                  </div>
                )}

                <label className="flex items-center justify-between text-xs text-[#D1D5DB]">
                  <span>Mute Preview</span>
                  <input
                    type="checkbox"
                    checked={videoMuted}
                    onChange={(e) => setVideoMuted(e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
              </div>
            )}

            {/* Caption */}
            <div className="border-t border-white/10 pt-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-[#9CA3AF]">
                  Text Overlay / Caption
                </span>
                <input
                  type="text"
                  maxLength={60}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Optional title on photo/video..."
                  className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#0D0F12] px-3 text-xs text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none"
                />
              </label>
            </div>

            {/* Export Actions */}
            <div className="space-y-2 border-t border-white/10 pt-3">
              {mode === "photo" ? (
                <>
                  <button
                    type="button"
                    disabled={!photoSrc}
                    onClick={handleDownloadPhoto}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    Download Edited Photo
                  </button>
                  <button
                    type="button"
                    disabled={!photoSrc}
                    onClick={handleSendToChat}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    <MessageSquare className="h-4 w-4" />
                    Ask Ultron About Photo
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!videoSrc || exportingVideo}
                    onClick={handleExportVideo}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    {exportingVideo ? "Exporting..." : "Export Video Clip"}
                  </button>
                  <button
                    type="button"
                    disabled={!videoSrc}
                    onClick={handleExtractVideoFrame}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    Edit Current Frame as Photo
                  </button>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
