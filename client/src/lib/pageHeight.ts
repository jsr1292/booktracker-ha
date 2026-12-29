/** Taller than any iPhone's status bar (62 px at most), shorter than any keyboard. */
const STATUS_BAR_MAX = 80;

/**
 * The height the page should have, in px: normally the visible height.
 *
 * iOS sometimes lays an installed app out one status bar too short when it opens, and WebKit
 * never reports a viewport taller than the page. A page exactly as tall as that short viewport
 * keeps it short, with the tab bar too high, until a pull on the page stretches it. Asking for
 * the whole screen lets WebKit report the real height at once.
 */
export function pageHeight(view: {
  visible: number; width: number; screenWidth: number; screenHeight: number; installed: boolean;
}): number {
  const missing = view.screenHeight - view.visible;
  const fillsScreen = view.installed && view.width === view.screenWidth;
  return fillsScreen && missing > 0 && missing <= STATUS_BAR_MAX ? view.screenHeight : view.visible;
}
