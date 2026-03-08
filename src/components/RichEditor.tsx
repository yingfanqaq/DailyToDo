import {
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState
} from "react";
import MDEditor from "@uiw/react-md-editor";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { marked } from "marked";
import TurndownService from "turndown";
import "@uiw/react-md-editor/markdown-editor.css";
import {
  applyClipboardEventPayload,
  extractFirstImageBlobFromHtml,
  extractSelectionClipboardPayload,
  normalizeHtmlImageSources,
  writeCombinedClipboardInUserGesture,
  writeClipboardPayload
} from "../utils/clipboard";
import { logClipboardDebug } from "../utils/clipboardDebug";

type Props = {
  value: string;
  onChange: (nextHtml: string) => void;
  placeholder?: string;
  editorKey?: string;
};

type StoreEditorImageInput = {
  bytes: number[];
  mimeType?: string;
  fileName?: string;
};

const EDITOR_HEIGHT = 420;
const IMAGE_ALIAS_PREFIX = "img://";

const turndown = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced"
});

const MARKDOWN_IMAGE_PATTERN = /!\[([^\]]*)\]\((\s*)([^\s)]+)(\s+(?:"[^"]*"|'[^']*'))?(\s*)\)/g;
const IMAGE_SIZE_MARKER_PATTERN = /\b(?:w|width|h|height)\s*=\s*\d+(?:\.\d+)?(?:px|%)?/gi;
const IMAGE_SIZE_CAPTURE_PATTERN = /\b(w|width|h|height)\s*=\s*(\d+(?:\.\d+)?(?:px|%)?)/gi;
const MARKDOWN_IMAGE_LOOSE_PATTERN = /!\[([^\]]*)\]\(([^)\n]+)\)/g;

type ImageSizeSpec = {
  width: string | null;
  height: string | null;
};

type ImageSourceToken = {
  path: string;
  optionsRaw: string;
};

function normalizeImageLengthValue(raw: string | null | undefined): string | null {
  const value = (raw || "").trim().toLowerCase();
  if (!value) return null;

  const percentMatch = /^(\d{1,3}(?:\.\d+)?)%$/.exec(value);
  if (percentMatch) {
    return `${percentMatch[1]}%`;
  }

  const pxMatch = /^(\d{1,4}(?:\.\d+)?)px$/.exec(value);
  if (pxMatch) {
    return `${pxMatch[1]}px`;
  }

  const plainNumber = /^(\d{1,4}(?:\.\d+)?)$/.exec(value);
  if (plainNumber) {
    return `${plainNumber[1]}px`;
  }

  return null;
}

function splitImageSourceToken(sourceRaw: string): ImageSourceToken {
  const source = sourceRaw.trim();
  if (!source) {
    return { path: "", optionsRaw: "" };
  }

  const markerIndex = source.indexOf("|");
  if (markerIndex >= 0) {
    return {
      path: source.slice(0, markerIndex).trim(),
      optionsRaw: source.slice(markerIndex + 1).trim()
    };
  }

  // Markdown parser may percent-encode `|` to `%7C`.
  const encodedMarker = /%7c/i.exec(source);
  if (encodedMarker && typeof encodedMarker.index === "number") {
    const encodedIndex = encodedMarker.index;
    return {
      path: source.slice(0, encodedIndex).trim(),
      optionsRaw: source.slice(encodedIndex + encodedMarker[0].length).trim()
    };
  }

  return {
    path: source,
    optionsRaw: ""
  };
}

function buildImageSourceToken(token: ImageSourceToken): string {
  if (!token.optionsRaw) {
    return token.path;
  }
  return `${token.path}|${token.optionsRaw}`;
}

