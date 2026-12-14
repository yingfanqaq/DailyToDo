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
          fill: "var(--accent-amber-fill)",
          soft: "var(--accent-amber-soft)"
        },
        dangerink: {
          DEFAULT: "var(--accent-danger)",
          soft: "var(--accent-danger-soft)"
        },
        lavender: {
          DEFAULT: "var(--accent-lavender)",
          soft: "var(--accent-lavender-soft)"
        },
        ramune: {
          DEFAULT: "var(--accent-ramune)",
          soft: "var(--accent-ramune-soft)"
        }
      },
      fontFamily: {
        sans: ['"PingFang SC"', '"Hiragino Sans GB"', '"SF Pro Text"', "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        // v2 views use font-serif for headings: it now maps to the rounded display face.
        serif: ['"Yuanti SC"', '"YuanTi SC"', "ui-rounded", '"SF Pro Rounded"', '"PingFang SC"', "sans-serif"],
        round: ["ui-rounded", '"SF Pro Rounded"', '"Yuanti SC"', '"PingFang SC"', "sans-serif"],
        mono: ['"SF Mono"', '"JetBrains Mono"', '"Menlo"', "monospace"]
      },
      boxShadow: {
        paper: "0 1px 0 rgb(var(--shadow-color) / 0.03), 0 8px 24px -12px rgb(var(--shadow-color) / 0.14)",
        float: "0 18px 40px -16px rgb(var(--shadow-color) / 0.35), 0 2px 6px rgb(var(--shadow-color) / 0.08)",
        pop: "0 3px 0 rgb(var(--shadow-color) / 0.12)"
      },
      borderRadius: {
        row: "14px",
        panel: "20px",
        hero: "28px"
      }
    }
  },
  plugins: []
};
