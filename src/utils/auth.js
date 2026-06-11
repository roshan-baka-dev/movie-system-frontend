function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding =
    normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return atob(normalized + padding);
}

export function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length < 2) return null;

  try {
    const json = decodeBase64Url(parts[1]);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function getAccessToken() {
  return localStorage.getItem('accessToken') || '';
}

export function getAuthenticatedUserId() {
  const payload = decodeJwtPayload(getAccessToken());
  const sub = payload?.sub ?? payload?.userId ?? payload?.uid;
  return sub == null ? '' : String(sub);
}

export function isAuthenticated() {
  return !!getAccessToken();
}

export function getUserRole() {
  const storedRole = localStorage.getItem('userRole');
  if (storedRole) return storedRole.toLowerCase();

  const token = getAccessToken();
  const payload = decodeJwtPayload(token);
  const role = payload?.role || payload?.userRole || payload?.authorities?.[0];

  if (!role || typeof role !== 'string') return '';
  return role.toLowerCase();
}

export function isAdminUser() {
  const role = getUserRole();

  if (role === 'admin' || role === 'superadmin' || role === 'super-admin') {
    return true;
  }

  const token = getAccessToken();
  const payload = decodeJwtPayload(token);
  if (!payload) return false;

  if (payload.isAdmin === true) return true;

  const roles = Array.isArray(payload.roles) ? payload.roles : [];
  return roles.some((item) => {
    if (typeof item !== 'string') return false;
    const normalized = item.toLowerCase();
    return (
      normalized === 'admin' ||
      normalized === 'superadmin' ||
      normalized === 'super-admin'
    );
  });
}