function parseImageSizeOptionList(raw: string | null | undefined): ImageSizeSpec {
  const size: ImageSizeSpec = { width: null, height: null };
  const input = (raw || "").trim();
  if (!input) {
    return size;
  }

  let matched = IMAGE_SIZE_CAPTURE_PATTERN.exec(input);
  while (matched) {
    const key = matched[1]?.toLowerCase() || "";
    const value = normalizeImageLengthValue(matched[2]);
    if (value) {
      if (key === "w" || key === "width") {
        size.width = value;
      } else if (key === "h" || key === "height") {
        size.height = value;
      }
    }
    matched = IMAGE_SIZE_CAPTURE_PATTERN.exec(input);
  }
  IMAGE_SIZE_CAPTURE_PATTERN.lastIndex = 0;

  return size;
}

function hasImageSize(size: ImageSizeSpec): boolean {
  return Boolean(size.width || size.height);
}

function mergeImageSize(primary: ImageSizeSpec, fallback: ImageSizeSpec): ImageSizeSpec {
  return {
    width: primary.width ?? fallback.width,
    height: primary.height ?? fallback.height
  };
}

function parseImageSizeFromTitle(titleRaw: string | null | undefined): { size: ImageSizeSpec; cleanedTitle?: string } {
  const title = (titleRaw || "").trim();
  if (!title) {
    return { size: { width: null, height: null } };
  }

  const size = parseImageSizeOptionList(title);
  if (!hasImageSize(size)) {
    return { size, cleanedTitle: title };
  }

  const cleaned = title
    .replace(IMAGE_SIZE_MARKER_PATTERN, " ")
    .replace(/\s*,\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  IMAGE_SIZE_MARKER_PATTERN.lastIndex = 0;

  return {
    size,
    cleanedTitle: cleaned || undefined
  };
}

function extractImageSizeFromStyle(styleRaw: string | null | undefined): ImageSizeSpec {
  const size: ImageSizeSpec = { width: null, height: null };
  const style = (styleRaw || "").trim();
  if (!style) return size;

  const widthMatch = /(?:^|;)\s*width\s*:\s*([^;]+)/i.exec(style);
  const heightMatch = /(?:^|;)\s*height\s*:\s*([^;]+)/i.exec(style);
  size.width = normalizeImageLengthValue(widthMatch?.[1]);
  size.height = normalizeImageLengthValue(heightMatch?.[1]);
  return size;
}

function extractImageSizeFromAttributes(image: HTMLImageElement): ImageSizeSpec {
  return {
    width: normalizeImageLengthValue(image.getAttribute("width")),
    height: normalizeImageLengthValue(image.getAttribute("height"))
  };
}

function mergeImageSizeStyle(styleRaw: string | null | undefined, size: ImageSizeSpec): string {
  const style = (styleRaw || "").trim();
  const declarations = style
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => !/^width\s*:/i.test(item) && !/^height\s*:/i.test(item) && !/^max-width\s*:/i.test(item));

  if (size.width) {
    declarations.push(`width: ${size.width}`);
  }
  if (size.height) {
    declarations.push(`height: ${size.height}`);
  }
  if (hasImageSize(size)) {
    declarations.push("max-width: none");
  }
  return declarations.join("; ");
}

function applyImageSizingMetadata(html: string): string {
  if (!html || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const image of Array.from(doc.querySelectorAll("img"))) {
    const sourceToken = splitImageSourceToken(image.getAttribute("src")?.trim() || "");
    if (sourceToken.path) {
      image.setAttribute("src", sourceToken.path);
    }

    const sizeFromSource = parseImageSizeOptionList(sourceToken.optionsRaw);
    const titleRaw = image.getAttribute("title");
    const { size: sizeFromTitle, cleanedTitle } = parseImageSizeFromTitle(titleRaw);
    const sizeFromStyle = extractImageSizeFromStyle(image.getAttribute("style"));
    const sizeFromAttr = extractImageSizeFromAttributes(image);
    const mergedSize = mergeImageSize(
      mergeImageSize(sizeFromSource, sizeFromTitle),
      mergeImageSize(sizeFromStyle, sizeFromAttr)
    );
    if (!hasImageSize(mergedSize)) continue;

    image.setAttribute("style", mergeImageSizeStyle(image.getAttribute("style"), mergedSize));
    if (hasImageSize(sizeFromTitle)) {
      if (cleanedTitle) {
        image.setAttribute("title", cleanedTitle);
      } else {
        image.removeAttribute("title");
      }
    }
  }

  return doc.body.innerHTML;
}

