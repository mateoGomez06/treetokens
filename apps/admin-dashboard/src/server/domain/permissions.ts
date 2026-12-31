export const STAFF_ROLES = ['SUPERADMIN', 'STA_OPERATOR'] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

/** A signed-in member of the STA team. Merchant accounts never become one in this phase. */
export interface Staff {
  readonly userId: string;
  readonly email: string;
  readonly role: StaffRole;
}

const PERMISSIONS = {
  'merchants.view': ['SUPERADMIN', 'STA_OPERATOR'],
  'merchants.suspend': ['SUPERADMIN', 'STA_OPERATOR'],
  'merchants.manage': ['SUPERADMIN'],
  'orders.view': ['SUPERADMIN', 'STA_OPERATOR'],
  'billing.view': ['SUPERADMIN', 'STA_OPERATOR'],
  'billing.pay': ['SUPERADMIN', 'STA_OPERATOR'],
  'billing.adjust': ['SUPERADMIN'],
  'failures.view': ['SUPERADMIN', 'STA_OPERATOR'],
  'failures.resolve': ['SUPERADMIN', 'STA_OPERATOR'],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function isStaffRole(role: string): role is StaffRole {
  return STAFF_ROLES.some((staffRole) => staffRole === role);
}

export function can(role: StaffRole, permission: Permission): boolean {
  return PERMISSIONS[permission].some((allowed) => allowed === role);
}
