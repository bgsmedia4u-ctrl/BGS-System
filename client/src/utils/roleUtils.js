const ROLE_LABELS = {
  admin: 'Administrator',
  office: 'Office Staff',
  principal: 'Principal',
  teacher: 'Teacher',
};

/**
 * Maps internal user roles to user-facing institutional labels.
 */
export function formatRoleLabel(role) {
  if (!role || typeof role !== 'string') return 'Staff';
  const normalized = role.trim().toLowerCase();
  if (!normalized) return 'Staff';
  if (ROLE_LABELS[normalized]) return ROLE_LABELS[normalized];
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}