function withImageSizeSourceHints(html: string): string {
  if (!html || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const image of Array.from(doc.querySelectorAll("img"))) {
    const sourceToken = splitImageSourceToken(image.getAttribute("src")?.trim() || "");
    if (!sourceToken.path) continue;

    const sizeFromSource = parseImageSizeOptionList(sourceToken.optionsRaw);
    const titleRaw = image.getAttribute("title");
    const { size: sizeFromTitle, cleanedTitle } = parseImageSizeFromTitle(titleRaw);
    const sizeFromStyle = extractImageSizeFromStyle(image.getAttribute("style"));
    const sizeFromAttr = extractImageSizeFromAttributes(image);
    const mergedSize = mergeImageSize(
      mergeImageSize(sizeFromSource, sizeFromTitle),
      mergeImageSize(sizeFromStyle, sizeFromAttr)
    );
    if (!hasImageSize(mergedSize)) continue;

    const options: string[] = [];
    if (mergedSize.height) options.push(`h=${mergedSize.height}`);
    if (mergedSize.width) options.push(`w=${mergedSize.width}`);
    image.setAttribute("src", buildImageSourceToken({
      path: sourceToken.path,
      optionsRaw: options.join(",")
    }));

    if (hasImageSize(sizeFromTitle)) {
      if (cleanedTitle) {
        image.setAttribute("title", cleanedTitle);
      } else {
        image.removeAttribute("title");
      }
    }
  }

  return doc.body.innerHTML;
}

function mapMarkdownImageSources(markdownRaw: string, transform: (src: string) => string): string {
  return markdownRaw.replace(MARKDOWN_IMAGE_PATTERN, (_match, alt, leading = "", srcRaw, titlePart = "", trailing = "") => {
    const token = splitImageSourceToken(String(srcRaw));
    const nextPath = transform(token.path);
    const nextSrc = buildImageSourceToken({
      path: nextPath,
      optionsRaw: token.optionsRaw
    });
    return `![${alt}](${leading}${nextSrc}${titlePart || ""}${trailing})`;
  });
}

function normalizeAssetUrl(url: string): string {
  const raw = url.trim();
  if (!raw || !raw.startsWith("asset://")) return raw;

  try {
    const parsed = new URL(raw);
    const pathname = parsed.pathname || "";

    // Keep canonical tauri asset path when it already uses encoded slashes.
    if (/%2[fF]/.test(pathname)) {
      return raw;
    }

    const decodedPath = decodeURIComponent(pathname);
    const absolutePath = decodedPath.startsWith("/") ? decodedPath : `/${decodedPath}`;
    const encodedPath = encodeURIComponent(absolutePath);
    return `${parsed.protocol}//${parsed.host}/${encodedPath}${parsed.search}${parsed.hash}`;
  } catch {
    return raw;
  }
}

function extractImageFileName(source: string): string | null {
  const normalized = normalizeAssetUrl(source);
  if (!normalized.startsWith("asset://")) return null;

  try {
    const parsed = new URL(normalized);
    const decodedPath = decodeURIComponent(parsed.pathname || "");
    const segments = decodedPath.split("/").filter(Boolean);
    const fileName = segments[segments.length - 1] || "";
    if (!fileName) return null;
    return fileName;
  } catch {
    return null;
  }
}

function toImageAlias(source: string): string | null {
  const fileName = extractImageFileName(source);
  if (!fileName) return null;
  return `${IMAGE_ALIAS_PREFIX}${fileName}`;
}

function isImageAlias(source: string): boolean {
  return splitImageSourceToken(source).path.startsWith(IMAGE_ALIAS_PREFIX);
}

