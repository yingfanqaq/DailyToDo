import { Image as TauriImage } from "@tauri-apps/api/image";
import { invoke } from "@tauri-apps/api/core";
import { writeHtml, writeImage, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { logClipboardDebug } from "./clipboardDebug";

type ClipboardWritePayload = {
  text: string;
  html?: string;
  imageBlob?: Blob;
  preferCombinedRichWrite?: boolean;
};

type SelectionClipboardPayload = {
  html: string;
  text: string;
};

const IMAGE_DATA_URL_PREFIX = /^data:image\//i;

const CLIPBOARD_ITEM_CTOR =
  typeof window !== "undefined" && "ClipboardItem" in window
    ? (window as Window & typeof globalThis).ClipboardItem
    : undefined;

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function extractSelectionClipboardPayload(selection: Selection | null): SelectionClipboardPayload | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    logClipboardDebug("clipboard", "extract_selection_empty", {
      hasSelection: Boolean(selection),
      isCollapsed: selection?.isCollapsed ?? true,
      rangeCount: selection?.rangeCount ?? 0
    });
    return null;
  }

  const range = selection.getRangeAt(0);
  const ownerDocument = range.commonAncestorContainer.ownerDocument ?? document;
  const container = ownerDocument.createElement("div");
  container.appendChild(range.cloneContents());

  const html = container.innerHTML;
  const text = selection.toString();
  if (!html && !text) {
    logClipboardDebug("clipboard", "extract_selection_blank", {});
    return null;
  }

  logClipboardDebug("clipboard", "extract_selection_ok", {
    htmlLength: html.length,
    textLength: text.length
  });
  return { html, text };
}

export function applyClipboardEventPayload(
  clipboard: DataTransfer | null,
  payload: SelectionClipboardPayload
): boolean {
  if (!clipboard) {
    logClipboardDebug("clipboard", "event_payload_no_datatransfer", {
      htmlLength: payload.html.length,
      textLength: payload.text.length
    }, "warn");
    return false;
  }

  clipboard.clearData();
  if (payload.html) {
    clipboard.setData("text/html", payload.html);
  }
  clipboard.setData("text/plain", payload.text);
  logClipboardDebug("clipboard", "event_payload_applied", {
    htmlLength: payload.html.length,
    textLength: payload.text.length
  });
  return true;
}

function parseDataUrl(dataUrl: string): { mime: string; data: string; isBase64: boolean } | null {
  const match = /^data:([^;,]+)?(?:;(base64))?,(.*)$/is.exec(dataUrl);
  if (!match) return null;
  return {
    mime: match[1] || "application/octet-stream",
    data: match[3] || "",
    isBase64: Boolean(match[2])
  };
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;
  try {
    if (parsed.isBase64) {
      const binary = atob(parsed.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: parsed.mime });
    }
    return new Blob([decodeURIComponent(parsed.data)], { type: parsed.mime });
  } catch {
    return null;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("failed to convert blob to data url"));
    reader.readAsDataURL(blob);
  });
}

async function loadImageElement(source: string): Promise<HTMLImageElement> {
  return await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("failed to load image"));
    image.src = source;
  });
}

async function blobToRgba(blob: Blob): Promise<{ rgba: Uint8Array; width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("cannot create 2d context");
    }
    context.drawImage(bitmap, 0, 0);
    const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    return { rgba: new Uint8Array(rgba), width: bitmap.width, height: bitmap.height };
  }

  const dataUrl = await blobToDataUrl(blob);
  const image = await loadImageElement(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("cannot create 2d context");
  }
  context.drawImage(image, 0, 0);
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return { rgba: new Uint8Array(rgba), width: canvas.width, height: canvas.height };
}

