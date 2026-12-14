/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: "var(--bg-canvas)",
        surface: "var(--bg-surface)",
        subtle: "var(--bg-subtle)",
        hairline: "var(--border-hairline)",
        ink: {
          DEFAULT: "var(--ink-primary)",
          muted: "var(--ink-muted)"
        },
        sage: {
          DEFAULT: "var(--accent-sage)",
          soft: "var(--accent-sage-soft)"
        },
        terracotta: {
          DEFAULT: "var(--accent-terracotta)",
          soft: "var(--accent-terracotta-soft)"
        },
        amberink: {
          DEFAULT: "var(--accent-amber)",
          soft: "var(--accent-amber-soft)"
        },
        dangerink: {
          DEFAULT: "var(--accent-danger)",
          soft: "var(--accent-danger-soft)"
        }
      },
      fontFamily: {
        sans: [
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"SF Pro Text"',
          '"Inter"',
          "-apple-system",
          "BlinkMacSystemFont",
          "sans-serif"
        ],
        serif: [
          '"Songti SC"',
          '"Noto Serif SC"',
          '"Georgia"',
          "serif"
        ],
        mono: [
          '"SF Mono"',
          '"JetBrains Mono"',
          '"Menlo"',
          "monospace"
        ]
      },
      boxShadow: {
        paper: "0 1px 2px rgba(44, 38, 33, 0.04), 0 4px 14px rgba(44, 38, 33, 0.04)",
        float: "0 8px 28px rgba(44, 38, 33, 0.12), 0 2px 6px rgba(44, 38, 33, 0.06)"
      }
    }
  },
  plugins: []
};
