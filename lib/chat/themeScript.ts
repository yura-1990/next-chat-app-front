import { ACCENT_PALETTES } from "@/lib/chat/accentColors";

/**
 * Inline script for <head>: applies the saved theme (`chat-theme` →
 * `data-theme` on <html>) and accent colours before the first paint, so a
 * hard load — of /lock especially — never flashes the light theme for a
 * dark user. Mirrors what the chat page and /lock apply after hydration.
 * See node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("chat-theme");if(t!=="light"&&t!=="dark"&&t!=="system")t="system";d.dataset.theme=t;var P=${JSON.stringify(
	ACCENT_PALETTES,
)};var a=localStorage.getItem("chat-accent");if(a&&Object.prototype.hasOwnProperty.call(P,a)){var dark=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var p=P[a][dark?"dark":"light"];d.style.setProperty("--accent",p.accent);d.style.setProperty("--accent-dark",p.accentDark);d.style.setProperty("--accent-wash",p.accentWash);}}catch(e){}})();`;