async function fetchAsBlob(source: string): Promise<Blob | null> {
  try {
    const response = await fetch(source);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

export function extractImageSourcesFromHtml(htmlRaw: string): string[] {
  if (!htmlRaw || !/<img[\s>]/i.test(htmlRaw)) {
    return [];
  }
  const doc = new DOMParser().parseFromString(htmlRaw, "text/html");
  return Array.from(doc.querySelectorAll("img"))
    .map((img) => img.getAttribute("src")?.trim() || "")
    .filter(Boolean);
}

export async function normalizeImageSource(source: string): Promise<string> {
  const src = source.trim();
  if (!src) return "";
  if (IMAGE_DATA_URL_PREFIX.test(src)) return src;

  const blob = await fetchAsBlob(src);
  if (!blob) return src;
  const dataUrl = await blobToDataUrl(blob);
  return dataUrl || src;
}

export async function normalizeHtmlImageSources(html: string): Promise<string> {
  if (!html || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  const images = Array.from(doc.querySelectorAll("img"));
  for (const img of images) {
    const src = img.getAttribute("src")?.trim() || "";
    if (!src) continue;
    const normalized = await normalizeImageSource(src);
    if (normalized) {
      img.setAttribute("src", normalized);
    }
    if (img.getAttribute("alt") === "pasted-image") {
      img.removeAttribute("alt");
    }
  }
  return doc.body.innerHTML;
}

async function sourceToBlob(source: string): Promise<Blob | null> {
  const src = source.trim();
  if (!src) return null;
  if (IMAGE_DATA_URL_PREFIX.test(src)) {
    return dataUrlToBlob(src);
  }
  return await fetchAsBlob(src);
}

export async function extractFirstImageBlobFromHtml(html: string): Promise<Blob | null> {
  if (!html || !/<img[\s>]/i.test(html)) {
    return null;
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const firstImg = doc.querySelector("img");
  const src = firstImg?.getAttribute("src")?.trim() || "";
  if (!src) return null;
  const normalized = await normalizeImageSource(src);
  if (!normalized) return null;
  return await sourceToBlob(normalized);
}

function sourceKind(source: string): string {
  if (source.startsWith("data:image/")) return "data-url";
  if (source.startsWith("blob:")) return "blob-url";
  if (/^https?:\/\//i.test(source)) return "http-url";
  return "other";
}

function isPermissionLikeError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const normalized = message.toLowerCase();
  return normalized.includes("not allowed")
    || normalized.includes("permission")
    || normalized.includes("denied");
}

export function buildImageHtml(source: string): string {
  const src = source.trim();
  if (!src) return "";
  return `<img src="${escapeHtmlAttr(src)}" alt="" />`;
}

export function extractFirstDataImageBlobFromHtml(html: string): Blob | null {
  if (!html || !/<img[\s>]/i.test(html)) {
    return null;
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const firstImg = doc.querySelector("img");
  const src = firstImg?.getAttribute("src")?.trim() || "";
  if (!src || !IMAGE_DATA_URL_PREFIX.test(src)) {
    return null;
  }
  return dataUrlToBlob(src);
}

export async function writeCombinedClipboardInUserGesture(payload: {
  html: string;
  text: string;
}): Promise<boolean> {
  try {
    const wroteByNative = await invoke<boolean>("write_rich_clipboard_macos", {
      html: payload.html,
      text: payload.text
    });
    if (wroteByNative) {
      logClipboardDebug("clipboard", "write_combined_native_success", {
        htmlLength: payload.html.length,
        textLength: payload.text.length
      });
      return true;
    }
    logClipboardDebug("clipboard", "write_combined_native_not_applied", {
      htmlLength: payload.html.length,
      textLength: payload.text.length
    }, "warn");
  } catch (err) {
    logClipboardDebug("clipboard", "write_combined_native_failed", {
      error: err instanceof Error ? err.message : String(err)
    }, "warn");
  }

  if (
    typeof navigator === "undefined"
    || !navigator.clipboard
    || !CLIPBOARD_ITEM_CTOR
    || typeof navigator.clipboard.write !== "function"
  ) {
    logClipboardDebug("clipboard", "write_combined_gesture_unavailable", {
      hasNavigatorClipboard: typeof navigator !== "undefined" && Boolean(navigator.clipboard),
      hasClipboardItemCtor: Boolean(CLIPBOARD_ITEM_CTOR)
    }, "warn");
    return false;
  }

  const imageBlob = extractFirstDataImageBlobFromHtml(payload.html);
  if (!imageBlob) {
    logClipboardDebug("clipboard", "write_combined_gesture_skip_no_data_image", {
      htmlLength: payload.html.length,
      textLength: payload.text.length
    });
    return false;
  }

  const data: Record<string, Blob> = {
    "text/plain": new Blob([payload.text], { type: "text/plain" }),
    "text/html": new Blob([payload.html], { type: "text/html" }),
    [imageBlob.type || "image/png"]: imageBlob
  };
  try {
    await navigator.clipboard.write([new CLIPBOARD_ITEM_CTOR(data)]);
    logClipboardDebug("clipboard", "write_combined_gesture_success", {
      keys: Object.keys(data),
      htmlLength: payload.html.length,
      textLength: payload.text.length,
      imageSize: imageBlob.size
    });
    return true;
  } catch (err) {
    logClipboardDebug("clipboard", "write_combined_gesture_failed", {
      error: err instanceof Error ? err.message : String(err)
    }, "warn");
    return false;
  }
}

export async function writeClipboardPayload(payload: ClipboardWritePayload): Promise<void> {
  const htmlForClipboard = payload.html;
  const text = payload.text ?? "";
  let lastError: unknown = null;
  const hasRichPayload = Boolean(htmlForClipboard || payload.imageBlob);
  const hasCombinedRich = Boolean(htmlForClipboard && payload.imageBlob);
  const preferCombinedRichWrite = Boolean(payload.preferCombinedRichWrite && hasCombinedRich);
  let combinedWriteDenied = false;
  logClipboardDebug("clipboard", "write_payload_start", {
    hasHtml: Boolean(htmlForClipboard),
    htmlLength: htmlForClipboard?.length ?? 0,
    sourceHtmlLength: payload.html?.length ?? 0,
    textLength: text.length,
    hasImageBlob: Boolean(payload.imageBlob),
    imageMime: payload.imageBlob?.type || "",
    preferCombinedRichWrite
  });

  if (preferCombinedRichWrite) {
    if (typeof navigator !== "undefined" && navigator.clipboard && CLIPBOARD_ITEM_CTOR && typeof navigator.clipboard.write === "function") {
      const data: Record<string, Blob> = {
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([htmlForClipboard as string], { type: "text/html" }),
        [(payload.imageBlob as Blob).type || "image/png"]: payload.imageBlob as Blob
      };
      try {
        await navigator.clipboard.write([new CLIPBOARD_ITEM_CTOR(data)]);
        logClipboardDebug("clipboard", "write_payload_success_web_combined_rich", {
          keys: Object.keys(data),
          htmlLength: (htmlForClipboard as string).length,
          textLength: text.length,
          imageSize: (payload.imageBlob as Blob).size
        });
        return;
      } catch (err) {
        lastError = err;
        combinedWriteDenied = isPermissionLikeError(err);
        logClipboardDebug("clipboard", "write_payload_web_combined_rich_failed", {
          error: err instanceof Error ? err.message : String(err),
          combinedWriteDenied
        }, "warn");
      }
    } else {
      logClipboardDebug("clipboard", "write_payload_web_combined_unavailable", {
        hasNavigatorClipboard: typeof navigator !== "undefined" && Boolean(navigator.clipboard),
        hasClipboardItemCtor: Boolean(CLIPBOARD_ITEM_CTOR)
      }, "warn");
    }
  }

  if (htmlForClipboard) {
    try {
      await writeHtml(htmlForClipboard, text);
      logClipboardDebug("clipboard", "write_payload_success_plugin_html", {
        htmlLength: htmlForClipboard.length,
        textLength: text.length
      });
      return;
    } catch (err) {
      lastError = err;
      logClipboardDebug("clipboard", "write_payload_plugin_html_failed", {
        error: err instanceof Error ? err.message : String(err)
      }, "warn");
    }
  }

  if (payload.imageBlob && htmlForClipboard) {
    logClipboardDebug("clipboard", "write_payload_skip_image_fallback_when_html_present", {
      combinedWriteDenied,
      htmlLength: htmlForClipboard.length,
      textLength: text.length,
      imageMime: payload.imageBlob.type || ""
    }, "warn");
  }

  // Never degrade a rich (html) clipboard payload to image-only.
  if (payload.imageBlob && !htmlForClipboard && !combinedWriteDenied) {
    try {
      const { rgba, width, height } = await blobToRgba(payload.imageBlob);
      const imageResource = await TauriImage.new(rgba, width, height);
      try {
        await writeImage(imageResource);
      } finally {
        await imageResource.close();
      }
      logClipboardDebug("clipboard", "write_payload_success_plugin_image", {
        width,
        height
      });
      return;
    } catch (err) {
      lastError = err;
      logClipboardDebug("clipboard", "write_payload_plugin_image_failed", {
        error: err instanceof Error ? err.message : String(err)
      }, "warn");
    }
  }

  if (!hasRichPayload) {
    try {
      await writeText(text);
      logClipboardDebug("clipboard", "write_payload_success_plugin_text", {
        textLength: text.length
      });
      return;
    } catch (err) {
      lastError = err;
      logClipboardDebug("clipboard", "write_payload_plugin_text_failed", {
        error: err instanceof Error ? err.message : String(err)
      }, "warn");
    }
  }

  if (typeof navigator !== "undefined" && navigator.clipboard) {
    if (CLIPBOARD_ITEM_CTOR && typeof navigator.clipboard.write === "function") {
      const data: Record<string, Blob> = {
        "text/plain": new Blob([text], { type: "text/plain" })
      };
      if (htmlForClipboard) {
        data["text/html"] = new Blob([htmlForClipboard], { type: "text/html" });
      }
      if (payload.imageBlob) {
        const imageType = payload.imageBlob.type || "image/png";
        data[imageType] = payload.imageBlob;
      }

      try {
        await navigator.clipboard.write([new CLIPBOARD_ITEM_CTOR(data)]);
        logClipboardDebug("clipboard", "write_payload_success_web_write", {
          keys: Object.keys(data)
        });
        return;
      } catch (err) {
        lastError = err;
        logClipboardDebug("clipboard", "write_payload_web_write_failed", {
          error: err instanceof Error ? err.message : String(err)
        }, "warn");
      }
    }

    if (!hasRichPayload && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        logClipboardDebug("clipboard", "write_payload_success_web_text", {
          textLength: text.length
        });
        return;
      } catch (err) {
        lastError = err;
        logClipboardDebug("clipboard", "write_payload_web_text_failed", {
          error: err instanceof Error ? err.message : String(err)
        }, "warn");
      }
    }
  }

  if (hasRichPayload) {
    logClipboardDebug("clipboard", "write_payload_failed_rich", {
      error: lastError instanceof Error ? lastError.message : String(lastError)
    }, "error");
    throw lastError ?? new Error("clipboard rich write failed");
  }

  logClipboardDebug("clipboard", "write_payload_failed_text", {
    error: lastError instanceof Error ? lastError.message : String(lastError)
  }, "error");
  throw lastError ?? new Error("clipboard text write failed");
}

export async function copyImageSourceToClipboard(source: string): Promise<void> {
  logClipboardDebug("clipboard", "copy_image_source_start", {
    sourceKind: sourceKind(source),
    sourceLength: source.length
  });
  const normalizedSrc = await normalizeImageSource(source);
  if (!normalizedSrc) {
    logClipboardDebug("clipboard", "copy_image_source_empty_after_normalize", {}, "warn");
    return;
  }
  const imageBlob = await sourceToBlob(normalizedSrc);
  if (imageBlob) {
    await writeClipboardPayload({
      text: "",
      imageBlob
    });
    logClipboardDebug("clipboard", "copy_image_source_done_blob", {
      blobType: imageBlob.type,
      blobSize: imageBlob.size
    });
    return;
  }
  await writeClipboardPayload({
    text: "",
    html: buildImageHtml(normalizedSrc)
  });
  logClipboardDebug("clipboard", "copy_image_source_done_html", {
    normalizedKind: sourceKind(normalizedSrc),
    normalizedLength: normalizedSrc.length
  });
}
