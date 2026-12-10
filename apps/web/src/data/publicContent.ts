export interface FeatureCategory {
  id: string;
  title: string;
  summary: string;
  whyItMatters: string;
  accountType?: string;
  capabilities: string[];
}

export interface HowItWorksStep {
  step: string;
  title: string;
  description: string;
  rolesInvolved: string;
}

export interface FaqCategory {
  category: string;
  items: Array<{
    id: string;
    question: string;
    answer: string;
  }>;
}

export const FEATURE_CATEGORIES: FeatureCategory[] = [
  {
    id: 'group-management',
    title: 'Group and membership management',
    summary:
      'Create groups, invite members and enforce clear role-based access at both the group and account levels.',
    whyItMatters:
      'Keeps membership records accurate and ensures officials and ordinary members only perform actions permitted by their role.',
    capabilities: [
      'Group creation, currency configuration and profile management',
      'Member invitations, acceptance workflows and membership status tracking',
      'Group-level roles and granular permissions (e.g. Admin, Treasurer, Member)',
      'Account-specific member access and role overrides',
    ],
  },
  {
    id: 'contributions-fundraising',
    title: 'Contributions and fundraising',
    summary:
      'Coordinate group fundraising drives and harambees with structured pledge and payment tracking.',
    whyItMatters:
      'Replaces manual contribution lists with a verifiable record of who pledged, who paid and how much remains outstanding.',
    accountType: 'Fundraising Account',
    capabilities: [
      'Campaign target amounts, start dates and optional end dates',
      'Pledge recording and fulfilment tracking',
      'Actual contribution logging with payment methods (e.g. M-Pesa, bank, cash) and references',
      'Real-time totals for pledged vs. collected contributions',
    ],
  },
  {
    id: 'savings-lending',
    title: 'Savings and lending',
    summary:
      'Manage member savings deposits alongside structured loan applications, approvals and repayments.',
    whyItMatters:
      'Gives members visibility into loan eligibility, outstanding balances and repayment history without spreadsheet errors.',
    accountType: 'Savings & Lending Account',
    capabilities: [
      'Member savings deposits and configurable withdrawal rules',
      'Loan applications specifying amount, purpose and repayment duration',
      'Configurable eligibility checks (share ratios, minimum shares, arrears blocks)',
      'Loan approval, disbursement from eligible funding sources and principal-interest repayments',
    ],
  },
  {
    id: 'share-investment',
    title: 'Investment pool management',
    summary:
      'Track share ownership, regular member contribution obligations, penalties and return distributions.',
    whyItMatters:
      'Ensures equity-based investment groups calculate member stakes and period returns fairly and transparently.',
    accountType: 'Shares & Investment Account',
    capabilities: [
      'Share unit valuation, member shareholdings and share purchase records',
      'Member contribution arrangements, scheduled obligations and late-payment penalties',
      'Investment pool liquidity reserve and lending limit configuration',
      'Investment period tracking and return distribution calculations',
    ],
  },
  {
    id: 'expenses-welfare',
    title: 'Expenses and welfare',
    summary:
      'Record operational spending and emergency welfare assistance with configurable approval separation.',
    whyItMatters:
      'Prevents unilateral payouts by requiring independent review before funds are marked approved or disbursed.',
    accountType: 'Expenses & Welfare Accounts',
    capabilities: [
      'Operational expense recording with category, payee and supporting description',
      'Configurable multi-approver expense rules with self-approval restrictions',
      'Welfare eligibility rules including minimum contributions, waiting periods and assistance caps',
      'Welfare contribution tracking, assistance requests and disbursements',
    ],
  },
  {
    id: 'financial-reconciliation',
    title: 'Financial records and reconciliation',
    summary:
      'Import external statements and reconcile them against the group’s recorded ledger transactions.',
    whyItMatters:
      'Helps treasurers spot missing entries, duplicate records or unexplained differences between M-Pesa/bank statements and group books.',
    capabilities: [
      'External statement upload and preview for M-Pesa, bank, cash and other sources',
      'Period-based reconciliation sessions per financial account',
      'Automatic and manual matching between statement rows and ledger transactions',
      'Discrepancy flagging, dispute notes and reconciliation resolution tracking',
    ],
  },
  {
    id: 'reports-auditability',
    title: 'Reporting and accountability',
    summary:
      'Inspect financial summaries, double-entry ledger integrity, reversal adjustments and audit trails.',
    whyItMatters:
      'Builds long-term member trust by making every posted transaction immutable and every administrative action traceable.',
    capabilities: [
      'Account and group financial reports and summaries',
      'Double-entry journal entries verifying total debits equal total credits',
      'Immutable posted records with explicit reversal entries for corrections',
      'Audit trails capturing actor, action and timestamp across group and account events',
    ],
  },
];

