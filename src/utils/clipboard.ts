import { writeText } from "@tauri-apps/plugin-clipboard-manager";

/** Copies text via the Tauri clipboard plugin, falling back to the browser API. */
export async function copyText(text: string): Promise<void> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    await writeText(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}
