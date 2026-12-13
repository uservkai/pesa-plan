# UN Sustainable Development Goals Alignment

Pesa-plan supports **financial inclusion and accountable collective finance** for informal savings groups ("chamas"), welfare funds, harambee fundraisers and cooperatives in Kenya. These groups pool real money using notebooks, spreadsheets and chat messages, which makes balances hard to verify and leaves members exposed to errors and disputes. Pesa-plan replaces that with a verifiable double-entry ledger, role-based approvals and reconciliation against bank and M-Pesa statements, without ever holding the group's money.

## Primary goals

| SDG | Relevant target | How Pesa-plan contributes | Where to see it |
| --- | --- | --- | --- |
| **SDG 16 – Peace, Justice & Strong Institutions** (primary) | 16.6 Effective, accountable and transparent institutions | Immutable posted ledger, reversal-only corrections, audit logs, separation of duties on approvals, member-visible records | `ledger/`, `audit/`, `expenses/` approval rules, `GET /accounts/:id/ledger/integrity` |
| **SDG 1 – No Poverty** | 1.4 Access to financial services; 1.5 Resilience of the vulnerable | Welfare/emergency accounts, member savings, pledges and harambee contributions tracked transparently | `welfare/`, `fundraising/`, `savings-lending/` |
| **SDG 8 – Decent Work & Economic Growth** | 8.3 Access to financial services for micro-enterprises; 8.10 Expanding access to financial services | Share-based savings, member loans with eligibility checks, interest assessment, time-weighted return distributions | `shares/`, `savings-lending/` |
| **SDG 5 – Gender Equality** | 5.a Equal rights to economic resources and financial services | Many chamas are women-led; clear roles, approvals and records protect members' collective savings and decision-making power | Group roles and positions in `groups/`, `rbac/` |
| **SDG 10 – Reduced Inequalities** | 10.2 Economic inclusion of all | Brings structured bookkeeping to informal groups at no custody risk and without banking barriers | Non-custodial model; KES / Africa/Nairobi defaults; M-Pesa statement support |

## Design choices that serve these goals

- **Non-custodial by design:** no deposits held, so group money is never put at risk by the platform.
- **Built for local practice:** KES, Africa/Nairobi, harambee fundraising, welfare funds, share-based savings and M-Pesa statement formats (including DD/MM/YYYY dates and M-Pesa receipt columns).
- **Privacy and dignity:** private contribution mode, private statement storage, and a self-service 90-day account-deletion lifecycle aligned with data-minimisation principles.

