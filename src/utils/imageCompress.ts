export interface CompressedImage {
  base64: string;
  mimeType: string;
  previewUrl: string;
}

/**
 * Resizes and compresses any mobile gallery/camera image to crisp JPEG (<= 1280px)
 * so Gemini Vision identifies faces, objects, documents, and math reliably & fast.
 */
export async function compressImageForVision(file: File): Promise<CompressedImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image"));
    };
    reader.onerror = () => reject(reader.error || new Error("Read failed"));
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed"));
      el.src = dataUrl;
    });

    const maxDim = 960;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas context");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const compressedUrl = canvas.toDataURL("image/jpeg", 0.76);
    const base64 = compressedUrl.split(",")[1] || "";
    if (!base64) throw new Error("Empty compressed image");

    return {
      base64,
      mimeType: "image/jpeg",
      previewUrl: compressedUrl,
    };
  } catch {
    const fallbackMime =
      file.type === "image/jpg" ? "image/jpeg" : file.type || "image/jpeg";
    return {
      base64: dataUrl.split(",")[1] || "",
      mimeType: fallbackMime,
      previewUrl: dataUrl,
    };
  }
}