function normalizeHtmlAssetSources(html: string): string {
  if (!html || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const image of Array.from(doc.querySelectorAll("img"))) {
    const src = image.getAttribute("src")?.trim() || "";
    if (!src) continue;
    const sourceToken = splitImageSourceToken(src);
    const normalizedPath = normalizeAssetUrl(sourceToken.path);
    image.setAttribute("src", buildImageSourceToken({
      path: normalizedPath,
      optionsRaw: sourceToken.optionsRaw
    }));
  }
  return doc.body.innerHTML;
}

function normalizeMarkdownImageSyntax(markdownRaw: string): string {
  if (!markdownRaw.trim()) return markdownRaw;

  const normalizedInlineSizeImages = markdownRaw.replace(MARKDOWN_IMAGE_LOOSE_PATTERN, (fullMatch, altRaw, contentRaw) => {
    const content = String(contentRaw || "").trim();
    if (!content || content.includes("|")) {
      return fullMatch;
    }

    const firstSpace = content.search(/\s/);
    if (firstSpace <= 0) {
      return fullMatch;
    }

    const srcRaw = content.slice(0, firstSpace).trim();
    const tailRaw = content.slice(firstSpace + 1).trim();
    if (!srcRaw || !tailRaw) {
      return fullMatch;
    }

    const { size, cleanedTitle } = parseImageSizeFromTitle(tailRaw);
    if (!hasImageSize(size)) {
      return fullMatch;
    }

    const options: string[] = [];
    if (size.height) options.push(`h=${size.height}`);
    if (size.width) options.push(`w=${size.width}`);
    const nextSrc = buildImageSourceToken({
      path: srcRaw,
      optionsRaw: options.join(",")
    });

    let titlePart = "";
    if (cleanedTitle) {
      const quotedTitle = cleanedTitle.replace(/"/g, '\\"');
      titlePart = ` "${quotedTitle}"`;
    }

    return `![${String(altRaw || "")}](${nextSrc}${titlePart})`;
  });

  const mergedImageLinks = normalizedInlineSizeImages.replace(
    /!\[([^\]]*)\][ \t]*\n+[ \t]*\(([^\n)]+)\)/g,
    "![$1]($2)"
  );

  return mapMarkdownImageSources(mergedImageLinks, (src) => {
    if (!src.startsWith("asset://")) return src;
    return normalizeAssetUrl(src);
  });
}

function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function markdownToHtml(markdown: string): string {
  const normalizedMarkdown = normalizeMarkdownImageSyntax(markdown);
  if (!normalizedMarkdown.trim()) return "";
  const parsed = marked.parse(normalizedMarkdown, {
    gfm: true,
    breaks: true,
    async: false
  });
  if (typeof parsed !== "string") return "";
  const normalizedHtml = normalizeHtmlAssetSources(parsed);
  return applyImageSizingMetadata(normalizedHtml);
}

function htmlToMarkdown(html: string): string {
  const raw = (html || "").trim();
  if (!raw) return "";
  const normalizedHtml = withImageSizeSourceHints(normalizeHtmlAssetSources(raw));
  try {
    return normalizeMarkdownImageSyntax(turndown.turndown(normalizedHtml));
  } catch {
    return normalizeMarkdownImageSyntax(normalizedHtml);
  }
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

async function storeImageBlob(blob: Blob, fileName?: string): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  if (bytes.length === 0) return "";

  const input: StoreEditorImageInput = {
    bytes,
    mimeType: blob.type || undefined,
    fileName: fileName?.trim() || undefined
  };
  const localPath = await invoke<string>("store_editor_image", { input });
  return normalizeAssetUrl(convertFileSrc(localPath));
}