export const HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
  {
    step: '01',
    title: 'Create your personal account',
    description:
      'Register once with your name, email address and optional phone number. One personal login lets you participate in multiple groups with distinct roles.',
    rolesInvolved: 'Individual user',
  },
  {
    step: '02',
    title: 'Create a group or accept an invitation',
    description:
      'Set up a new group workspace (currency, category and description) or accept an invitation from an existing savings group, chama or cooperative.',
    rolesInvolved: 'Group Administrator & Members',
  },
  {
    step: '03',
    title: 'Configure financial accounts and permissions',
    description:
      'Create separate purpose-built accounts — such as Fundraising, Shares & Investment, Savings & Lending, Expenses or Welfare — and assign account-level roles.',
    rolesInvolved: 'Group Administrator & Treasurer',
  },
  {
    step: '04',
    title: 'Record financial activity against existing money channels',
    description:
      'As money moves through your group’s existing M-Pesa, bank or cash arrangements, record pledges, contributions, share payments, savings, loan requests and expenses in Pesa-plan.',
    rolesInvolved: 'Treasurer, Authorised Officials & Members',
  },
  {
    step: '05',
    title: 'Review approvals and maintain separation of duties',
    description:
      'Authorised reviewers approve or reject loan applications, expenses and welfare assistance requests according to your group’s configured approval rules.',
    rolesInvolved: 'Approvers & Committee Officials',
  },
  {
    step: '06',
    title: 'Reconcile external statements and review reports',
    description:
      'Import M-Pesa, bank or cash statements, match external rows to posted ledger transactions, investigate discrepancies and inspect audit logs and financial reports.',
    rolesInvolved: 'Treasurer & Auditors / Members',
  },
];

export const TARGET_GROUPS: Array<{ name: string; description: string }> = [
  {
    name: 'Savings Groups',
    description: 'Track regular member deposits, withdrawal rules and transparent balances.',
  },
  {
    name: 'Investment Groups',
    description: 'Manage share ownership, contribution schedules and return distributions.',
  },
  {
    name: 'Chamas',
    description: 'Replace scattered spreadsheets and chat logs with structured member records.',
  },
  {
    name: 'Welfare Groups',
    description: 'Set contribution minimums, waiting periods and assistance caps with fair approvals.',
  },
  {
    name: 'Cooperatives',
    description: 'Coordinate multi-account ledgers, member lending and statement reconciliation.',
  },
  {
    name: 'Community Organisations',
    description: 'Run harambees, pledges and operational expenses with clear accountability.',
  },
];

export const FAQ_CATEGORIES: FaqCategory[] = [
  {
    category: 'Platform & Purpose',
    items: [
      {
        id: 'what-is-pesa-plan',
        question: 'What does Pesa-plan do?',
        answer:
          'Pesa-plan is a group financial management, reconciliation and accountability platform. It helps collectives record contributions, share investments, savings, loans, expenses and welfare activity on a double-entry ledger and reconcile those records against external statements.',
      },
      {
        id: 'who-can-use',
        question: 'Who can use Pesa-plan?',
        answer:
          'Savings groups, investment groups, chamas, welfare groups, cooperatives, community-based organisations and other organised collectives. Each person registers one personal account and can belong to one or multiple groups.',
      },
    ],
  },
  {
    category: 'Handling Group Funds',
    items: [
      {
        id: 'hold-money',
        question: 'Does Pesa-plan hold or transfer our group’s money?',
        answer:
          'No. Pesa-plan is strictly a non-custodial record-keeping and workflow platform. Your group’s funds remain in your existing M-Pesa, bank or cash arrangements. Pesa-plan records, organises and reconciles the financial information around those funds.',
      },
      {
        id: 'multiple-accounts',
        question: 'Can a group have multiple financial accounts?',
        answer:
          'Yes. A group can maintain separate financial accounts for Fundraising, Shares & Investment, Savings & Lending, Expenses, and Welfare & Emergency funds, each with its own ledger and access permissions.',
      },
    ],
  },
  {
    category: 'Contributions, Savings & Lending',
    items: [
      {
        id: 'contributions-tracked',
        question: 'How are member contributions tracked?',
        answer:
          'Depending on the account type, contributions are recorded as fundraising pledges and campaign payments, share-based contribution obligations and payments, savings deposits, or welfare contributions — including payment method and reference details.',
      },
      {
        id: 'loans-recorded',
        question: 'How are loans and repayments handled?',
        answer:
          'Within a Savings & Lending account, members submit loan applications specifying amount, purpose and repayment period. Authorised officials review eligibility against configured rules, approve and disburse from eligible funding pools, and record principal and interest repayments.',
      },
      {
        id: 'reconcile-statements',
        question: 'Can we reconcile M-Pesa and bank statements?',
        answer:
          'Yes. Authorised users can upload external M-Pesa, bank or cash statements, preview parsed entries, run a reconciliation session for a date range, match rows to ledger transactions and investigate any discrepancies.',
      },
    ],
  },
  {
    category: 'Security, Permissions & Getting Started',
    items: [
      {
        id: 'permission-system',
        question: 'How do roles, permissions and accountability work?',
        answer:
          'Permissions are enforced on the server at both the group level and individual financial account level. Posted ledger transactions are immutable (corrections use reversal entries), approval rules can prevent self-approval, and key actions are recorded in audit logs.',
      },
      {
        id: 'multiple-groups',
        question: 'Can one person belong to multiple groups?',
        answer:
          'Yes. One personal account can hold different roles across multiple groups — for example, Treasurer in one collective and Member in another — and switch between groups from the workspace header.',
      },
      {
        id: 'get-started',
        question: 'How do we get started?',
        answer:
          'Create a personal account on the registration page, then either create a new group or accept an invitation to an existing group. Set up your financial accounts, invite members and start recording activity.',
      },
    ],
  },
];

export const ALL_FAQ_ITEMS = FAQ_CATEGORIES.flatMap((cat) => cat.items);
