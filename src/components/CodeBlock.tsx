import { useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export interface CodeLangOption {
  value: string;
  label: string;
}

export const CODE_LANG_OPTIONS: CodeLangOption[] = [
  { value: "python", label: "Python" },
  { value: "cpp", label: "C++ / CUDA" },
  { value: "rust", label: "Rust" },
  { value: "typescript", label: "TypeScript" },
  { value: "javascript", label: "JavaScript" },
  { value: "bash", label: "Bash / Shell" },
  { value: "sql", label: "SQL" },
  { value: "json", label: "JSON" },
  { value: "text", label: "纯文本" }
];

type TokenKind =
  | "plain"
  | "comment"
  | "string"
  | "keyword"
  | "builtin"
  | "func"
  | "type"
  | "number"
  | "decorator"
  | "operator";

interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS: Record<string, Set<string>> = {
  python: new Set([
    "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del",
    "elif", "else", "except", "False", "finally", "for", "from", "global", "if", "import",
    "in", "is", "lambda", "match", "case", "None", "nonlocal", "not", "or", "pass", "raise",
    "return", "True", "try", "while", "with", "yield", "self", "cls"
  ]),
  cpp: new Set([
    "auto", "bool", "break", "case", "catch", "char", "class", "const", "constexpr",
    "continue", "default", "delete", "do", "double", "else", "enum", "explicit", "extern",
    "false", "float", "for", "friend", "if", "inline", "int", "long", "namespace", "new",
    "noexcept", "nullptr", "operator", "override", "final", "private", "protected", "public",
    "return", "short", "signed", "sizeof", "static", "struct", "switch", "template", "this",
    "throw", "true", "try", "typedef", "typename", "unsigned", "using", "virtual", "void",
    "volatile", "while", "__global__", "__device__", "__host__", "__shared__", "__constant__"
  ]),
  rust: new Set([
    "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum",
    "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod",
    "move", "mut", "pub", "ref", "return", "self", "Self", "static", "struct", "super",
    "trait", "true", "type", "unsafe", "use", "where", "while"
  ]),
  typescript: new Set([
    "as", "async", "await", "break", "case", "catch", "class", "const", "continue", "default",
    "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for", "from",
    "function", "if", "implements", "import", "in", "instanceof", "interface", "keyof", "let",
    "new", "null", "of", "private", "protected", "public", "readonly", "return", "static",
    "super", "switch", "this", "throw", "true", "try", "type", "typeof", "undefined", "var",
    "void", "while", "yield"
  ]),
  bash: new Set([
    "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "until", "case",
    "esac", "function", "return", "export", "local", "echo", "cd", "sudo", "set", "source",
    "exit", "unset", "readonly", "shift"
  ]),
  sql: new Set([
    "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "CREATE",
    "TABLE", "DROP", "ALTER", "JOIN", "LEFT", "RIGHT", "INNER", "OUTER", "FULL", "CROSS",
    "ON", "AND", "OR", "NOT", "IN", "IS", "NULL", "ORDER", "BY", "GROUP", "HAVING", "LIMIT",
    "OFFSET", "AS", "DISTINCT", "CASE", "WHEN", "THEN", "ELSE", "END", "EXISTS", "PRIMARY",
    "KEY", "FOREIGN", "REFERENCES", "INDEX", "UNIQUE", "DEFAULT", "UNION", "ALL", "ASC", "DESC"
  ]),
  json: new Set(["true", "false", "null"])
};

const BUILTINS: Record<string, Set<string>> = {
  python: new Set([
    "abs", "all", "any", "ascii", "bin", "bool", "breakpoint", "bytearray", "bytes",
    "callable", "chr", "classmethod", "compile", "complex", "delattr", "dict", "dir",
    "divmod", "enumerate", "eval", "exec", "filter", "float", "format", "frozenset",
    "getattr", "globals", "hasattr", "hash", "help", "hex", "id", "input", "int",
    "isinstance", "issubclass", "iter", "len", "list", "locals", "map", "max", "memoryview",
    "min", "next", "object", "oct", "open", "ord", "pow", "print", "property", "range",
    "repr", "reversed", "round", "set", "setattr", "slice", "sorted", "staticmethod", "str",
    "sum", "super", "tuple", "type", "vars", "zip",
    "Exception", "ValueError", "TypeError", "KeyError", "IndexError", "RuntimeError",
    "NotImplementedError", "StopIteration", "AttributeError", "AssertionError", "OSError"
  ]),
  cpp: new Set([
    "std", "vector", "string", "map", "unordered_map", "set", "unordered_set", "pair",
    "tuple", "array", "queue", "stack", "priority_queue", "cout", "cin", "cerr", "endl",
    "printf", "fprintf", "sprintf", "malloc", "free", "memcpy", "memset", "size_t",
    "ptrdiff_t", "int8_t", "int16_t", "int32_t", "int64_t", "uint8_t", "uint16_t",
    "uint32_t", "uint64_t", "threadIdx", "blockIdx", "blockDim", "gridDim", "warpSize",
    "__syncthreads", "atomicAdd", "make_pair", "make_shared", "make_unique", "move",
    "forward", "min", "max", "swap", "sort", "abs"
  ]),
  rust: new Set([
    "Vec", "String", "Option", "Result", "Some", "None", "Ok", "Err", "Box", "Rc", "Arc",
    "RefCell", "Mutex", "RwLock", "HashMap", "HashSet", "BTreeMap", "BTreeSet", "VecDeque",
    "i8", "i16", "i32", "i64", "i128", "isize", "u8", "u16", "u32", "u64", "u128", "usize",
    "f32", "f64", "bool", "char", "str", "Copy", "Clone", "Debug", "Default", "Display",
    "PartialEq", "Eq", "PartialOrd", "Ord", "Hash", "Iterator", "From", "Into", "Send", "Sync"
  ]),
  typescript: new Set([
    "console", "Math", "JSON", "Object", "Array", "String", "Number", "Boolean", "Symbol",
    "BigInt", "Promise", "Map", "Set", "WeakMap", "WeakSet", "Date", "RegExp", "Error",
    "TypeError", "RangeError", "URL", "fetch", "setTimeout", "setInterval", "clearTimeout",
    "clearInterval", "parseInt", "parseFloat", "isNaN", "isFinite", "Infinity", "NaN",
    "window", "document", "globalThis", "process", "Buffer", "Record", "Partial", "Required",
    "Pick", "Omit", "Readonly", "ReturnType", "Awaited", "number", "string", "boolean",
    "any", "unknown", "never", "object"
  ]),
  bash: new Set([
    "grep", "sed", "awk", "find", "xargs", "cat", "head", "tail", "sort", "uniq", "wc",
    "cut", "tr", "ls", "cp", "mv", "rm", "mkdir", "chmod", "chown", "curl", "wget", "tar",
    "gzip", "ssh", "scp", "rsync", "git", "docker", "python", "python3", "pip", "npm",
    "cargo", "make", "kill", "ps", "env", "pwd", "which", "test", "true", "false"
  ]),
  sql: new Set([
    "COUNT", "SUM", "AVG", "MIN", "MAX", "COALESCE", "IFNULL", "NULLIF", "CAST", "LOWER",
    "UPPER", "LENGTH", "SUBSTR", "TRIM", "NOW", "DATE", "DATETIME", "STRFTIME", "INTEGER",
    "TEXT", "REAL", "BLOB", "VARCHAR", "BOOLEAN", "TIMESTAMP"
  ])
};

function normalizeLang(raw?: string): string {
  const l = (raw ?? "").trim().toLowerCase();
  if (l === "py" || l === "python3") return "python";
  if (l === "c" || l === "c++" || l === "cc" || l === "cxx" || l === "cu" || l === "cuda" || l === "h" || l === "hpp") return "cpp";
  if (l === "rs") return "rust";
  if (l === "ts" || l === "tsx" || l === "js" || l === "jsx" || l === "javascript") return "typescript";
  if (l === "sh" || l === "zsh" || l === "shell") return "bash";
  if (l === "sqlite" || l === "postgres" || l === "mysql") return "sql";
  return l || "text";
}

function tokenize(code: string, rawLang?: string): Token[] {
  const lang = normalizeLang(rawLang);
  if (lang === "text") return [{ kind: "plain", text: code }];
  const kw = KEYWORDS[lang] ?? new Set<string>();
  const builtins = BUILTINS[lang] ?? new Set<string>();
  const isSql = lang === "sql";
  const hashComment = lang === "python" || lang === "bash";
  const dashComment = lang === "sql";
  const slashComment = lang === "cpp" || lang === "rust" || lang === "typescript";

  const parts: string[] = [];
  if (slashComment) parts.push(`\\/\\*[\\s\\S]*?\\*\\/`, `\\/\\/[^\\n]*`);
  if (hashComment) parts.push(`#[^\\n]*`);
  if (dashComment) parts.push(`--[^\\n]*`);
  if (lang === "python") {
    parts.push(
      `[fFrRbBuU]{0,2}"""[\\s\\S]*?"""`,
      `[fFrRbBuU]{0,2}'''[\\s\\S]*?'''`,
      `[fFrRbBuU]{0,2}"(?:\\\\.|[^"\\\\\\n])*"`,
      `[fFrRbBuU]{0,2}'(?:\\\\.|[^'\\\\\\n])*'`
    );
  } else {
    parts.push(
      `"""[\\s\\S]*?"""`,
      `'''[\\s\\S]*?'''`,
      `"(?:\\\\.|[^"\\\\\\n])*"`,
      `'(?:\\\\.|[^'\\\\\\n])*'`,
      "`(?:\\\\.|[^`\\\\])*`"
    );
  }
  if (lang === "python") parts.push(`@[A-Za-z_][A-Za-z0-9_.]*`);
  if (lang === "cpp") parts.push(`#[a-zA-Z_]+`);
  if (lang === "rust") parts.push(`#\\[[^\\]]+\\]`, `[A-Za-z_][A-Za-z0-9_]*!`);
  parts.push(`\\b0[xXbBoO][0-9a-fA-F_]+\\b|\\b\\d+(?:_\\d+)*(?:\\.\\d+(?:_\\d+)*)?(?:[eE][+-]?\\d+)?\\b`);
  parts.push(`\\b[A-Za-z_][A-Za-z0-9_]*\\b`);
  parts.push(`===|!==|==|!=|<=|>=|->|=>|::|\\*\\*|\\/\\/|<<|>>|\\+=|-=|\\*=|\\/=|&&|\\|\\||[+\\-*/%=<>!&|^~]`);

  const re = new RegExp(parts.join("|"), "g");
  const out: Token[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    if (m.index > last) {
      out.push({ kind: "plain", text: code.slice(last, m.index) });
    }
    const text = m[0];
    let kind: TokenKind = "plain";
    if (
      (slashComment && (text.startsWith("//") || text.startsWith("/*"))) ||
      (hashComment && text.startsWith("#")) ||
      (dashComment && text.startsWith("--"))
    ) {
      kind = "comment";
    } else if (
      text.startsWith('"') ||
      text.startsWith("'") ||
      text.startsWith("`") ||
      (lang === "python" && /^[fFrRbBuU]{1,2}["']/.test(text))
    ) {
      kind = "string";
    } else if (
      text.startsWith("@") ||
      (lang === "cpp" && text.startsWith("#")) ||
      (lang === "rust" && (text.startsWith("#[") || text.endsWith("!")))
    ) {
      kind = "decorator";
    } else if (/^(?:0[xXbBoO]|\d)/.test(text)) {
      kind = "number";
    } else if (/^[A-Za-z_]/.test(text)) {
      const lookup = isSql ? text.toUpperCase() : text;
      if (kw.has(lookup)) {
        kind = "keyword";
      } else if (builtins.has(lookup)) {
        kind = "builtin";
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(text) && !isSql) {
        kind = "type";
      } else {
        // Check if followed by "(" (function/method call or definition)
        const rest = code.slice(re.lastIndex);
        if (/^\s*\(/.test(rest)) {
          kind = "func";
        }
      }
    } else {
      kind = "operator";
    }
    out.push({ kind, text });
    last = re.lastIndex;
  }
  if (last < code.length) {
    out.push({ kind: "plain", text: code.slice(last) });
  }
  return out;
}

const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: "text-[#e6edf3]",
  comment: "text-[#8b949e] italic",
  string: "text-[#a5d6ff]",
  keyword: "text-[#ff7b72] font-medium",
  builtin: "text-[#79c0ff]",
  func: "text-[#d2a8ff]",
  type: "text-[#ffa657]",
  number: "text-[#79c0ff]",
  decorator: "text-[#d2a8ff]",
  operator: "text-[#79c0ff]/90"
};

const INDENT = "    ";
const EDITOR_TEXT = "whitespace-pre p-3 font-mono text-[13px] max-md:text-[16px] leading-6 [tab-size:4] [font-variant-ligatures:none]";
const AUTO_PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'"
};
const CLOSING_CHARS = new Set([")", "]", "}", '"', "'"]);

export function CodeBlock({
  code,
  language,
  className = ""
}: {
  code: string;
  language?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const cleanCode = code.replace(/\n$/, "");
  const tokens = useMemo(() => tokenize(cleanCode, language), [cleanCode, language]);
  const displayLang =
    CODE_LANG_OPTIONS.find((o) => o.value === normalizeLang(language))?.label ??
    (language?.trim() || "代码");

  const handleCopy = () => {
    void navigator.clipboard?.writeText(cleanCode).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className={`my-2 overflow-hidden rounded-xl border border-hairline bg-[#161b22] text-[#e6edf3] ${className}`}>
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-[#8b949e]">
        <span className="font-mono font-medium">{displayLang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#c9d1d9] hover:bg-white/10"
        >
          {copied ? <Check className="h-3 w-3 text-[#7ee787]" /> : <Copy className="h-3 w-3" />}
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed">
        <code>
          {tokens.map((tok, idx) => (
            <span key={idx} className={TOKEN_CLASS[tok.kind]}>
              {tok.text}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

export function CodeEditor({
  value,
  onChange,
  language,
  onLanguageChange,
  onSubmit,
  onEscape,
  fillHeight = false,
  placeholder = "粘贴或输入代码片段..."
}: {
  value: string;
  onChange: (next: string) => void;
  language: string;
  onLanguageChange: (lang: string) => void;
  onSubmit?: () => void;
  onEscape?: () => void;
  fillHeight?: boolean;
  placeholder?: string;
}) {
  const tokens = useMemo(() => tokenize(value, language), [value, language]);
  const lineCount = Math.max(1, value.split("\n").length);
  const highlight = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);

  const applyEdit = (
    el: HTMLTextAreaElement,
    nextValue: string,
    selStart: number,
    selEnd: number = selStart
  ) => {
    onChange(nextValue);
    requestAnimationFrame(() => {
      el.selectionStart = selStart;
      el.selectionEnd = selEnd;
    });
  };

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-hairline bg-[#161b22] text-[#e6edf3] focus-within:border-sage ${
        fillHeight ? "min-h-0 flex-1" : "resize-y min-h-[192px] h-[240px]"
      }`}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-[#8b949e]">
        <select
          value={language}
          onChange={(e) => onLanguageChange(e.target.value)}
          aria-label="代码语言"
          className="cursor-pointer rounded bg-[#21262d] px-2 py-0.5 font-mono text-[11px] font-medium text-[#e6edf3] focus:outline-none"
        >
          {CODE_LANG_OPTIONS.map((o) => (
            <option key={o.value} value={o.value} className="bg-[#161b22] text-[#e6edf3]">
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={gutter}
          aria-hidden="true"
          className="shrink-0 select-none overflow-hidden border-r border-white/10 bg-white/[0.02] px-2.5 py-3 text-right font-mono text-[11px] leading-6 text-[#6e7681]"
        >
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={highlight}
            aria-hidden="true"
            className={`pointer-events-none min-h-full ${EDITOR_TEXT} [&>span]:font-normal [&>span]:not-italic`}
          >
            {value ? (
              <>
                {tokens.map((tok, idx) => (
                  <span key={idx} className={TOKEN_CLASS[tok.kind]}>
                    {tok.text}
                  </span>
                ))}
                {value.endsWith("\n") ? " " : null}
              </>
            ) : (
              <span className="text-[#6e7681]">{placeholder}</span>
            )}
          </pre>
          <textarea
            autoFocus
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={value}
            onScroll={({ currentTarget: el }) => {
              if (highlight.current) {
                highlight.current.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;
              }
              if (gutter.current) gutter.current.scrollTop = el.scrollTop;
            }}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const el = e.currentTarget;
              const start = el.selectionStart;
              const end = el.selectionEnd;

              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                onSubmit?.();
                return;
              }
              if (e.key === "Escape") {
                onEscape?.();
                return;
              }

              // Tab / Shift+Tab (4 spaces, supports single-line and multi-line selection)
              if (e.key === "Tab") {
                e.preventDefault();
                if (!e.shiftKey && start === end) {
                  applyEdit(
                    el,
                    `${value.slice(0, start)}${INDENT}${value.slice(end)}`,
                    start + INDENT.length
                  );
                  return;
                }
                const lineStart = value.lastIndexOf("\n", start - 1) + 1;
                const block = value.slice(lineStart, end);
                const lines = block.split("\n");
                if (!e.shiftKey) {
                  const indented = lines.map((l) => `${INDENT}${l}`).join("\n");
                  applyEdit(
                    el,
                    `${value.slice(0, lineStart)}${indented}${value.slice(end)}`,
                    start + INDENT.length,
                    end + lines.length * INDENT.length
                  );
                } else {
                  let firstRemoved = 0;
                  let totalRemoved = 0;
                  const outdented = lines
                    .map((l, idx) => {
                      const m = l.match(/^(?: {1,4}|\t)/);
                      const rm = m ? m[0].length : 0;
                      if (idx === 0) firstRemoved = rm;
                      totalRemoved += rm;
                      return l.slice(rm);
                    })
                    .join("\n");
                  applyEdit(
                    el,
                    `${value.slice(0, lineStart)}${outdented}${value.slice(end)}`,
                    Math.max(lineStart, start - firstRemoved),
                    Math.max(lineStart, end - totalRemoved)
                  );
                }
                return;
              }

              // Smart Enter auto-indent
              if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
                e.preventDefault();
                const lineStart = value.lastIndexOf("\n", start - 1) + 1;
                const currentLineBefore = value.slice(lineStart, start);
                const baseIndent = currentLineBefore.match(/^[ \t]*/)?.[0] ?? "";
                const trimmedBefore = currentLineBefore.trimEnd();
                const prevChar = trimmedBefore.slice(-1);
                const nextChar = value[end] ?? "";

                // Expanding between matching brackets: {|} / (|) / [|]
                if (
                  (prevChar === "{" && nextChar === "}") ||
                  (prevChar === "(" && nextChar === ")") ||
                  (prevChar === "[" && nextChar === "]")
                ) {
                  const innerIndent = `${baseIndent}${INDENT}`;
                  const insert = `\n${innerIndent}\n${baseIndent}`;
                  applyEdit(
                    el,
                    `${value.slice(0, start)}${insert}${value.slice(end)}`,
                    start + 1 + innerIndent.length
                  );
                  return;
                }

                const extra = /[:{([\[]$/.test(trimmedBefore) ? INDENT : "";
                const nextIndent = `${baseIndent}${extra}`;
                applyEdit(
                  el,
                  `${value.slice(0, start)}\n${nextIndent}${value.slice(end)}`,
                  start + 1 + nextIndent.length
                );
                return;
              }

              // Delete the current line, including one newline. Keep native selection deletion.
              if (e.key === "Backspace" && e.metaKey && !e.altKey && !e.ctrlKey && start === end) {
                e.preventDefault();
                if (!value) return;
                const lineStart = value.slice(0, start).lastIndexOf("\n") + 1;
                const newline = value.indexOf("\n", start);
                const from = newline < 0 ? Math.max(0, lineStart - 1) : lineStart;
                const to = newline < 0 ? value.length : newline + 1;
                el.setSelectionRange(from, to);
                // Native editing keeps the deletion in the WebView's undo history.
                if (!document.execCommand("delete")) {
                  applyEdit(el, value.slice(0, from) + value.slice(to), from);
                }
                return;
              }

              // Backspace deletes empty auto-pair () [] {} "" ''
              if (e.key === "Backspace" && !e.metaKey && !e.ctrlKey && !e.altKey && start === end && start > 0 && start < value.length) {
                const prev = value[start - 1];
                const next = value[start];
                if (AUTO_PAIRS[prev] === next) {
                  e.preventDefault();
                  applyEdit(el, `${value.slice(0, start - 1)}${value.slice(start + 1)}`, start - 1);
                  return;
                }
              }

              // Skip over closing char if already next
              if (
                !e.metaKey &&
                !e.ctrlKey &&
                !e.altKey &&
                start === end &&
                CLOSING_CHARS.has(e.key) &&
                value[start] === e.key
              ) {
                e.preventDefault();
                applyEdit(el, value, start + 1);
                return;
              }

              // Auto-close pairs (or wrap selection)
              if (!e.metaKey && !e.ctrlKey && !e.altKey && AUTO_PAIRS[e.key]) {
                const close = AUTO_PAIRS[e.key];
                // Don't auto-pair quotes right after an identifier (e.g. don't)
                if ((e.key === "'" || e.key === '"') && start === end && /[A-Za-z0-9_]/.test(value[start - 1] ?? "")) {
                  return;
                }
                e.preventDefault();
                const selected = value.slice(start, end);
                applyEdit(
                  el,
                  `${value.slice(0, start)}${e.key}${selected}${close}${value.slice(end)}`,
                  start + 1,
                  end + 1
                );
              }
            }}
            className={`absolute inset-0 h-full w-full resize-none appearance-none overflow-auto border-0 bg-transparent ${EDITOR_TEXT} text-transparent caret-white focus:outline-none selection:bg-white/20`}
          />
        </div>
      </div>
    </div>
  );
}
