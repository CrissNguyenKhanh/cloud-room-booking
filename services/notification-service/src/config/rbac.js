export const ROLES = Object.freeze({
  GUEST: 'GUEST',
  CUSTOMER: 'CUSTOMER',
  RECEPTIONIST: 'RECEPTIONIST',
  HOUSEKEEPING: 'HOUSEKEEPING',
  SUPPORT: 'SUPPORT',
  MANAGER: 'MANAGER',
  ADMIN: 'ADMIN',
});

export const ACCOUNT_ROLES = Object.freeze([
  ROLES.CUSTOMER,
  ROLES.RECEPTIONIST,
  ROLES.HOUSEKEEPING,
  ROLES.SUPPORT,
  ROLES.MANAGER,
  ROLES.ADMIN,
]);

export const PERMISSIONS = Object.freeze({
  NOTIFICATIONS_READ: 'notifications.read',
  NOTIFICATIONS_MANAGE: 'notifications.manage',
});

export const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.CUSTOMER]: Object.freeze([PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]),
  [ROLES.RECEPTIONIST]: Object.freeze([PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]),
  [ROLES.HOUSEKEEPING]: Object.freeze([PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]),
  [ROLES.SUPPORT]: Object.freeze([PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]),
  [ROLES.MANAGER]: Object.freeze([PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]),
  [ROLES.ADMIN]: Object.freeze([PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]),
});

const ROLE_PERMISSION_SETS = Object.freeze(
  Object.fromEntries(
    Object.entries(ROLE_PERMISSIONS).map(([role, permissions]) => [role, new Set(permissions)]),
  ),
);

export function normalizeRole(role) {
  if (typeof role !== 'string') return null;
  const upper = role.trim().toUpperCase();
  if (upper === 'USER') return ROLES.CUSTOMER;
  return ACCOUNT_ROLES.includes(upper) ? upper : null;
}

export function hasPermission(role, permission) {
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  return ROLE_PERMISSION_SETS[normalized]?.has(permission) ?? false;
}
