import { PrismaClient, RoleScope } from '@prisma/client';

const prisma = new PrismaClient();

const SYSTEM_PERMISSIONS: Array<{ code: string; description: string }> = [
  { code: 'VIEW_ACCOUNT', description: 'View financial account metadata and access entry' },
  { code: 'VIEW_SUMMARY', description: 'View aggregate financial summaries for an account' },
  { code: 'VIEW_OWN_TRANSACTIONS', description: 'View personal contributions, savings, and loans' },
  { code: 'VIEW_MEMBER_CONTRIBUTIONS', description: 'View individual member contribution details' },
  { code: 'RECORD_TRANSACTION', description: 'Record draft or submitted financial transactions' },
  { code: 'EDIT_OWN_UNPOSTED_TRANSACTION', description: 'Edit unposted draft transactions recorded by self' },
  { code: 'MANAGE_TRANSACTIONS', description: 'Post and reverse financial transactions' },
  { code: 'RECORD_EXPENSE', description: 'Submit expense and disbursement requests' },
  { code: 'APPROVE_EXPENSE', description: 'Approve or reject submitted expenses' },
  { code: 'MANAGE_MEMBERS', description: 'Manage group or account memberships and invitations' },
  { code: 'MANAGE_ACCOUNT_SETTINGS', description: 'Configure financial account settings and visibility' },
  { code: 'RECONCILE_TRANSACTIONS', description: 'Upload statements and confirm reconciliation matches' },
  { code: 'VIEW_AUDIT_LOG', description: 'Read immutable audit trail records' },
  { code: 'EXPORT_REPORTS', description: 'Export financial statements and reports to CSV or PDF' },
  { code: 'CLOSE_ACCOUNT', description: 'Initiate and complete financial account closure' },
  {
    code: 'REOPEN_FINANCIAL_ACCOUNT',
    description: 'Reopen a previously closed financial account with an audit reason',
  },
  { code: 'MANAGE_GROUP', description: 'Update group profile and governance settings' },
  { code: 'MANAGE_ROLES', description: 'Assign roles and account permission overrides' },
  { code: 'MANAGE_LOANS', description: 'Review, approve, disburse, and assess loans' },
  { code: 'MANAGE_SHARES', description: 'Configure and manage share transactions and distributions' },
];

const SYSTEM_ROLES: Array<{
  code: string;
  name: string;
  scope: RoleScope;
  description: string;
  permissions: string[];
}> = [
  {
    code: 'OWNER',
    name: 'Group Owner',
    scope: RoleScope.GROUP,
    description: 'Establishes the group and holds full administrative governance.',
    permissions: SYSTEM_PERMISSIONS.map((p) => p.code),
  },
  {
    code: 'CHAIRPERSON',
    name: 'Chairperson',
    scope: RoleScope.GROUP,
    description: 'Oversees group governance, approvals, and membership.',
    permissions: [
      'VIEW_ACCOUNT',
      'VIEW_SUMMARY',
      'VIEW_OWN_TRANSACTIONS',
      'VIEW_MEMBER_CONTRIBUTIONS',
      'APPROVE_EXPENSE',
      'MANAGE_MEMBERS',
      'MANAGE_ACCOUNT_SETTINGS',
      'VIEW_AUDIT_LOG',
      'EXPORT_REPORTS',
      'CLOSE_ACCOUNT',
      'MANAGE_GROUP',
      'MANAGE_ROLES',
      'MANAGE_LOANS',
    ],
  },
  {
    code: 'TREASURER',
    name: 'Treasurer',
    scope: RoleScope.GROUP,
    description: 'Coordinates financial records, ledger posting, and statement reconciliation.',
    permissions: [
      'VIEW_ACCOUNT',
      'VIEW_SUMMARY',
      'VIEW_OWN_TRANSACTIONS',
      'VIEW_MEMBER_CONTRIBUTIONS',
      'RECORD_TRANSACTION',
      'EDIT_OWN_UNPOSTED_TRANSACTION',
      'MANAGE_TRANSACTIONS',
      'RECORD_EXPENSE',
      'RECONCILE_TRANSACTIONS',
      'VIEW_AUDIT_LOG',
      'EXPORT_REPORTS',
      'MANAGE_LOANS',
      'MANAGE_SHARES',
    ],
  },
  {
    code: 'SECRETARY',
    name: 'Secretary',
    scope: RoleScope.GROUP,
    description: 'Maintains group records, invitations, and membership administration.',
    permissions: [
      'VIEW_ACCOUNT',
      'VIEW_SUMMARY',
      'VIEW_OWN_TRANSACTIONS',
      'MANAGE_MEMBERS',
      'EXPORT_REPORTS',
      'MANAGE_GROUP',
    ],
  },
  {
    code: 'AUDITOR',
    name: 'Auditor / Reviewer',
    scope: RoleScope.GROUP,
    description: 'Read-only examination of financial records, reconciliation, and audit logs.',
    permissions: [
      'VIEW_ACCOUNT',
      'VIEW_SUMMARY',
      'VIEW_OWN_TRANSACTIONS',
      'VIEW_MEMBER_CONTRIBUTIONS',
      'VIEW_AUDIT_LOG',
      'EXPORT_REPORTS',
    ],
  },
  {
    code: 'ACCOUNT_MANAGER',
    name: 'Account Manager',
    scope: RoleScope.ACCOUNT,
    description: 'Administers a specific financial account.',
    permissions: [
      'VIEW_ACCOUNT',
      'VIEW_SUMMARY',
      'VIEW_OWN_TRANSACTIONS',
      'VIEW_MEMBER_CONTRIBUTIONS',
      'RECORD_TRANSACTION',
      'EDIT_OWN_UNPOSTED_TRANSACTION',
      'RECORD_EXPENSE',
      'MANAGE_MEMBERS',
      'MANAGE_ACCOUNT_SETTINGS',
      'RECONCILE_TRANSACTIONS',
      'EXPORT_REPORTS',
    ],
  },
  {
    code: 'MEMBER',
    name: 'Member',
    scope: RoleScope.GROUP,
    description: 'Standard group and account participant.',
    permissions: ['VIEW_ACCOUNT', 'VIEW_SUMMARY', 'VIEW_OWN_TRANSACTIONS'],
  },
  {
    code: 'PLATFORM_ADMIN',
    name: 'Platform Administrator',
    scope: RoleScope.PLATFORM,
    description: 'Maintains platform-level operations without default access to private group ledgers.',
    permissions: [],
  },
];

async function seedSystemRolesAndPermissions(): Promise<void> {
  for (const perm of SYSTEM_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: { description: perm.description },
      create: perm,
    });
  }

  const allPerms = await prisma.permission.findMany();
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  for (const roleDef of SYSTEM_ROLES) {
    const role = await prisma.role.upsert({
      where: { code: roleDef.code },
      update: {
        name: roleDef.name,
        description: roleDef.description,
        scope: roleDef.scope,
      },
      create: {
        code: roleDef.code,
        name: roleDef.name,
        description: roleDef.description,
        scope: roleDef.scope,
        isSystem: true,
      },
    });

    for (const permCode of roleDef.permissions) {
      const permissionId = permByCode.get(permCode);
      if (!permissionId) continue;

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId,
        },
      });
    }
  }
}

async function main(): Promise<void> {
  console.log('Seeding Pesa-plan system roles and permissions...');
  await seedSystemRolesAndPermissions();
  console.log('Seed completed successfully.');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
