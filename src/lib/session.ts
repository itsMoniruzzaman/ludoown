const SESSION_STORAGE_KEY = 'private_ludo_tab_session_id';

/**
 * Generates and persists a unique per-tab session identifier in sessionStorage.
 * Because sessionStorage is isolated per browser tab, opening the same account
 * in two tabs produces two distinct session IDs, allowing PostgreSQL RPCs to
 * prevent duplicate-session race conditions or stale-tab actions.
 */
export function getTabSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && existing.length >= 8) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}
