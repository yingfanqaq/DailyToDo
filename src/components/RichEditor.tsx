import React, {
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
import { htmlToPlainText } from "../utils/format";
import { useLightbox } from "../hooks/useLightbox";
import { useI18n } from "../i18n";
import { Lightbox } from "./SharedUI";

type EditorViewMode = "split" | "live";

type Props = {
  value: string;
  onChange: (nextHtml: string) => void;
  placeholder?: string;
  editorKey?: string;
  onImageDoubleClick?: (src: string) => void;
};

type StoreEditorImageInput = {
  bytes: number[];
  mimeType?: string;
  fileName?: string;
};

const EDITOR_HEIGHT = 320;
const IMAGE_ALIAS_PREFIX = "img://";

const turndown = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced"
});

// Keep <div class="image-row"> through turndown so we can map it back to col-N markdown
turndown.addRule("imageRow", {
  filter: (node: HTMLElement) =>
    node.nodeName === "DIV" && (node.getAttribute("class") || "").split(/\s+/).includes("image-row"),
  replacement: (_content: string, node: Node) => {
    const el = node as HTMLElement;
    const imgs = Array.from(el.querySelectorAll("img"));
    if (imgs.length === 0) return "";
    const parts = imgs.map((img) => {
      const src = img.getAttribute("src") || "";
      const alt = img.getAttribute("alt") || "";
      return `![${alt}](${src})`;
    });
    return "\n\n```col-" + imgs.length + "\n" + parts.join("\n@@@\n") + "\n```\n\n";
  }
});