async function persistInlineImageSources(html: string): Promise<string> {
  if (!html || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  const images = Array.from(doc.querySelectorAll("img"));
  for (const image of images) {
    const src = image.getAttribute("src")?.trim() || "";
    if (!src) continue;

    const shouldPersist = src.startsWith("data:image/") || src.startsWith("blob:");
    if (!shouldPersist) continue;

    const blob = await fetchAsBlob(src);
    if (!blob) continue;

    try {
      const localSrc = await storeImageBlob(blob);
      if (localSrc) {
        image.setAttribute("src", localSrc);
      }
    } catch (err) {
      logClipboardDebug("editor", "store_image_blob_failed", {
        error: err instanceof Error ? err.message : String(err),
        srcLength: src.length
      }, "warn");
    }
  }

  return doc.body.innerHTML;
}

async function persistMarkdownDataImageSources(markdownRaw: string): Promise<string> {
  if (!/!\[[^\]]*\]\(data:image\//i.test(markdownRaw)) {
    return markdownRaw;
  }

  const pattern = /!\[([^\]]*)\]\(\s*(data:image\/[^)\s]+)(\s+(?:"[^"]*"|'[^']*'))?\s*\)/gi;
  const matches = Array.from(markdownRaw.matchAll(pattern));
  if (matches.length === 0) return markdownRaw;

  let nextMarkdown = markdownRaw;
  for (const match of matches) {
    const fullMatch = match[0] || "";
    const alt = match[1] || "";
    const dataSource = match[2] || "";
    const titlePart = match[3] || "";
    if (!fullMatch || !dataSource) continue;

    const blob = await fetchAsBlob(dataSource);
    if (!blob) continue;

    try {
      const localSrc = await storeImageBlob(blob);
      if (!localSrc) continue;
      nextMarkdown = nextMarkdown.replace(fullMatch, `![${alt}](${localSrc}${titlePart})`);
    } catch (err) {
      logClipboardDebug("editor", "persist_markdown_data_image_failed", {
        error: err instanceof Error ? err.message : String(err)
      }, "warn");
    }
  }

  return nextMarkdown;
}

export default function RichEditor({ value, onChange, placeholder, editorKey }: Props) {
  const [markdown, setMarkdown] = useState<string>("");
  const lastSyncedHtmlRef = useRef<string>("");
  const isFocusedRef = useRef(false);
  const pendingExternalHtmlRef = useRef<string | null>(null);
  const imageAliasMapRef = useRef<Map<string, string>>(new Map());

  const rememberImageAlias = (source: string): string => {
    const normalized = normalizeAssetUrl(source);
    const alias = toImageAlias(normalized);
    if (!alias) return normalized;
    imageAliasMapRef.current.set(alias, normalized);
    return alias;
  };

  const resolveEditorImageUrl = (source: string): string => {
    const sourceToken = splitImageSourceToken(source);
    const rawPath = sourceToken.path.trim();
    if (!rawPath) return source.trim();

    let resolvedPath = rawPath;
    if (isImageAlias(rawPath)) {
      resolvedPath = imageAliasMapRef.current.get(rawPath) ?? rawPath;
    } else if (rawPath.startsWith("asset://")) {
      resolvedPath = normalizeAssetUrl(rawPath);
    }

    const alias = toImageAlias(resolvedPath);
    if (alias) {
      imageAliasMapRef.current.set(alias, resolvedPath);
    }

    return buildImageSourceToken({
      path: resolvedPath,
      optionsRaw: sourceToken.optionsRaw
    });
  };

  const compactMarkdownImageSources = (markdownRaw: string, resetAliasMap = false): string => {
    const normalized = normalizeMarkdownImageSyntax(markdownRaw);
    if (resetAliasMap) {
      imageAliasMapRef.current = new Map();
    }

    return mapMarkdownImageSources(normalized, (srcRaw) => {
      const src = srcRaw.trim();
      if (!src.startsWith("asset://")) {
        return src;
      }
      const aliasOrUrl = rememberImageAlias(src);
      return aliasOrUrl;
    });
  };

  const expandMarkdownImageSources = (markdownRaw: string): string => {
    const normalized = normalizeMarkdownImageSyntax(markdownRaw);
    return mapMarkdownImageSources(normalized, (srcRaw) => resolveEditorImageUrl(srcRaw));
  };

  const markdownToPersistedHtml = (markdownRaw: string): string => {
    const expandedMarkdown = expandMarkdownImageSources(markdownRaw);
    return markdownToHtml(expandedMarkdown);
  };

  const syncFromHtml = (html: string) => {
    const nextMarkdown = compactMarkdownImageSources(htmlToMarkdown(html), true);
    setMarkdown((current) => (current === nextMarkdown ? current : nextMarkdown));
    lastSyncedHtmlRef.current = html;
  };

  useEffect(() => {
    const initial = value || "";
    syncFromHtml(initial);
    pendingExternalHtmlRef.current = null;
    // editorKey identifies editing context. force remount-like sync when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorKey]);

  useEffect(() => {
    const incoming = value || "";
    if (incoming === lastSyncedHtmlRef.current) {
      return;
    }
    if (isFocusedRef.current) {
      pendingExternalHtmlRef.current = incoming;
      return;
    }
    syncFromHtml(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const applyMarkdown = (nextMarkdown: string) => {
    const normalizedMarkdown = compactMarkdownImageSources(nextMarkdown);
    setMarkdown(normalizedMarkdown);
    const nextHtml = markdownToPersistedHtml(normalizedMarkdown);
    lastSyncedHtmlRef.current = nextHtml;
    onChange(nextHtml);
  };

  const insertMarkdownAtCursor = (text: string, target?: HTMLTextAreaElement | null) => {
    const textarea = target;
    if (!textarea) {
      applyMarkdown(`${markdown}${text}`);
      return;
    }

    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const currentValue = textarea.value ?? markdown;
    const next = `${currentValue.slice(0, start)}${text}${currentValue.slice(end)}`;
    applyMarkdown(next);

    window.requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + text.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  };

  const insertImageFiles = (files: File[], target?: HTMLTextAreaElement | null) => {
    void (async () => {
      const markdownImages: string[] = [];
      for (const file of files) {
        try {
          const localSrc = await storeImageBlob(file, file.name);
          if (localSrc) {
            markdownImages.push(`![](${rememberImageAlias(localSrc)})`);
          }
        } catch (err) {
          logClipboardDebug("editor", "store_image_file_failed", {
            error: err instanceof Error ? err.message : String(err),
            fileType: file.type,
            fileSize: file.size
          }, "error");
        }
      }

      if (markdownImages.length > 0) {
        insertMarkdownAtCursor(`\n${markdownImages.join("\n\n")}\n`, target);
      }
    })();
  };

  const handleCopy = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const textarea = event.currentTarget;
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    const selected = start !== end ? markdown.slice(start, end) : markdown;
    if (!selected.trim()) {
      return;
    }

    const html = markdownToPersistedHtml(selected);
    if (!html.trim()) {
      return;
    }

    const text = htmlToPlainText(html) || selected;
    event.preventDefault();

    const eventApplied = applyClipboardEventPayload(event.clipboardData, { html, text });
    logClipboardDebug("editor", "copy_event_payload", {
      eventApplied,
      markdownLength: selected.length,
      htmlLength: html.length,
      textLength: text.length
    });

    void (async () => {
      let normalizedHtml = html;
      try {
        normalizedHtml = await normalizeHtmlImageSources(html);
      } catch (err) {
        logClipboardDebug("editor", "copy_html_normalize_failed", {
          error: err instanceof Error ? err.message : String(err)
        }, "warn");
      }

      const plainText = htmlToPlainText(normalizedHtml) || text;
      const wroteCombinedInGesture = await writeCombinedClipboardInUserGesture({
        html: normalizedHtml,
        text: plainText
      });
      if (wroteCombinedInGesture) {
        logClipboardDebug("editor", "copy_use_combined_gesture_path", {
          htmlLength: normalizedHtml.length,
          textLength: plainText.length
        });
        return;
      }

      try {
        const hasImage = /<img[\s>]/i.test(normalizedHtml);
        const imageBlob = hasImage
          ? await extractFirstImageBlobFromHtml(normalizedHtml)
          : null;
        await writeClipboardPayload({
          text: plainText,
          html: normalizedHtml || undefined,
          imageBlob: imageBlob ?? undefined,
          preferCombinedRichWrite: Boolean(hasImage && imageBlob && normalizedHtml)
        });
        logClipboardDebug("editor", "copy_system_write_success", {
          normalizedHtmlLength: normalizedHtml.length,
          normalizedHasImage: /<img[\s>]/i.test(normalizedHtml),
          mirroredImage: Boolean(imageBlob)
        });
      } catch (err) {
        logClipboardDebug("editor", "copy_system_write_failed", {
          error: err instanceof Error ? err.message : String(err)
        }, "error");
      }
    })();
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;

    const htmlRaw = clipboard.getData("text/html");
    const textRaw = clipboard.getData("text/plain");
    const imageFiles = Array.from(clipboard.items || [])
      .filter((item) => item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));

    logClipboardDebug("editor", "paste_detect", {
      hasHtml: Boolean(htmlRaw.trim()),
      htmlLength: htmlRaw.length,
      textLength: textRaw.length,
      imageFileCount: imageFiles.length,
      types: Array.from(clipboard.types || [])
    });

    if (imageFiles.length > 0) {
      event.preventDefault();
      insertImageFiles(imageFiles, event.currentTarget);
      return;
    }

    if (textRaw.trim() && /!\[[^\]]*\]\(data:image\//i.test(textRaw)) {
      event.preventDefault();
      void (async () => {
        try {
          const normalized = await persistMarkdownDataImageSources(textRaw);
          insertMarkdownAtCursor(normalized, event.currentTarget);
        } catch (err) {
          logClipboardDebug("editor", "paste_markdown_data_image_failed", {
            error: err instanceof Error ? err.message : String(err)
          }, "warn");
        }
      })();
      return;
    }

    if (htmlRaw.trim() && /<img[\s>]/i.test(htmlRaw)) {
      event.preventDefault();
      void (async () => {
        try {
          const htmlWithLocalImages = await persistInlineImageSources(htmlRaw);
          const md = htmlToMarkdown(htmlWithLocalImages);
          insertMarkdownAtCursor(md, event.currentTarget);
        } catch (err) {
          logClipboardDebug("editor", "paste_html_with_images_failed", {
            error: err instanceof Error ? err.message : String(err)
          }, "error");
        }
      })();
    }
  };

  const handleDrop = (event: DragEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.dataTransfer?.files ?? [])
      .filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) return;

    event.preventDefault();
    insertImageFiles(files, event.currentTarget);
  };

  const handleEditorKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key !== "|" || event.metaKey || event.ctrlKey || event.altKey) return;

    const textarea = event.currentTarget;
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    if (start !== end) return;

    const value = textarea.value ?? "";
    if (start < 0 || start >= value.length || value[start] !== ")") return;

    // Inside markdown image source: ![](...)
    const beforeCursor = value.slice(0, start);
    if (!/!\[[^\]]*\]\([^)]*$/.test(beforeCursor)) return;

    event.preventDefault();
    insertMarkdownAtCursor("|", textarea);
  };

  const handlePreviewCopy = (event: ClipboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    const payload = extractSelectionClipboardPayload(selection);
    if (!payload) return;

    event.preventDefault();
    const eventApplied = applyClipboardEventPayload(event.clipboardData, payload);
    logClipboardDebug("editor_preview", "copy_event_payload", {
      eventApplied,
      htmlLength: payload.html.length,
      textLength: payload.text.length
    });

    void (async () => {
      let normalizedHtml = payload.html;
      try {
        normalizedHtml = await normalizeHtmlImageSources(payload.html);
      } catch (err) {
        logClipboardDebug("editor_preview", "copy_html_normalize_failed", {
          error: err instanceof Error ? err.message : String(err)
        }, "warn");
      }

      const plainText = htmlToPlainText(normalizedHtml) || payload.text;
      const wroteCombinedInGesture = await writeCombinedClipboardInUserGesture({
        html: normalizedHtml,
        text: plainText
      });
      if (wroteCombinedInGesture) {
        return;
      }

      try {
        const hasImage = /<img[\s>]/i.test(normalizedHtml);
        const imageBlob = hasImage
          ? await extractFirstImageBlobFromHtml(normalizedHtml)
          : null;
        await writeClipboardPayload({
          text: plainText,
          html: normalizedHtml || undefined,
          imageBlob: imageBlob ?? undefined,
          preferCombinedRichWrite: Boolean(hasImage && imageBlob && normalizedHtml)
        });
      } catch (err) {
        logClipboardDebug("editor_preview", "copy_system_write_failed", {
          error: err instanceof Error ? err.message : String(err)
        }, "error");
      }
    })();
  };

  return (
    <div className="rich-editor-shell" data-color-mode="light">
      <div className="rich-toolbar">
        <span className="rich-toolbar-tip">Markdown 实时渲染：左侧编辑，右侧实时预览。图片自动本地化；尺寸语法：`![](img://xxx|h=30%)`、`![](img://xxx|w=320)`、`![](img://xxx|h=30%,w=320)`。</span>
      </div>
      <div className="rich-editor-split">
        <div className="rich-editor-pane rich-editor-pane-editor">
          <MDEditor
            key={editorKey}
            value={markdown}
            onChange={(next) => applyMarkdown(next ?? "")}
            preview="edit"
            highlightEnable={false}
            height={EDITOR_HEIGHT}
            minHeight={EDITOR_HEIGHT}
            visibleDragbar={false}
            textareaProps={{
              placeholder: placeholder ?? "输入 Markdown，支持粘贴/拖拽图片...",
              onCopy: handleCopy,
              onPaste: handlePaste,
              onDrop: handleDrop,
              onKeyDown: handleEditorKeyDown,
              onFocus: () => {
                isFocusedRef.current = true;
              },
              onBlur: () => {
                isFocusedRef.current = false;
                const pending = pendingExternalHtmlRef.current;
                pendingExternalHtmlRef.current = null;
                if (pending !== null && pending !== lastSyncedHtmlRef.current) {
                  syncFromHtml(pending);
                }
              }
            }}
          />
        </div>
        <div className="rich-editor-pane rich-editor-pane-preview note-preview">
          <div
            className="rich-editor-preview-scroll"
            tabIndex={0}
            onCopy={handlePreviewCopy}
          >
            <MDEditor.Markdown
              source={markdown}
              urlTransform={(url) => resolveEditorImageUrl(url)}
              components={{
                img: (props) => {
                  const rawSrc = typeof props.src === "string" ? props.src : "";
                  const resolvedToken = splitImageSourceToken(resolveEditorImageUrl(rawSrc));
                  const sizeFromSource = parseImageSizeOptionList(resolvedToken.optionsRaw);
                  const { size: sizeFromTitle, cleanedTitle } = parseImageSizeFromTitle(props.title);
                  const mergedSize = mergeImageSize(sizeFromSource, sizeFromTitle);
                  const nextStyle: CSSProperties = {
                    ...(props.style || {}),
                    ...(mergedSize.width ? { width: mergedSize.width } : {}),
                    ...(mergedSize.height ? { height: mergedSize.height } : {}),
                    ...(hasImageSize(mergedSize) ? { maxWidth: "none" } : {})
                  };
                  return (
                    <img
                      {...props}
                      src={resolvedToken.path}
                      title={cleanedTitle}
                      style={nextStyle}
                      width={undefined}
                      height={undefined}
                    />
                  );
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
