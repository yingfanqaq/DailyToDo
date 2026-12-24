// Tailwind can't add transparency to a plain var(): without this, classes like
// bg-canvas/70 produce no CSS at all.
const color = (name) => ({ opacityValue }) =>
  opacityValue === undefined || opacityValue.startsWith("var(")
    ? `var(${name})`
    : `color-mix(in srgb, var(${name}) calc(${opacityValue} * 100%), transparent)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: color("--bg-canvas"),
        surface: color("--bg-surface"),
        subtle: color("--bg-subtle"),
        hairline: color("--border-hairline"),
        ink: {
          DEFAULT: color("--ink-primary"),
          muted: color("--ink-muted")
        },
        sage: {
          DEFAULT: color("--accent-sage"),
          soft: color("--accent-sage-soft")
        },
        terracotta: {
          DEFAULT: color("--accent-terracotta"),
          soft: color("--accent-terracotta-soft")
        },
        amberink: {
          DEFAULT: color("--accent-amber"),
          fill: color("--accent-amber-fill"),
          soft: color("--accent-amber-soft")
        },
        dangerink: {
          DEFAULT: color("--accent-danger"),
          soft: color("--accent-danger-soft")
        },
        lavender: {
          DEFAULT: color("--accent-lavender"),
          soft: color("--accent-lavender-soft")
        },
        ramune: {
          DEFAULT: color("--accent-ramune"),
          soft: color("--accent-ramune-soft")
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
