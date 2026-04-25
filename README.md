# DailyTodo (Mac, Offline)

DailyTodo is a single-user local desktop app for macOS, built with Tauri + React + TypeScript + SQLite.

## Features

- Habits: repeat check-ins, custom points, per-habit daily point cap.
- Daily tasks: ad-hoc tasks and preset templates, daily reset, expire-today vs keep-k-days.
- Carry-over tasks: pending tasks from previous days show `[YYYY-MM-DD]` prefix.
- Points mall: add/delete rewards, redeem with debt floor and optional window-limit.
- Floating mode: always-on-top window, lock/opacity/size persistence.
- Theme customization: presets + advanced visual controls.
- Shortcuts: in-app and global, customizable with conflict validation.
- Backup: export/import JSON (replace or merge).

## Development

```bash
npm install
npm run tauri dev
```

## Build

```bash
npm run tauri build
```

## Notes

- Data is stored in local SQLite under Tauri app data directory.
- No account and no cloud sync by design.

## Tech Stack

- Tauri 2 for the native macOS desktop shell.
- React 18 and TypeScript for the user interface.
- Vite for local development and frontend builds.
- SQLite through the Tauri backend for local-only data persistence.
- Day.js, Marked, Turndown, and `@uiw/react-md-editor` for dates and rich Markdown editing.

## Requirements

- macOS.
- Node.js 18 or newer.
- npm.
- Rust stable toolchain.
- Tauri system prerequisites for macOS development.

## Getting Started

```bash
npm install
npm run tauri dev
```

The Tauri dev command starts the Vite frontend and opens the desktop application window.

## Available Scripts

```bash
npm run dev       # Start the Vite web dev server only
npm run build     # Type-check and build the frontend
npm run preview   # Preview the production frontend build
npm run tauri dev # Run the full Tauri desktop app in development
npm run tauri build # Build the macOS desktop app bundle
npm run test      # Run the Vitest test suite
```

## Project Structure

```text
.
|-- src/                 # React app, UI components, hooks, i18n, utilities
|-- src-tauri/           # Tauri configuration and Rust backend entry points
|-- index.html           # Vite HTML entry
|-- package.json         # npm scripts and frontend dependencies
|-- package-lock.json    # Locked npm dependency graph
|-- tsconfig*.json       # TypeScript configuration
`-- vite.config.ts       # Vite configuration
```

## Data and Privacy

DailyTodo is designed as an offline-first, single-user app. User data stays on the local machine in the Tauri application data directory. The app does not require an account and does not provide cloud sync by default.

Use the built-in JSON export/import feature to back up or migrate data. Import supports replacing existing data or merging with existing local data.

## Distribution

Create a production macOS app bundle with:

```bash
npm run tauri build
```

The generated bundle is written under `src-tauri/target/`. Build artifacts, local dependencies, editor settings, logs, and environment files are excluded by `.gitignore`.

## Troubleshooting

- If `npm run tauri dev` cannot find the Rust toolchain, install Rust stable and restart the terminal.
- If the desktop window opens but the frontend is blank, run `npm run build` to catch TypeScript or Vite errors.
- If global shortcuts do not work, check macOS permissions and conflicts with system shortcuts or other apps.
- If local data looks wrong after import, restore from a previous JSON export and import with the desired replace or merge mode.
