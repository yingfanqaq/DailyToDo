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
