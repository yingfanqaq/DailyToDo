/**
 * Formatting utility functions used across the application.
 */

/** Get today's date as YYYY-MM-DD string. */
export function todayYmd(): string {
    const now   = new Date();
    const year  = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day   = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/** Format an ISO timestamp to date-only (strip time). */
export function formatDate(value: string): string {
    return value.replace(/T.*/, '');
}

/** Format an ISO timestamp to "YYYY-MM-DD HH:mm:ss". */
export function formatDateTime(value: string|null): string {
    if (!value) return '-';
    return value.replace('T', ' ').replace(/([+-]\d{2}:\d{2}|Z)$/, '');
}

/** Format a point value, rounding to 2 decimal places and trimming trailing zeros. */
export function formatPoints(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    if (Object.is(rounded, -0)) return '0';
    if (Number.isInteger(rounded)) return String(rounded);
    return rounded.toFixed(2).replace(/\.?0+$/, '');
}

/** Format a point delta with +/- prefix. */
export function formatPointsDelta(value: number): string {
    if (value > 0) return `+${formatPoints(value)}`;
    return formatPoints(value);
}

/** Translate task sourceType to display text. */
export function taskSourceText(sourceType: string, t?: (key: string) => string): string {
    if (t) return sourceType === 'template' ? t('fmt.templateSource') : t('fmt.adHocSource');
    return sourceType === 'template' ? '预设模板' : '临时任务';
}

/** Translate task status to display text. */
export function taskStatusText(status: string, t?: (key: string) => string): string {
    if (t) return status === 'done' ? t('fmt.statusDone') : t('fmt.statusExpired');
    return status === 'done' ? '已完成' : '已过期';
}

/** Translate penalty/pause sourceType to badge text. */
export function taskEventBadge(sourceType: string, t?: (key: string) => string): string {
    if (t) return sourceType === 'task_penalty' ? t('fmt.eventPenalty') : t('fmt.eventPause');
    return sourceType === 'task_penalty' ? 'PENALTY' : 'PAUSE';
}

/** Translate penalty/pause sourceType to title text. */
export function taskEventTitle(sourceType: string, t?: (key: string) => string): string {
    if (t) return sourceType === 'task_penalty' ? t('fmt.titlePenalty') : t('fmt.titlePause');
    return sourceType === 'task_penalty' ? '扣分记录' : '暂停日影响记录';
}

/** Convert HTML to plain text via DOMParser. */
export function htmlToPlainText(html: string): string {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/** Generate preview HTML for a journal entry (empty → placeholder). */
export function journalPreviewHtml(contentHtml?: string|null, t?: (key: string) => string): string {
    const raw   = contentHtml?.trim() ?? '';
    const empty = t ? t('fmt.emptyJournal') : '<p>（空记录）</p>';
    return raw ? raw : empty;
}

/** Parse a string to an optional number (null if empty/invalid). */
export function toOptionalNumber(value: string): number|null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
}

/** Parse a string to a decimal number, rounded to 2 digits. Fallback if empty/invalid. */
export function toDecimalOrDefault(value: string, fallback = 0): number {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.round(parsed * 100) / 100;
}

/** Sort items by a layout order array. Unordered items go to the end. */
export function sortByLayout<T extends {id: string}>(items: T[], order: string[]): T[] {
    if (items.length <= 1) return items;
    const rank = new Map<string, number>();
    order.forEach((id, index) => rank.set(id, index));
    return [...items].sort((a, b) => {
        const ar = rank.get(a.id);
        const br = rank.get(b.id);
        if (ar === undefined && br === undefined) return 0;
        if (ar === undefined) return 1;
        if (br === undefined) return -1;
        return ar - br;
    });
}

/** Check if an event target is an editable element (input, textarea, contenteditable). */
export function isEditableTarget(target: EventTarget|null): boolean {
    const element = target instanceof Element ? target : null;
    if (!element) return false;
    if (element.closest('.ProseMirror')) return true;
    if (element.closest('[contenteditable=\'true\']')) return true;
    const editableTag = element.closest('input, textarea, select');
    return Boolean(editableTag);
}
