import { UserRole } from '../../models/User';

export type Permission =
  | 'content:view'
  | 'content:edit'
  | 'content:publish'
  | 'news:view'
  | 'news:manage'
  | 'news:publish'
  | 'media:view'
  | 'media:upload'
  | 'media:manage'
  | 'media:delete'
  | 'leads:view'
  | 'leads:manage'
  | 'leads:delete'
  | 'careers:view'
  | 'careers:manage'
  | 'applications:view'
  | 'applications:manage'
  | 'applications:download'
  | 'applications:archive'
  | 'applications:delete'
  | 'settings:view'
  | 'settings:manage'
  | 'offices:view'
  | 'offices:manage'
  | 'users:view'
  | 'users:manage';

export const ALL_PERMISSIONS: Permission[] = [
  'content:view',
  'content:edit',
  'content:publish',
  'news:view',
  'news:manage',
  'news:publish',
  'media:view',
  'media:upload',
  'media:manage',
  'media:delete',
  'leads:view',
  'leads:manage',
  'leads:delete',
  'careers:view',
  'careers:manage',
  'applications:view',
  'applications:manage',
  'applications:download',
  'applications:archive',
  'applications:delete',
  'settings:view',
  'settings:manage',
  'offices:view',
  'offices:manage',
  'users:view',
  'users:manage',
];

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  SUPER_ADMIN: [
    'content:view',
    'content:edit',
    'content:publish',
    'news:view',
    'news:manage',
    'news:publish',
    'media:view',
    'media:upload',
    'media:manage',
    'media:delete',
    'leads:view',
    'leads:manage',
    'leads:delete',
    'careers:view',
    'careers:manage',
    'applications:view',
    'applications:manage',
    'applications:download',
    'applications:archive',
    'applications:delete',
    'settings:view',
    'settings:manage',
    'offices:view',
    'offices:manage',
    'users:view',
    'users:manage',
  ],
  CONTENT_MANAGER: [
    'content:view',
    'content:edit',
    'content:publish',
    'news:view',
    'news:manage',
    'news:publish',
    'media:view',
    'media:upload',
    'media:manage',
    'careers:view',
    'leads:view',
  ],
  EDITOR: [
    'content:view',
    'content:edit',
    'news:view',
    'news:manage',
    'media:view',
    'media:upload',
    'careers:view',
  ],
  LEAD_MANAGER: [
    'leads:view',
    'leads:manage',
  ],
  HR_MANAGER: [
    'careers:view',
    'careers:manage',
    'applications:view',
    'applications:manage',
    'applications:download',
    'applications:archive',
  ],
};

export function getRolePermissions(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] || [];
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  const permissions = getRolePermissions(role);
  return permissions.includes(permission);
}

export function hasAllPermissions(role: UserRole, permissions: Permission[]): boolean {
  const granted = getRolePermissions(role);
  return permissions.every((p) => granted.includes(p));
}
