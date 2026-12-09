// ============================================================
// عندك — Andek · Media pipeline: client-side compression +
// WebP conversion BEFORE upload. Base64 in the database is
// forbidden — only CDN URLs are stored (media_assets.url).
// ============================================================
export const MAX_EDGE = 1280;          // أطول ضلع
export const WEBP_QUALITY = 0.82;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Compress an image File/Blob to WebP (falls back to JPEG). */
export async function compressToWebP(file, { maxEdge = MAX_EDGE, quality = WEBP_QUALITY } = {}) {
  if (!file || !String(file.type || "").startsWith("image/"))
    throw new Error("not_an_image");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, w, h);
  let blob = await canvas.convertToBlob({ type: "image/webp", quality });
  if (!blob || blob.type !== "image/webp")   // متصفحات قديمة
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  if (blob.size > MAX_UPLOAD_BYTES) {
    blob = await canvas.convertToBlob({ type: blob.type, quality: Math.max(0.5, quality - 0.25) });
  }
  return { blob, width: w, height: h, bytes: blob.size, ext: blob.type === "image/webp" ? "webp" : "jpg" };
}

/**
 * Upload via the configured provider. Providers are injected so
 * secrets never live in this module:
 *  - supabase: storage.from('media').upload(path, blob)
 *  - cloudinary: unsigned preset upload (preset from env)
 *  - s3: pre-signed URL minted by an Edge Function
 */
export class MediaUploader {
  constructor({ provider, supabase = null, cloudinary = null, presignFn = null }) {
    this.provider = provider; this.supabase = supabase;
    this.cloudinary = cloudinary; this.presignFn = presignFn;
  }
  async uploadImage(file, ownerId, folder = "products") {
    const { blob, width, height, bytes, ext } = await compressToWebP(file);
    const path = `${ownerId}/${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    let url;
    if (this.provider === "supabase") {
      const { error } = await this.supabase.storage.from("media").upload(path, blob, { contentType: blob.type, upsert: false });
      if (error) throw error;
      url = this.supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
    } else if (this.provider === "cloudinary") {
      const fd = new FormData();
      fd.append("file", blob); fd.append("upload_preset", this.cloudinary.preset);
      fd.append("folder", `andek/${folder}`);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${this.cloudinary.cloud}/image/upload`, { method: "POST", body: fd });
      if (!res.ok) throw new Error("cloudinary_upload_failed");
      url = (await res.json()).secure_url;
    } else if (this.provider === "s3") {
      const { uploadUrl, publicUrl } = await this.presignFn(path, blob.type);
      const res = await fetch(uploadUrl, { method: "PUT", body: blob, headers: { "Content-Type": blob.type } });
      if (!res.ok) throw new Error("s3_upload_failed");
      url = publicUrl;
    } else throw new Error("media_provider_not_configured");
    return { url, width, height, bytes, path };
  }
}
