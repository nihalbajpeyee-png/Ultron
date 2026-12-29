import { useState } from "react";
import { Download, Code2, Copy, Check, SlidersHorizontal, RefreshCw, Info } from "lucide-react";
import type { GeneratedChatImage } from "../types";

interface GeneratedImageCardProps {
  image: GeneratedChatImage;
  onEditInMediaStudio?: (file: File) => void;
  onRegenerateAi?: (prompt: string) => void;
}

export function GeneratedImageCard({
  image,
  onEditInMediaStudio,
  onRegenerateAi,
}: GeneratedImageCardProps) {
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const downloadImageToGallery = async () => {
    try {
      let downloadHref = image.dataUrl;
      let downloadName = image.filename;

      // Convert SVG data URL to high-res PNG so mobile Gallery saves it as a real photo
      if (image.mimeType === "image/svg+xml" || image.dataUrl.startsWith("data:image/svg+xml")) {
        await new Promise<void>((resolve) => {
          const imgEl = new Image();
          imgEl.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = 1024;
            canvas.height = 1024;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.fillStyle = "#0D0F12";
              ctx.fillRect(0, 0, 1024, 1024);
              ctx.drawImage(imgEl, 0, 0, 1024, 1024);
              downloadHref = canvas.toDataURL("image/png");
              downloadName = downloadName.replace(/\.svg$/i, ".png");
              if (!downloadName.endsWith(".png")) downloadName += ".png";
            }
            resolve();
          };
          imgEl.onerror = () => resolve();
          imgEl.src = image.dataUrl;
        });
      }

      const res = await fetch(downloadHref);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2000);
    } catch {
      // ignore download errors
    }
  };

  const handleOpenInMediaStudio = async () => {
    if (!onEditInMediaStudio) return;
    try {
      const res = await fetch(image.dataUrl);
      const blob = await res.blob();
      const file = new File([blob], image.filename, {
        type: blob.type || "image/jpeg",
      });
      onEditInMediaStudio(file);
    } catch {
      // ignore
    }
  };

  const handleCopyCode = async () => {
    if (!image.codeSnippet) return;
    try {
      await navigator.clipboard.writeText(image.codeSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-white/10 bg-[#0D0F12]">
      {/* Tap directly on the photo to download to Gallery! */}
      <button
        type="button"
        onClick={downloadImageToGallery}
        title="Tap karke gallery mein download karein"
        className="group relative block w-full overflow-hidden text-left cursor-pointer"
      >
        <img
          src={image.dataUrl}
          alt={image.subjectTitle || image.filename}
          className="max-h-80 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
        />
        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-lg bg-black/75 px-2.5 py-1.5 text-[11px] font-medium text-white backdrop-blur-sm">
          {savedToast ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span>Downloaded!</span>
            </>
          ) : (
            <>
              <Download className="h-3.5 w-3.5 text-amber-400" />
              <span>Tap to save</span>
            </>
          )}
        </span>
      </button>

      {/* Identity & Invention Knowledge Panel */}
      {(image.subjectTitle || image.subjectBio) && (
        <div className="border-t border-white/10 bg-[#12161D] px-3 py-2.5">
          {image.subjectTitle && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>{image.subjectTitle}</span>
            </div>
          )}
          {image.subjectBio && (
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#D1D5DB]">
              {image.subjectBio}
            </p>
          )}
        </div>
      )}

      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-3 py-2 text-xs">
        <span className="text-[11px] text-[#9CA3AF] truncate">{image.sourceLabel}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={downloadImageToGallery}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-[11px] font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer"
          >
            <Download className="h-3 w-3" />
            <span>Download</span>
          </button>

          {onRegenerateAi && image.originalPrompt && (
            <button
              type="button"
              onClick={() => onRegenerateAi(image.originalPrompt!)}
              title="Nayi AI photo banayein"
              className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>AI New</span>
            </button>
          )}

          {onEditInMediaStudio && image.mimeType !== "image/svg+xml" && (
            <button
              type="button"
              onClick={handleOpenInMediaStudio}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-white/15 px-2.5 text-[11px] font-medium text-[#E5E7EB] hover:bg-white/10 cursor-pointer"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Edit</span>
            </button>
          )}

          {image.codeSnippet && (
            <button
              type="button"
              onClick={() => setShowCode((s) => !s)}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-white/15 px-2.5 text-[11px] font-medium text-[#E5E7EB] hover:bg-white/10 cursor-pointer"
            >
              <Code2 className="h-3 w-3 text-amber-400" />
              <span>{showCode ? "Hide Code" : "Code"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Expandable matching HTML/SVG Code */}
      {showCode && image.codeSnippet && (
        <div className="border-t border-white/10 bg-[#0A0C0F]">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#12151B] px-3 py-1.5">
            <span className="font-mono text-[11px] text-[#9CA3AF]">
              {image.codeLang || "html"}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <pre className="max-h-56 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-[#E5E7EB]">
            <code>{image.codeSnippet}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
