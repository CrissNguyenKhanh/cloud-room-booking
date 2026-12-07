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

export const STAFF_ROLES = Object.freeze([
  ROLES.RECEPTIONIST,
  ROLES.HOUSEKEEPING,
  ROLES.SUPPORT,
  ROLES.MANAGER,
]);

export const PERMISSIONS = Object.freeze({
  PROFILE_READ: 'profile.read',
  PROFILE_UPDATE: 'profile.update',
  USERS_READ: 'users.read',
  USERS_MANAGE: 'users.manage',
  STAFF_CREATE: 'staff.create',
  STAFF_MANAGE: 'staff.manage',
  ROLES_MANAGE: 'roles.manage',
  ROOMS_READ: 'rooms.read',
  ROOMS_MANAGE: 'rooms.manage',
  BOOKINGS_CREATE: 'bookings.create',
  BOOKINGS_READ_OWN: 'bookings.read_own',
  BOOKINGS_READ: 'bookings.read',
  BOOKINGS_MANAGE: 'bookings.manage',
  PAYMENTS_CREATE: 'payments.create',
  PAYMENTS_READ: 'payments.read',
  PAYMENTS_MANAGE: 'payments.manage',
  PROMOTIONS_MANAGE: 'promotions.manage',
  MEMBERSHIP_READ_OWN: 'membership.read_own',
  MEMBERSHIP_MANAGE: 'membership.manage',
  SERVICES_ORDER_OWN: 'services.order_own',
  SERVICES_MANAGE: 'services.manage',
  OPERATIONS_READ: 'operations.read',
  OPERATIONS_CHECKIN: 'operations.checkin',
  OPERATIONS_CHECKOUT: 'operations.checkout',
  HOUSEKEEPING_READ: 'housekeeping.read',
  HOUSEKEEPING_UPDATE: 'housekeeping.update',
  HOUSEKEEPING_ASSIGN: 'housekeeping.assign',
  MAINTENANCE_READ: 'maintenance.read',
  MAINTENANCE_CREATE: 'maintenance.create',
  MAINTENANCE_MANAGE: 'maintenance.manage',
  REVIEWS_MANAGE: 'reviews.manage',
  SUPPORT_MANAGE: 'support.manage',
  NOTIFICATIONS_READ: 'notifications.read',
  NOTIFICATIONS_MANAGE: 'notifications.manage',
  REPORTS_READ: 'reports.read',
  SETTINGS_READ_PUBLIC: 'settings.read_public',
  SETTINGS_MANAGE: 'settings.manage',
  AUDIT_READ: 'audit.read',
  DASHBOARD_READ: 'dashboard.read',
});

export const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.GUEST]: Object.freeze([
    PERMISSIONS.ROOMS_READ,
    PERMISSIONS.SETTINGS_READ_PUBLIC,
  ]),
  [ROLES.CUSTOMER]: Object.freeze([
    PERMISSIONS.PROFILE_READ,
    PERMISSIONS.PROFILE_UPDATE,
    PERMISSIONS.ROOMS_READ,
    PERMISSIONS.BOOKINGS_CREATE,
    PERMISSIONS.BOOKINGS_READ_OWN,
    PERMISSIONS.PAYMENTS_CREATE,
    PERMISSIONS.MEMBERSHIP_READ_OWN,
    PERMISSIONS.SERVICES_ORDER_OWN,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.SETTINGS_READ_PUBLIC,
  ]),
  [ROLES.RECEPTIONIST]: Object.freeze([
    PERMISSIONS.PROFILE_READ,
    PERMISSIONS.PROFILE_UPDATE,
    PERMISSIONS.ROOMS_READ,
    PERMISSIONS.BOOKINGS_READ,
    PERMISSIONS.BOOKINGS_MANAGE,
    PERMISSIONS.PAYMENTS_CREATE,
    PERMISSIONS.PAYMENTS_READ,
    PERMISSIONS.SERVICES_MANAGE,
    PERMISSIONS.OPERATIONS_READ,
    PERMISSIONS.OPERATIONS_CHECKIN,
    PERMISSIONS.OPERATIONS_CHECKOUT,
    PERMISSIONS.HOUSEKEEPING_READ,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.SETTINGS_READ_PUBLIC,
  ]),
  [ROLES.HOUSEKEEPING]: Object.freeze([
    PERMISSIONS.PROFILE_READ,
    PERMISSIONS.PROFILE_UPDATE,
    PERMISSIONS.ROOMS_READ,
    PERMISSIONS.HOUSEKEEPING_READ,
    PERMISSIONS.HOUSEKEEPING_UPDATE,
    PERMISSIONS.MAINTENANCE_READ,
    PERMISSIONS.MAINTENANCE_CREATE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.SETTINGS_READ_PUBLIC,
  ]),
  [ROLES.SUPPORT]: Object.freeze([
    PERMISSIONS.PROFILE_READ,
    PERMISSIONS.PROFILE_UPDATE,
    PERMISSIONS.ROOMS_READ,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.BOOKINGS_READ,
    PERMISSIONS.SUPPORT_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.SETTINGS_READ_PUBLIC,
  ]),
  [ROLES.MANAGER]: Object.freeze([
    PERMISSIONS.PROFILE_READ,
    PERMISSIONS.PROFILE_UPDATE,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.ROOMS_READ,
    PERMISSIONS.ROOMS_MANAGE,
    PERMISSIONS.BOOKINGS_READ,
    PERMISSIONS.BOOKINGS_MANAGE,
    PERMISSIONS.PAYMENTS_READ,
    PERMISSIONS.PAYMENTS_MANAGE,
    PERMISSIONS.PROMOTIONS_MANAGE,
    PERMISSIONS.MEMBERSHIP_MANAGE,
    PERMISSIONS.SERVICES_MANAGE,
    PERMISSIONS.OPERATIONS_READ,
    PERMISSIONS.OPERATIONS_CHECKIN,
    PERMISSIONS.OPERATIONS_CHECKOUT,
    PERMISSIONS.HOUSEKEEPING_READ,
    PERMISSIONS.HOUSEKEEPING_UPDATE,
    PERMISSIONS.HOUSEKEEPING_ASSIGN,
    PERMISSIONS.MAINTENANCE_READ,
    PERMISSIONS.MAINTENANCE_MANAGE,
    PERMISSIONS.REVIEWS_MANAGE,
    PERMISSIONS.SUPPORT_MANAGE,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.SETTINGS_READ_PUBLIC,
  ]),
  [ROLES.ADMIN]: Object.freeze(Object.values(PERMISSIONS)),
});

const ROLE_PERMISSION_SETS = Object.freeze(
  Object.fromEntries(
    Object.entries(ROLE_PERMISSIONS).map(([role, permissions]) => [role, new Set(permissions)]),
  ),
);

/**
 * Normalizes legacy role values (`USER` -> `CUSTOMER`) and validates against known account roles.
 * Returns `null` when the value does not correspond to a valid account role.
 */
export function normalizeRole(role) {
  if (typeof role !== 'string') return null;
  const upper = role.trim().toUpperCase();
  if (upper === 'USER') return ROLES.CUSTOMER;
  return ACCOUNT_ROLES.includes(upper) ? upper : null;
}

export function isStaffRole(role) {
  const normalized = normalizeRole(role);
  return normalized !== null && STAFF_ROLES.includes(normalized);
}

export function hasPermission(role, permission) {
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  return ROLE_PERMISSION_SETS[normalized]?.has(permission) ?? false;
}

export function getPermissionsForRole(role) {
  const normalized = normalizeRole(role);
  if (!normalized) return [];
  return [...ROLE_PERMISSIONS[normalized]];
}
