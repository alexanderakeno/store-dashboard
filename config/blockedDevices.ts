/**
 * Device codes (the #XXXXXXXX shown in Log Akses) that may not open the dashboard any more.
 * Blocks the browser, not the account: the same ID / password still works on another device.
 */
export const BLOCKED_DEVICES: ReadonlySet<string> = new Set([
  // empty: all devices unblocked 31/12/2026 on the owner's request
]);

export const isBlockedDevice = (code: string | null | undefined) => !!code && BLOCKED_DEVICES.has(code.trim().toUpperCase());

export const BLOCKED_MESSAGE = "Perangkat ini diblokir dan tidak bisa membuka dashboard.";
