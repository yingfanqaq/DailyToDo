/**
 * Keyboard shortcut utilities used by App for in-app and global shortcuts.
 */

import type {ThemeConfig} from '../types';

/** Human-readable labels for shortcut action IDs. */
export const shortcutLabels: Record<string, string> = {
    show_points: '显示当前积分',
    open_habits: '打开习惯页',
    open_tasks: '打开任务页',
    open_rewards: '打开商城页',
    new_task: '新建任务',
    new_habit: '新建习惯',
    complete_task: '完成当前任务',
    redeem_reward: '兑换当前商品',
    toggle_overlay: '切换悬浮窗',
    focus_app: '聚焦应用',
    quick_new_task: '全局快速加任务',
    quick_checkin: '全局快速打卡',
    quick_redeem: '全局快速兑换',
    quick_panel: '全局快捷面板'
};

/** Build localised shortcut labels using the given translation function. */
export function getShortcutLabels(t: (key: string) => string): Record<string, string> {
    return {
        show_points: t('shortcut.show_points'),
        open_habits: t('shortcut.open_habits'),
        open_tasks: t('shortcut.open_tasks'),
        open_rewards: t('shortcut.open_rewards'),
        new_task: t('shortcut.new_task'),
        new_habit: t('shortcut.new_habit'),
        complete_task: t('shortcut.complete_task'),
        redeem_reward: t('shortcut.redeem_reward'),
        toggle_overlay: t('shortcut.toggle_overlay'),
        focus_app: t('shortcut.focus_app'),
        quick_new_task: t('shortcut.quick_new_task'),
        quick_checkin: t('shortcut.quick_checkin'),
        quick_redeem: t('shortcut.quick_redeem'),
        quick_panel: t('shortcut.quick_panel')
    };
}

/** Sort order for shortcut bindings in the settings UI. */
export const shortcutOrder: Record<string, number> = {
    show_points: 0,
    open_habits: 1,
    open_tasks: 2,
    open_rewards: 3,
    new_task: 4,
    new_habit: 5,
    complete_task: 6,
    redeem_reward: 7,
    toggle_overlay: 8,
    focus_app: 9,
    quick_new_task: 10,
    quick_checkin: 11,
    quick_redeem: 12,
    quick_panel: 13
};

/** Normalize a user-entered accelerator string to Tauri's global shortcut format. */
export function normalizeGlobalAccelerator(input: string): string {
    return input.split('+')
        .map((token) => token.trim())
        .filter(Boolean)
        .map((token) => {
            const lower = token.toLowerCase();
            if (lower === 'cmd') return 'Command';
            if (lower === 'ctrl') return 'Control';
            if (lower === 'option') return 'Alt';
            if (lower === 'esc') return 'Escape';
            return token.length === 1 ? token.toUpperCase() : token;
        })
        .join('+');
}

/** Parse an accelerator string into modifier flags + key. */
export function parseShortcut(accelerator: string) {
    const tokens =
        accelerator.split('+').map((token) => token.trim().toLowerCase()).filter(Boolean);

    const expects = {meta: false, ctrl: false, alt: false, shift: false, key: ''};

    for (const token of tokens) {
        if (token === 'cmd' || token === 'meta')
            expects.meta = true;
        else if (token === 'ctrl' || token === 'control')
            expects.ctrl = true;
        else if (token === 'option' || token === 'alt')
            expects.alt = true;
        else if (token === 'shift')
            expects.shift = true;
        else
            expects.key = token;
    }

    return expects;
}

/** Check if a KeyboardEvent matches a given accelerator string. */
export function shortcutMatches(event: KeyboardEvent, accelerator: string): boolean {
    const parsed = parseShortcut(accelerator);
    const key    = event.key.toLowerCase();

    const normalizedKey = key === ' ' ? 'space' : key;
    const expectedKey   = parsed.key === 'return' ? 'enter' : parsed.key;

    if (!expectedKey) return false;
    if (normalizedKey !== expectedKey) return false;

    if (event.metaKey !== parsed.meta) return false;
    if (event.ctrlKey !== parsed.ctrl) return false;
    if (event.altKey !== parsed.alt) return false;
    if (event.shiftKey !== parsed.shift) return false;

    return true;
}

/** Apply a ThemeConfig to the :root CSS variables. */
export function applyTheme(theme: ThemeConfig) {
    const root = document.documentElement;
    root.style.setProperty('--primary', theme.primaryColor);
    root.style.setProperty('--accent', theme.accentColor);
    root.style.setProperty('--bg-tint', theme.bgTint);
    root.style.setProperty('--app-opacity', String(theme.opacity));
    root.style.setProperty('--radius-scale', String(theme.radiusScale));
    root.style.setProperty('--font-scale', String(theme.fontScale));
    root.style.setProperty('--shadow-level', String(theme.shadowLevel));
}

/** Theme preset definitions. */
export const THEME_PRESETS: Record<string, ThemeConfig> = {
    fresh: {
        presetId: 'fresh',
        primaryColor: '#1f7a7a',
        accentColor: '#f59e0b',
        bgTint: '#f4f7f5',
        opacity: 0.94,
        radiusScale: 1,
        fontScale: 1,
        shadowLevel: 2
    },
    focus: {
        presetId: 'focus',
        primaryColor: '#0b4d7a',
        accentColor: '#ef4444',
        bgTint: '#f3f6fb',
        opacity: 0.9,
        radiusScale: 0.95,
        fontScale: 1,
        shadowLevel: 2
    },
    warm: {
        presetId: 'warm',
        primaryColor: '#92400e',
        accentColor: '#16a34a',
        bgTint: '#fcf8f3',
        opacity: 0.93,
        radiusScale: 1.1,
        fontScale: 1.03,
        shadowLevel: 1
    }
};