// Convert <div class="col-layout" data-cols="N"> back to ```col-N ... ``` markdown
turndown.addRule("colLayout", {
  filter: (node: HTMLElement) =>
    node.nodeName === "DIV" && (node.getAttribute("class") || "").includes("col-layout"),
  replacement: (_content: string, node: Node) => {
    const el = node as HTMLElement;
    const cols = el.getAttribute("data-cols") || "2";
    const items = Array.from(el.querySelectorAll(":scope > .col-item"));
    if (items.length === 0) return "";
    const parts = items.map((item) => {
      try {
        return turndown.turndown(item.innerHTML).trim();
      } catch {
        return item.textContent?.trim() || "";
      }
    });
    return "\n\n" + "```col-" + cols + "\n" + parts.join("\n@@@\n") + "\n```" + "\n\n";
  }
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

/**
 * Post-process HTML: wrap `<p>` tags containing 2+ images (and only images) into
 * `<div class="image-row">` flex containers. Max 3 images per row.
 */
function wrapImageRows(html: string): string {
  if (!html) return html;
  return html.replace(/<p>([\s\S]*?)<\/p>/gi, (match, inner: string) => {
    const imgTags = inner.match(/<img\b[^>]*>/gi);
    if (!imgTags || imgTags.length < 2) return match;
    // Only convert if the <p> contains nothing but images and whitespace
    const stripped = inner.replace(/<img\b[^>]*>/gi, "").replace(/<br\s*\/?>/gi, "").trim();
    if (stripped) return match;
    const imgs = imgTags.slice(0, 3).join("\n");
    return `<div class="image-row">${imgs}</div>`;
  });
}

/**
 * Convert ```col-N ... ``` fenced blocks into HTML layout divs.
 * If all columns are single images, produce <div class="image-row"> (for drag support).
 * Otherwise produce <div class="col-layout" data-cols="N"> (generic column layout).
 */
function processColBlocks(html: string): string {
  // marked converts ```col-N ... ``` into <pre><code class="language-col-N">...</code></pre>
  return html.replace(
    /<pre><code class="language-col-(\d+)">((?:.|\n)*?)<\/code><\/pre>/gi,
    (_match, colCount: string, rawContent: string) => {
      const n = Math.max(1, Math.min(6, parseInt(colCount, 10)));
      // Unescape HTML entities inside <code>
      const content = rawContent
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
      const sections = content.split("@@@").slice(0, n);

      // Check if all columns are single markdown images: ![alt](src)
      const imgOnlyPattern = /^!\[([^\]]*)\]\(([^)]+)\)$/;
      const allImages = sections.every((sec) => imgOnlyPattern.test(sec.trim()));

      if (allImages && sections.length >= 2) {
        // Produce <div class="image-row"> for drag-and-drop support
        const imgTags = sections.map((sec) => {
          const m = imgOnlyPattern.exec(sec.trim());
          if (!m) return "";
          return `<img src="${m[2]}" alt="${m[1]}">`;
        });
        return `<div class="image-row">${imgTags.join("\n")}</div>`;
      }

      // Generic column layout
      const items = sections.map((sec) => {
        const trimmed = sec.trim();
        if (!trimmed) return '<div class="col-item"></div>';
        const rendered = marked.parse(trimmed, { gfm: true, breaks: true, async: false });
        return `<div class="col-item">${typeof rendered === "string" ? rendered : trimmed}</div>`;
      });
      return `<div class="col-layout" data-cols="${n}">${items.join("")}</div>`;
    }
  );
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
  return wrapImageRows(applyImageSizingMetadata(processColBlocks(normalizedHtml)));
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

export default function RichEditor({ value, onChange, placeholder, editorKey, onImageDoubleClick }: Props) {
  const { t } = useI18n();
  const [markdown, setMarkdown] = useState<string>("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const editorLightbox = useLightbox();
  const [viewMode, setViewMode] = useState<EditorViewMode>("live");
  const markdownRef = useRef<string>("");
  const lastSyncedHtmlRef = useRef<string>("");
  const isFocusedRef = useRef(false);
  const pendingExternalHtmlRef = useRef<string | null>(null);
  const imageAliasMapRef = useRef<Map<string, string>>(new Map());
  const editorRef = useRef<HTMLDivElement>(null);
  const wysiwygRef = useRef<HTMLDivElement>(null);
  const wysiwygSyncLock = useRef(false);

  // Image drag-to-row state (mouse-based, not HTML5 drag API — more reliable in WebKit/Tauri)
  const imgDragRef = useRef<{
    img: HTMLImageElement;
    ghost: HTMLDivElement | null;
    started: boolean;
    startX: number;
    startY: number;
  } | null>(null);

  // Slash command menu state
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [slashMenuPos, setSlashMenuPos] = useState({ top: 0, left: 0 });
  const [slashMenuFilter, setSlashMenuFilter] = useState("");
  const [slashMenuIndex, setSlashMenuIndex] = useState(0);
  const slashMenuRangeRef = useRef<Range | null>(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);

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
    markdownRef.current = nextMarkdown;
    setMarkdown((current) => (current === nextMarkdown ? current : nextMarkdown));
    lastSyncedHtmlRef.current = html;
    // If already in live mode, immediately populate WYSIWYG with the computed markdown
    // (React state is async, so we can't rely on `markdown` state being up-to-date in effects)
    if (viewMode === "live" && wysiwygRef.current) {
      wysiwygSyncLock.current = true;
      wysiwygRef.current.innerHTML = markdownToWysiwygHtml(nextMarkdown) || "<p><br></p>";
      wysiwygSyncLock.current = false;
    }
  };

  // Cleanup document-level drag listeners on unmount
  useEffect(() => {
    return () => {
      if (imgDragRef.current) {
        if (imgDragRef.current.ghost) imgDragRef.current.ghost.remove();
        imgDragRef.current = null;
      }
      if (docMoveRef.current) document.removeEventListener("mousemove", docMoveRef.current);
      if (docUpRef.current) document.removeEventListener("mouseup", docUpRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    markdownRef.current = normalizedMarkdown;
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
      const ta = target || getTextarea();
      if (!ta) return;
      ta.focus();
      const cursor = start + text.length;
      ta.setSelectionRange(cursor, cursor);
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
        // 2-3 images → col-N syntax for side-by-side layout; otherwise separate paragraphs
        if (markdownImages.length >= 2 && markdownImages.length <= 3) {
          insertMarkdownAtCursor(`\n\`\`\`col-${markdownImages.length}\n${markdownImages.join("\n@@@\n")}\n\`\`\`\n`, target);
        } else {
          insertMarkdownAtCursor(`\n${markdownImages.join("\n\n")}\n`, target);
        }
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

  // ── WYSIWYG (一体模式) helpers ──

  const markdownToWysiwygHtml = (md: string): string => {
    const expanded = expandMarkdownImageSources(md);
    let html = markdownToHtml(expanded);
    // resolve img:// URLs to asset:// for display
    html = html.replace(/src="([^"]*)"/g, (_, url: string) => {
      return `src="${resolveEditorImageUrl(url)}"`;
    });
    // Disable native drag on images (we handle drag via mousedown)
    html = html.replace(/<img /gi, '<img draggable="false" ');
    return html;
  };

  const syncWysiwygToMarkdown = () => {
    if (!wysiwygRef.current || wysiwygSyncLock.current) return;
    const html = wysiwygRef.current.innerHTML;
    if (!html || html === "<p><br></p>" || html === "<br>") {
      if (lastSyncedHtmlRef.current !== "") {
        setMarkdown("");
        lastSyncedHtmlRef.current = "";
        onChange("");
      }
      return;
    }
    const md = compactMarkdownImageSources(htmlToMarkdown(html), true);
    const persistedHtml = markdownToPersistedHtml(md);
    // Skip if nothing changed — prevents unnecessary re-renders that break button clicks
    if (persistedHtml === lastSyncedHtmlRef.current) return;
    markdownRef.current = md;
    setMarkdown(md);
    lastSyncedHtmlRef.current = persistedHtml;
    onChange(persistedHtml);
  };

  // Initialize WYSIWYG content when switching TO live mode
  useEffect(() => {
    if (viewMode !== "live" || !wysiwygRef.current) return;
    wysiwygSyncLock.current = true;
    const html = markdownToWysiwygHtml(markdownRef.current) || "<p><br></p>";
    wysiwygRef.current.innerHTML = html;
    wysiwygSyncLock.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  // Force caret visibility via DOM API (bypasses all CSS specificity issues in WebKit/Tauri)
  useEffect(() => {
    if (viewMode === "live" && wysiwygRef.current) {
      const el = wysiwygRef.current;
      el.style.caretColor = "#0f1f29";
      el.style.setProperty("caret-color", "#0f1f29", "important");
    } else if (viewMode === "split" && editorRef.current) {
      // Find MDEditor textarea and force caret color
      const ta = editorRef.current.querySelector<HTMLTextAreaElement>(".w-md-editor-text-input");
      if (ta) {
        ta.style.setProperty("caret-color", "#0f1f29", "important");
      }
    }
  });

  const handleWysiwygInput = () => {
    syncWysiwygToMarkdown();

    // Slash command detection + filter update
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) { if (slashMenuOpen) closeSlashMenu(); return; }
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) { if (slashMenuOpen) closeSlashMenu(); return; }
    const text = node.textContent || "";
    const offset = range.startOffset;
    // Look for "/" backwards from cursor
    const before = text.slice(0, offset);
    const slashIdx = before.lastIndexOf("/");
    if (slashIdx >= 0) {
      const afterSlash = before.slice(slashIdx + 1);
      // Only valid if no space in the filter and slash is at start of line or after whitespace
      if (!/\s/.test(afterSlash) && (slashIdx === 0 || /\s/.test(before[slashIdx - 1]))) {
        if (!slashMenuOpen) {
          // Compute position for the popup based on caret
          const caretRect = range.getBoundingClientRect();
          const editorRect = wysiwygRef.current?.getBoundingClientRect() || { top: 0, left: 0 };
          setSlashMenuPos({
            top: caretRect.bottom - editorRect.top + 4,
            left: caretRect.left - editorRect.left
          });
        }
        setSlashMenuFilter(afterSlash);
        setSlashMenuIndex(0);
        // Store the range end so we can delete the slash text later
        const r = document.createRange();
        r.setStart(node, slashIdx);
        r.setEnd(node, offset);
        slashMenuRangeRef.current = r;
        if (!slashMenuOpen) setSlashMenuOpen(true);
        return;
      }
    }
    if (slashMenuOpen) closeSlashMenu();
  };

  const placeCaretAtStart = (el: Node | null) => {
    if (!el) return;
    const range = document.createRange();
    const sel = window.getSelection();
    if (!sel) return;
    range.selectNodeContents(el);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const handleWysiwygKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;

    // Slash menu keyboard navigation
    if (slashMenuOpen) {
      const filtered = getFilteredSlashCommands();
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashMenuIndex((prev) => (prev + 1) % Math.max(filtered.length, 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashMenuIndex((prev) => (prev - 1 + filtered.length) % Math.max(filtered.length, 1));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        if (filtered.length > 0) {
          e.preventDefault();
          executeSlashCommand(filtered[slashMenuIndex]);
        } else {
          closeSlashMenu();
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        closeSlashMenu();
        return;
      }
      // Let other keys pass through to update filter via onInput
    }

    if (e.key === " ") {
      const sel = window.getSelection();
      if (!sel?.rangeCount || !sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const node = range.startContainer;
      if (node.nodeType !== Node.TEXT_NODE) return;
      const text = node.textContent || "";
      const offset = range.startOffset;
      const lineText = text.slice(0, offset);

      // Helper: select & delete the trigger text, then apply block command
      const deleteAndExec = (start: number, end: number, cmd: string, arg?: string) => {
        e.preventDefault();
        const r = document.createRange();
        r.setStart(node, start);
        r.setEnd(node, end);
        sel.removeAllRanges();
        sel.addRange(r);
        document.execCommand("delete");
        document.execCommand(cmd, false, arg);
        wysiwygRef.current?.focus();
        syncWysiwygToMarkdown();
      };

      // Heading: # to ######
      const hm = /^(#{1,6})$/.exec(lineText);
      if (hm) {
        deleteAndExec(0, offset, "formatBlock", `h${hm[1].length}`);
        return;
      }

      // Blockquote: >
      if (lineText === ">") {
        deleteAndExec(0, offset, "formatBlock", "blockquote");
        return;
      }

      // Unordered list: - or *
      if (lineText === "-" || lineText === "*") {
        deleteAndExec(0, offset, "insertUnorderedList");
        return;
      }

      // Ordered list: 1.
      if (/^\d+\.$/.test(lineText)) {
        deleteAndExec(0, offset, "insertOrderedList");
        return;
      }
    }

    // Horizontal rule on Enter
    if (e.key === "Enter") {
      const sel = window.getSelection();
      if (!sel?.rangeCount || !sel.isCollapsed) return;
      const node = sel.getRangeAt(0).startContainer;
      if (node.nodeType !== Node.TEXT_NODE) return;
      const text = node.textContent || "";
      const before = text.slice(0, sel.getRangeAt(0).startOffset);

      // Code block: ``` or ```language
      const codeMatch = /^```(\w*)$/.exec(before.trim());
      if (codeMatch) {
        e.preventDefault();
        const lang = codeMatch[1] || "";
        // Remove the trigger text
        const after = text.slice(sel.getRangeAt(0).startOffset);
        node.textContent = after || "";
        // Remove the parent block if it became empty
        const parentBlock = node.parentElement;
        if (parentBlock && parentBlock !== wysiwygRef.current && !parentBlock.textContent?.trim()) {
          parentBlock.remove();
        }
        // Insert a styled code block
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        if (lang) {
          code.className = `language-${lang}`;
          pre.setAttribute("data-language", lang);
        }
        code.textContent = "\u200B";
        pre.appendChild(code);
        // Insert at cursor via execCommand to keep undo history
        const html = pre.outerHTML + "<p><br></p>";
        document.execCommand("insertHTML", false, html);
        // Place cursor inside the code block
        const editor = wysiwygRef.current;
        if (editor) {
          const insertedPre = editor.querySelector("pre:last-of-type code") || editor.querySelector("pre:last-of-type");
          if (insertedPre) {
            const r = document.createRange();
            r.selectNodeContents(insertedPre);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        }
        syncWysiwygToMarkdown();
        return;
      }

      if (/^(-{3,}|\*{3,}|_{3,})$/.test(before.trim())) {
        e.preventDefault();
        node.textContent = "";
        document.execCommand("insertHorizontalRule");
        syncWysiwygToMarkdown();
        return;
      }
    }

    // Cmd+shortcuts → sync after browser processes them
    const mod = e.metaKey || e.ctrlKey;
    if (mod && "biu".includes(e.key.toLowerCase())) {
      setTimeout(syncWysiwygToMarkdown, 0);
    }
    // Cmd+` → inline code
    if (mod && e.key === "`") {
      e.preventDefault();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
        const rng = sel.getRangeAt(0);
        const code = document.createElement("code");
        try { rng.surroundContents(code); } catch { /* cross-boundary */ }
      }
      syncWysiwygToMarkdown();
    }
    // Fullscreen toggle
    if (mod && e.shiftKey && e.key === "Enter") {
      e.preventDefault();
      setIsFullscreen((v) => !v);
    }
  };

  const handleWysiwygPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;
        void (async () => {
          try {
            const localSrc = await storeImageBlob(file, file.name);
            if (localSrc && wysiwygRef.current) {
              wysiwygRef.current.focus();
              const alias = rememberImageAlias(localSrc);
              const resolved = resolveEditorImageUrl(alias);
              document.execCommand("insertHTML", false, `<img draggable="false" src="${resolved}" alt="${file.name || "image"}" />`);
              syncWysiwygToMarkdown();
            }
          } catch (err) {
            logClipboardDebug("wysiwyg", "paste_image_failed", {
              error: err instanceof Error ? err.message : String(err)
            }, "error");
          }
        })();
        return;
      }
    }
    // Non-image paste: let browser handle, then sync
    setTimeout(syncWysiwygToMarkdown, 0);
  };

  // ── Image-row drag helpers ──

  /** Clean up an image-row after an image is removed: unwrap single remaining image, remove empty row */
  const cleanupImageRow = (row: HTMLElement | null) => {
    if (!row || !row.classList.contains("image-row")) return;
    const remaining = row.querySelectorAll("img");
    if (remaining.length === 0) {
      row.remove();
    } else if (remaining.length === 1) {
      const p = document.createElement("p");
      p.appendChild(remaining[0]);
      row.replaceWith(p);
    }
  };

  /** Merge dragged image with/near the target image to form or extend an image-row (max 3). */
  const mergeImagesInRow = (dragged: HTMLImageElement, target: HTMLImageElement, clientX: number) => {
    if (!wysiwygRef.current) return;

    const targetRow = target.closest(".image-row");
    const draggedRow = dragged.closest(".image-row");

    if (targetRow && targetRow !== draggedRow && targetRow.querySelectorAll("img").length >= 3) return;
    if (targetRow && targetRow === draggedRow) {
      const rect = target.getBoundingClientRect();
      const insertAfter = clientX > rect.left + rect.width / 2;
      dragged.remove();
      if (insertAfter) { target.after(dragged); } else { targetRow.insertBefore(dragged, target); }
      return;
    }

    const prevRow = dragged.closest(".image-row") as HTMLElement | null;
    const prevParent = dragged.parentElement;
    dragged.remove();

    if (prevRow) {
      cleanupImageRow(prevRow);
    } else if (prevParent && prevParent.tagName === "P" && !prevParent.textContent?.trim() && !prevParent.querySelector("img")) {
      prevParent.remove();
    }

    const rect = target.getBoundingClientRect();
    const insertAfter = clientX > rect.left + rect.width / 2;

    if (targetRow) {
      if (insertAfter) { target.after(dragged); } else { targetRow.insertBefore(dragged, target); }
    } else {
      const row = document.createElement("div");
      row.className = "image-row";
      target.replaceWith(row);
      if (insertAfter) { row.appendChild(target); row.appendChild(dragged); }
      else { row.appendChild(dragged); row.appendChild(target); }
    }
  };

  // Use refs for document-level handlers so addEventListener/removeEventListener remain paired
  const docMoveRef = useRef<((e: MouseEvent) => void) | null>(null);
  const docUpRef = useRef<((e: MouseEvent) => void) | null>(null);

  // Initialize stable handler functions once (reads refs, always current)
  if (!docMoveRef.current) {
    const cleanupDrag = () => {
      const st = imgDragRef.current;
      if (st) {
        if (st.ghost) st.ghost.remove();
        st.img.classList.remove("img-dragging");
      }
      imgDragRef.current = null;
      const root = wysiwygRef.current;
      if (root) {
        root.querySelectorAll("img.drop-target-left, img.drop-target-right").forEach((el) => {
          el.classList.remove("drop-target-left", "drop-target-right");
        });
        const pane = root.parentElement;
        if (pane) pane.querySelectorAll(".drop-line-indicator").forEach((el) => el.remove());
      }
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", docMoveRef.current!);
      document.removeEventListener("mouseup", docUpRef.current!);
    };

    docMoveRef.current = (e: MouseEvent) => {
      const state = imgDragRef.current;
      if (!state) return;

      if (!state.started) {
        const dx = e.clientX - state.startX;
        const dy = e.clientY - state.startY;
        if (Math.sqrt(dx * dx + dy * dy) < 8) return;
        state.started = true;
        state.img.classList.add("img-dragging");
        document.body.style.userSelect = "none";
        window.getSelection()?.removeAllRanges();

        const ghost = document.createElement("div");
        ghost.className = "image-drag-ghost";
        const clone = state.img.cloneNode(true) as HTMLImageElement;
        clone.removeAttribute("class");
        clone.style.cssText = "width:80px;height:auto;border-radius:6px;pointer-events:none;";
        ghost.appendChild(clone);
        document.body.appendChild(ghost);
        state.ghost = ghost;
      }

      if (state.ghost) {
        state.ghost.style.left = `${e.clientX + 12}px`;
        state.ghost.style.top = `${e.clientY + 12}px`;
      }

      // Highlight potential drop target
      const root = wysiwygRef.current;
      if (root) {
        root.querySelectorAll("img.drop-target-left, img.drop-target-right").forEach((el) => {
          el.classList.remove("drop-target-left", "drop-target-right");
        });
        const pane = root.parentElement;
        if (pane) pane.querySelectorAll(".drop-line-indicator").forEach((el) => el.remove());
      }
      if (state.ghost) state.ghost.style.display = "none";
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (state.ghost) state.ghost.style.display = "";
      if (el && el.tagName === "IMG" && el !== state.img && root?.contains(el)) {
        const rect = el.getBoundingClientRect();
        if (e.clientX > rect.left + rect.width / 2) {
          el.classList.add("drop-target-right");
        } else {
          el.classList.add("drop-target-left");
        }
      } else if (el && root?.contains(el) && state.img.closest(".image-row")) {
        // Dragging from a row onto non-image area: show a horizontal line indicator
        let dropBlock: HTMLElement | null = el as HTMLElement;
        while (dropBlock && dropBlock !== root && !["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "BLOCKQUOTE", "HR"].includes(dropBlock.tagName)) {
          dropBlock = dropBlock.parentElement;
        }
        if (dropBlock && dropBlock !== root) {
          const blockRect = dropBlock.getBoundingClientRect();
          const pane = root.parentElement;
          if (pane) {
            const paneRect = pane.getBoundingClientRect();
            const line = document.createElement("div");
            line.className = "drop-line-indicator";
            const insertBefore = e.clientY <= blockRect.top + blockRect.height / 2;
            const top = insertBefore
              ? blockRect.top - paneRect.top - 1
              : blockRect.bottom - paneRect.top - 1;
            line.style.top = `${top}px`;
            pane.appendChild(line);
          }
        }
      }
    };

    docUpRef.current = (e: MouseEvent) => {
      const state = imgDragRef.current;
      if (!state || !state.started) { cleanupDrag(); return; }

      if (state.ghost) state.ghost.style.display = "none";
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (state.ghost) state.ghost.style.display = "";

      const dragged = state.img;
      const draggedRow = dragged.closest(".image-row") as HTMLElement | null;
      cleanupDrag();

      const root = wysiwygRef.current;
      if (!root) return;

      // Drop onto another image → merge into row
      if (el && el.tagName === "IMG" && el !== dragged && root.contains(el)) {
        mergeImagesInRow(dragged, el as HTMLImageElement, e.clientX);
        syncWysiwygToMarkdown();
        return;
      }

      // Drop onto non-image area → extract from row as standalone image
      if (draggedRow && el && root.contains(el)) {
        // Find the nearest block-level element at the drop point
        let dropBlock: HTMLElement | null = el as HTMLElement;
        while (dropBlock && dropBlock !== root && !["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "BLOCKQUOTE", "HR"].includes(dropBlock.tagName)) {
          dropBlock = dropBlock.parentElement;
        }
        if (!dropBlock || dropBlock === root) dropBlock = null;

        // Remove from current row
        const prevRow = dragged.closest(".image-row") as HTMLElement | null;
        dragged.remove();
        if (prevRow) cleanupImageRow(prevRow);

        // Create standalone paragraph for the extracted image
        const p = document.createElement("p");
        p.appendChild(dragged);

        if (dropBlock) {
          // Insert before or after based on vertical position
          const blockRect = dropBlock.getBoundingClientRect();
          if (e.clientY > blockRect.top + blockRect.height / 2) {
            dropBlock.after(p);
          } else {
            dropBlock.before(p);
          }
        } else {
          root.appendChild(p);
        }
        syncWysiwygToMarkdown();
      }
    };
  }

  /** Prevent native contentEditable image drag */
  const handleWysiwygNativeDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).tagName === "IMG") {
      e.preventDefault();
    }
  };

  /** Allow external file drops */
  const handleWysiwygDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const handleWysiwygImgMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName !== "IMG") return;

    e.preventDefault();

    imgDragRef.current = {
      img: target as HTMLImageElement,
      ghost: null,
      started: false,
      startX: e.clientX,
      startY: e.clientY,
    };

    document.addEventListener("mousemove", docMoveRef.current!);
    document.addEventListener("mouseup", docUpRef.current!);
  };

  /** Click on empty area below content → create trailing paragraph and place cursor there */
  const handleWysiwygClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const root = wysiwygRef.current;
    if (!root) return;
    // Only handle clicks directly on the contentEditable root (not on children)
    if (e.target !== root) return;
    const lastChild = root.lastElementChild;
    if (!lastChild) return;
    const lastRect = lastChild.getBoundingClientRect();
    // Click is below the last element
    if (e.clientY > lastRect.bottom) {
      // Ensure a trailing <p><br></p>
      let trailingP = lastChild;
      if (trailingP.tagName !== "P" || trailingP.textContent?.trim() || trailingP.querySelector("img")) {
        const p = document.createElement("p");
        p.innerHTML = "<br>";
        root.appendChild(p);
        trailingP = p;
      }
      // Place cursor in the trailing paragraph
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(trailingP);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  };

  const handleWysiwygDrop = (e: React.DragEvent<HTMLDivElement>) => {
    // ── External file drop ──
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    e.preventDefault();
    void (async () => {
      if (files.length >= 2) {
        // Multiple files → create an image-row (max 3)
        const row = document.createElement("div");
        row.className = "image-row";
        for (const file of files.slice(0, 3)) {
          try {
            const localSrc = await storeImageBlob(file, file.name);
            if (localSrc) {
              const alias = rememberImageAlias(localSrc);
              const resolved = resolveEditorImageUrl(alias);
              const img = document.createElement("img");
              img.src = resolved;
              img.alt = file.name || "image";
              img.draggable = false;
              row.appendChild(img);
            }
          } catch { /* skip */ }
        }
        if (row.childElementCount > 0 && wysiwygRef.current) {
          wysiwygRef.current.focus();
          // Try to insert at caret; fall back to appending at end
          const sel = window.getSelection();
          if (sel && sel.rangeCount) {
            const range = sel.getRangeAt(0);
            range.collapse(false);
            range.insertNode(row);
          } else {
            wysiwygRef.current.appendChild(row);
          }
        }
      } else {
        // Single file → existing behaviour
        for (const file of files) {
          try {
            const localSrc = await storeImageBlob(file, file.name);
            if (localSrc && wysiwygRef.current) {
              wysiwygRef.current.focus();
              const alias = rememberImageAlias(localSrc);
              const resolved = resolveEditorImageUrl(alias);
              document.execCommand("insertHTML", false, `<img draggable="false" src="${resolved}" alt="${file.name || "image"}" />`);
            }
          } catch { /* skip */ }
        }
      }
      syncWysiwygToMarkdown();
    })();
  };

  // ── End WYSIWYG helpers ──

  const getTextarea = (): HTMLTextAreaElement | null => {
    return editorRef.current?.querySelector("textarea") ?? null;
  };

  /** Prevent toolbar buttons from stealing focus from the textarea */
  const preventBlur = (e: React.MouseEvent) => { e.preventDefault(); };

  const wrapSelection = (before: string, after: string) => {
    const textarea = getTextarea();
    if (!textarea) return;
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    const text = textarea.value;
    const selected = text.slice(start, end);
    const wrapped = `${before}${selected || t("editor.defaultText")}${after}`;
    const next = `${text.slice(0, start)}${wrapped}${text.slice(end)}`;
    applyMarkdown(next);
    window.requestAnimationFrame(() => {
      const ta = getTextarea();
      if (!ta) return;
      ta.focus();
      const newStart = start + before.length;
      const newEnd = newStart + (selected || t("editor.defaultText")).length;
      ta.setSelectionRange(newStart, newEnd);
    });
  };

  const insertAtCursorRaw = (text: string) => {
    const textarea = getTextarea();
    insertMarkdownAtCursor(text, textarea);
  };

  const wysiwygExec = (cmd: string, value?: string) => {
    if (!wysiwygRef.current) return;
    wysiwygRef.current.focus();
    document.execCommand(cmd, false, value);
    syncWysiwygToMarkdown();
  };

  const toolbarActions = {
    bold: () => {
      if (viewMode === "live") { wysiwygExec("bold"); return; }
      wrapSelection("**", "**");
    },
    italic: () => {
      if (viewMode === "live") { wysiwygExec("italic"); return; }
      wrapSelection("*", "*");
    },
    strikethrough: () => {
      if (viewMode === "live") { wysiwygExec("strikeThrough"); return; }
      wrapSelection("~~", "~~");
    },
    code: () => {
      if (viewMode === "live" && wysiwygRef.current) {
        wysiwygRef.current.focus();
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const rng = sel.getRangeAt(0);
          const code = document.createElement("code");
          try { rng.surroundContents(code); } catch { /* skip */ }
        }
        syncWysiwygToMarkdown();
        return;
      }
      wrapSelection("`", "`");
    },
    heading: () => {
      if (viewMode === "live" && wysiwygRef.current) {
        wysiwygRef.current.focus();
        const sel = window.getSelection();
        if (!sel?.anchorNode) return;
        const el = (sel.anchorNode.nodeType === Node.TEXT_NODE
          ? sel.anchorNode.parentElement
          : sel.anchorNode) as HTMLElement;
        const tag = el?.tagName?.toLowerCase() || "";
        const hm = /^h([1-6])$/.exec(tag);
        const cur = hm ? parseInt(hm[1]) : 0;
        const nxt = cur >= 6 ? 0 : cur + 1;
        document.execCommand("formatBlock", false, nxt === 0 ? "p" : `h${nxt}`);
        syncWysiwygToMarkdown();
        return;
      }
      const textarea = getTextarea();
      if (!textarea) return;
      const start = textarea.selectionStart ?? 0;
      const text = textarea.value;
      const lineStart = text.lastIndexOf("\n", start - 1) + 1;
      const lineContent = text.slice(lineStart, start);
      const headingMatch = /^(#{1,6})\s?/.exec(lineContent);
      const level = headingMatch ? Math.min(headingMatch[1].length + 1, 6) : 1;
      const prefix = "#".repeat(level) + " ";
      if (headingMatch) {
        const next = text.slice(0, lineStart) + prefix + text.slice(lineStart + headingMatch[0].length);
        applyMarkdown(next);
      } else {
        const next = text.slice(0, lineStart) + prefix + text.slice(lineStart);
        applyMarkdown(next);
      }
    },
    quote: () => {
      if (viewMode === "live") { wysiwygExec("formatBlock", "blockquote"); return; }
      insertAtCursorRaw("\n> ");
    },
    ul: () => {
      if (viewMode === "live") { wysiwygExec("insertUnorderedList"); return; }
      insertAtCursorRaw("\n- ");
    },
    ol: () => {
      if (viewMode === "live") { wysiwygExec("insertOrderedList"); return; }
      insertAtCursorRaw("\n1. ");
    },
    link: () => {
      if (viewMode === "live" && wysiwygRef.current) {
        wysiwygRef.current.focus();
        const url = prompt(t("editor.linkPrompt"), "https://");
        if (url) {
          document.execCommand("createLink", false, url);
          syncWysiwygToMarkdown();
        }
        return;
      }
      wrapSelection("[", "](url)");
    },
    codeBlock: () => {
      if (viewMode === "live") {
        wysiwygExec("insertHTML", `<pre><code>${t("editor.code")}</code></pre><p><br></p>`);
        return;
      }
      insertAtCursorRaw(`\n\`\`\`\n${t("editor.code")}\n\`\`\`\n`);
    },
    hr: () => {
      if (viewMode === "live") { wysiwygExec("insertHorizontalRule"); return; }
      insertAtCursorRaw("\n---\n");
    },
    table: () => {
      if (viewMode === "live") {
        wysiwygExec("insertHTML", `<table><thead><tr><th>${t("editor.col")}1</th><th>${t("editor.col")}2</th><th>${t("editor.col")}3</th></tr></thead><tbody><tr><td>${t("editor.data")}</td><td>${t("editor.data")}</td><td>${t("editor.data")}</td></tr></tbody></table><p><br></p>`);
        return;
      }
      insertAtCursorRaw(`\n| ${t("editor.col")}1 | ${t("editor.col")}2 | ${t("editor.col")}3 |\n| --- | --- | --- |\n| ${t("editor.data")} | ${t("editor.data")} | ${t("editor.data")} |\n`);
    },
  };

  // ── Slash command menu ──
  type SlashCommandItem = { icon: string; label: string; keywords: string; action: () => void };
  const slashCommands: SlashCommandItem[] = [
    { icon: "H1", label: t("editor.heading1"), keywords: t("kw.heading") + " h1", action: () => wysiwygExec("formatBlock", "h1") },
    { icon: "H2", label: t("editor.heading2"), keywords: t("kw.heading") + " h2", action: () => wysiwygExec("formatBlock", "h2") },
    { icon: "H3", label: t("editor.heading3"), keywords: t("kw.heading") + " h3", action: () => wysiwygExec("formatBlock", "h3") },
    { icon: "•", label: t("editor.bulletList"), keywords: t("kw.bulletList"), action: () => wysiwygExec("insertUnorderedList") },
    { icon: "1.", label: t("editor.orderedList"), keywords: t("kw.orderedList"), action: () => wysiwygExec("insertOrderedList") },
    { icon: "❝", label: t("editor.quote"), keywords: t("kw.quote"), action: () => wysiwygExec("formatBlock", "blockquote") },
    { icon: "⌨", label: t("editor.codeBlock"), keywords: t("kw.codeBlock"), action: () => wysiwygExec("insertHTML", '<pre><code>\u200B</code></pre><p><br></p>') },
    { icon: "━", label: t("editor.divider"), keywords: t("kw.divider"), action: () => wysiwygExec("insertHorizontalRule") },
    { icon: "▦", label: t("editor.table"), keywords: t("kw.table"), action: () => wysiwygExec("insertHTML", `<table><thead><tr><th>${t("editor.col")}1</th><th>${t("editor.col")}2</th><th>${t("editor.col")}3</th></tr></thead><tbody><tr><td>${t("editor.data")}</td><td>${t("editor.data")}</td><td>${t("editor.data")}</td></tr></tbody></table><p><br></p>`) },
    { icon: "🔗", label: t("editor.link"), keywords: t("kw.link"), action: () => { const url = prompt(t("editor.linkPrompt"), "https://"); if (url) document.execCommand("createLink", false, url); } },
    { icon: "B", label: t("editor.bold"), keywords: t("kw.bold"), action: () => document.execCommand("bold") },
    { icon: "I", label: t("editor.italic"), keywords: t("kw.italic"), action: () => document.execCommand("italic") },
    { icon: "S̶", label: t("editor.strikethrough"), keywords: t("kw.strikethrough"), action: () => document.execCommand("strikethrough") },
  ];

  const getFilteredSlashCommands = () => {
    if (!slashMenuFilter) return slashCommands;
    const q = slashMenuFilter.toLowerCase();
    return slashCommands.filter((c) => c.label.toLowerCase().includes(q) || c.keywords.toLowerCase().includes(q));
  };

  const closeSlashMenu = () => {
    if (!slashMenuOpen) return; // avoid unnecessary re-renders
    setSlashMenuOpen(false);
    setSlashMenuFilter("");
    setSlashMenuIndex(0);
    slashMenuRangeRef.current = null;
  };

  const executeSlashCommand = (cmd: SlashCommandItem) => {
    // Delete the "/filter" text first
    const range = slashMenuRangeRef.current;
    if (range && wysiwygRef.current) {
      const sel = window.getSelection();
      if (sel) {
        // Expand range to cover /+filter text
        sel.removeAllRanges();
        sel.addRange(range);
        // Delete the slash and any filter text
        const node = range.startContainer;
        if (node.nodeType === Node.TEXT_NODE) {
          const content = node.textContent || "";
          const slashStart = content.lastIndexOf("/", range.startOffset);
          if (slashStart >= 0) {
            const r2 = document.createRange();
            r2.setStart(node, slashStart);
            r2.setEnd(node, range.endOffset);
            sel.removeAllRanges();
            sel.addRange(r2);
            document.execCommand("delete");
          }
        }
      }
    }
    closeSlashMenu();
    wysiwygRef.current?.focus();
    cmd.action();
    syncWysiwygToMarkdown();
  };

  const handleEditorKeyDownEnhanced = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // call original handler first
    handleEditorKeyDown(event);
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;

    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;

    switch (event.key.toLowerCase()) {
      case "b":
        event.preventDefault();
        toolbarActions.bold();
        break;
      case "i":
        event.preventDefault();
        toolbarActions.italic();
        break;
      case "k":
        event.preventDefault();
        toolbarActions.link();
        break;
      case "d":
        if (event.shiftKey) {
          event.preventDefault();
          toolbarActions.strikethrough();
        }
        break;
      case "`":
        event.preventDefault();
        if (event.shiftKey) {
          toolbarActions.codeBlock();
        } else {
          toolbarActions.code();
        }
        break;
      case "enter":
        if (event.shiftKey) {
          event.preventDefault();
          setIsFullscreen((val) => !val);
        }
        break;
    }
  };

  const handlePreviewImageDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const img = target.closest("img");
    if (!img) return;
    const src = img.getAttribute("src")?.trim() || "";
    if (!src) return;
    event.preventDefault();
    if (onImageDoubleClick) {
      onImageDoubleClick(src);
    } else {
      editorLightbox.open(src);
    }
  };

  /** Ctrl+Click on preview: find nearest text/image in the markdown source and scroll/focus editor */
  const handlePreviewCtrlClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const target = event.target as HTMLElement;
    event.preventDefault();
    const textarea = getTextarea();
    if (!textarea) return;

    // If clicked on an image, find its src in markdown
    const img = target.closest("img");
    if (img) {
      const src = img.getAttribute("src") || "";
      // Try to find the image in markdown by its src or alias
      // Images in markdown look like ![alt](src) or ![alt](img://alias)
      let idx = -1;
      // Try direct src match
      if (src) {
        idx = markdown.indexOf(src);
        // Also try the alias form
        if (idx < 0) {
          // Check if it's an asset:// URL, find matching img:// alias
          for (const [alias, resolved] of imageAliasMapRef.current.entries()) {
            const resolvedUrl = resolveEditorImageUrl(alias);
            if (resolvedUrl === src || resolved === src) {
              idx = markdown.indexOf(alias);
              if (idx >= 0) break;
            }
          }
        }
        // Try finding any ![...](...) that contains a portion of the src
        if (idx < 0) {
          const srcBase = src.split("/").pop() || src;
          if (srcBase.length > 4) idx = markdown.indexOf(srcBase);
        }
      }
      if (idx >= 0) {
        // Find the full ![alt](src) range enclosing this index
        let selectStart = idx;
        let selectEnd = idx + 1;
        // Walk backwards to find "!["
        const bangIdx = markdown.lastIndexOf("![", idx);
        if (bangIdx >= 0) {
          // Walk forward from bangIdx to find the closing ")"
          const closeParen = markdown.indexOf(")", bangIdx);
          if (closeParen > bangIdx) {
            selectStart = bangIdx;
            selectEnd = closeParen + 1;
          }
        }
        textarea.focus();
        textarea.setSelectionRange(selectStart, selectEnd);
        const linesBefore = markdown.slice(0, selectStart).split("\n").length;
        const lineHeight = 22;
        textarea.scrollTop = Math.max(0, (linesBefore - 3) * lineHeight);
      }
      return;
    }

    // Text content click
    const clickedText = (target.textContent || "").trim().slice(0, 60);
    if (!clickedText) return;

    // Search for a fragment of the clicked text inside the markdown source
    const searchLen = Math.min(clickedText.length, 30);
    const fragment = clickedText.slice(0, searchLen);
    const idx = markdown.indexOf(fragment);
    if (idx >= 0) {
      textarea.focus();
      textarea.setSelectionRange(idx, idx + fragment.length);
      // Scroll textarea to the found position
      const linesBefore = markdown.slice(0, idx).split("\n").length;
      const lineHeight = 22; // approximate
      textarea.scrollTop = Math.max(0, (linesBefore - 3) * lineHeight);
    }
  };


  // Close fullscreen on Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  const previewMarkdownComponent = (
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
  );

  return (
    <div
      className={`rich-editor-shell${isFullscreen ? " rich-editor-fullscreen" : ""}`}
      data-color-mode="light"
      ref={editorRef}
    >
      <div className="rich-toolbar">
        <div className="rich-toolbar-left">
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.heading} title={t("editor.headingCycle")}>H</button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.bold} title={t("editor.boldShortcut")}><strong>B</strong></button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.italic} title={t("editor.italicShortcut")}><em>I</em></button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.strikethrough} title={t("editor.strikeShortcut")}><s>S</s></button>
          <span className="rich-toolbar-sep" />
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.code} title={t("editor.inlineCode")}>&lt;/&gt;</button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.codeBlock} title={t("editor.codeBlockShortcut")}>⧈</button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.quote} title={t("editor.quoteTitle")}>❝</button>
          <span className="rich-toolbar-sep" />
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.ul} title={t("editor.ulTitle")}>•</button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.ol} title={t("editor.olTitle")}>1.</button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.table} title={t("editor.tableTitle")}>⊞</button>
          <span className="rich-toolbar-sep" />
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.link} title={t("editor.linkShortcut")}>🔗</button>
          <button type="button" className="rich-toolbar-btn" onMouseDown={preventBlur} onClick={toolbarActions.hr} title={t("editor.hrTitle")}>―</button>
          <span className="rich-toolbar-sep" />
          <button
            type="button"
            className={`rich-toolbar-btn${viewMode === "split" ? " active" : ""}`}
            onMouseDown={preventBlur}
            onClick={() => setViewMode("split")}
            title={t("editor.splitModeTitle")}
          >
            ⧉
          </button>
          <button
            type="button"
            className={`rich-toolbar-btn${viewMode === "live" ? " active" : ""}`}
            onMouseDown={preventBlur}
            onClick={() => setViewMode("live")}
            title={t("editor.liveModeTitle")}
          >
            ◱
          </button>
          <span className="rich-toolbar-sep" />
          <button
            type="button"
            className="rich-toolbar-btn"
            onMouseDown={preventBlur}
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? t("editor.fullscreenExit") : t("editor.fullscreenEnter")}
          >
            {isFullscreen ? "⊗" : "⛶"}
          </button>
        </div>
        <span className="rich-toolbar-tip" title={t("editor.tipDetail")}>{t("editor.tip")}</span>
      </div>
      <div className={`rich-editor-split${viewMode === "live" ? " mode-live" : ""}`}>
        {viewMode === "live" ? (
          <div className="rich-editor-pane rich-editor-pane-wysiwyg wmde-markdown" style={{ position: "relative" }}>
            <div
              ref={wysiwygRef}
              className="rich-editor-wysiwyg"
              contentEditable
              suppressContentEditableWarning
              style={{ caretColor: "#0f1f29" }}
              data-placeholder={placeholder ?? t("editor.wysiwygPlaceholder")}
              onInput={handleWysiwygInput}
              onKeyDown={handleWysiwygKeyDown}
              onPaste={handleWysiwygPaste}
              onDrop={handleWysiwygDrop}
              onDragStart={handleWysiwygNativeDragStart}
              onDragOver={handleWysiwygDragOver}
              onMouseDown={handleWysiwygImgMouseDown}
              onClick={handleWysiwygClick}
              onDoubleClick={handlePreviewImageDoubleClick}
              onCopy={handlePreviewCopy}
              onFocus={() => { isFocusedRef.current = true; }}
              onBlur={() => {
                isFocusedRef.current = false;
                // Content is already synced on every input event via handleWysiwygInput.
                // Do NOT call syncWysiwygToMarkdown() here — it triggers onChange/re-render
                // which unmounts buttons mid-click, causing the "need to click twice" bug.
                setTimeout(() => {
                  if (!wysiwygRef.current?.contains(document.activeElement)) closeSlashMenu();
                }, 100);
              }}
            />
            {slashMenuOpen && (() => {
              const filtered = getFilteredSlashCommands();
              return filtered.length > 0 ? (
                <div
                  ref={slashMenuRef}
                  className="slash-command-menu"
                  style={{ top: slashMenuPos.top, left: slashMenuPos.left }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  {filtered.map((cmd, i) => (
                    <div
                      key={cmd.label}
                      className={`slash-command-item${i === slashMenuIndex ? " active" : ""}`}
                      onClick={() => executeSlashCommand(cmd)}
                      onMouseEnter={() => setSlashMenuIndex(i)}
                    >
                      <span className="slash-command-icon">{cmd.icon}</span>
                      <span className="slash-command-label">{cmd.label}</span>
                    </div>
                  ))}
                </div>
              ) : null;
            })()}
          </div>
        ) : (
          <>
            <div className="rich-editor-pane rich-editor-pane-editor">
              <MDEditor
                key={editorKey}
                value={markdown}
                onChange={(next) => applyMarkdown(next ?? "")}
                preview="edit"
                highlightEnable={false}
                height={isFullscreen ? "100%" : EDITOR_HEIGHT}
                minHeight={isFullscreen ? 200 : EDITOR_HEIGHT}
                visibleDragbar={true}
                toolbarBottom={false}
                hideToolbar={true}
                textareaProps={{
                  placeholder: placeholder ?? t("editor.splitPlaceholder"),
                  onCopy: handleCopy,
                  onPaste: handlePaste,
                  onDrop: handleDrop,
                  onKeyDown: handleEditorKeyDownEnhanced,
                  onFocus: () => {
                    isFocusedRef.current = true;
                  },
                  onBlur: () => {
                    isFocusedRef.current = false;
                    // Defer pending sync to avoid re-render that blocks button clicks
                    setTimeout(() => {
                      const pending = pendingExternalHtmlRef.current;
                      pendingExternalHtmlRef.current = null;
                      if (pending !== null && pending !== lastSyncedHtmlRef.current) {
                        syncFromHtml(pending);
                      }
                    }, 0);
                  }
                }}
              />
            </div>
            <div className="rich-editor-pane rich-editor-pane-preview note-preview">
              <div
                className="rich-editor-preview-scroll"
                tabIndex={0}
                onCopy={handlePreviewCopy}
                onDoubleClick={handlePreviewImageDoubleClick}
                onClick={handlePreviewCtrlClick}
              >
                {previewMarkdownComponent}
              </div>
            </div>
          </>
        )}
      </div>

      {editorLightbox.imageSrc && (
        <Lightbox
          imageSrc={editorLightbox.imageSrc}
          zoom={editorLightbox.zoom}
          pan={editorLightbox.pan}
          onClose={editorLightbox.close}
          onWheel={editorLightbox.onWheel}
          onMouseDown={editorLightbox.onMouseDown}
          onMouseMove={editorLightbox.onMouseMove}
          onMouseUp={editorLightbox.onMouseUp}
          onMouseLeave={editorLightbox.onMouseLeave}
        />
      )}
    </div>
  );
}
