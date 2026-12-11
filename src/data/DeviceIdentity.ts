const SESSION_NAME_KEY = 'resilientmesh_tab_device_name';

function generateDefaultDeviceName(): string {
  const shortId = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `RM-Web-${shortId}`;
}

/**
 * Persists a tab-scoped device name across page reloads so trust pairing
 * (PeerStore) can be verified after reload/restart without colliding across tabs.
 */
export function getOrCreateSessionDeviceName(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_NAME_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = generateDefaultDeviceName();
    sessionStorage.setItem(SESSION_NAME_KEY, created);
    return created;
  } catch {
    return generateDefaultDeviceName();
  }
}

export function setSessionDeviceName(name: string): string {
  const sanitized = name.trim().slice(0, 24) || generateDefaultDeviceName();
  try {
    sessionStorage.setItem(SESSION_NAME_KEY, sanitized);
  } catch {
    // ignore storage restriction
  }
  return sanitized;
}
