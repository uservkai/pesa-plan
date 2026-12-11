import { Link } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';

export function PrivacyPolicyPage() {
  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">Legal &amp; Data Protection</span>
          <h1 className="pub-page-title">Privacy Policy</h1>
          <p className="pub-page-lead">
            How Pesa-plan collects, uses, stores and protects personal and group financial
            information in accordance with Kenya&apos;s Data Protection Act, 2019.
          </p>
          <p className="pub-legal-meta">Effective &amp; Last Updated: 10 December 2026</p>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container pub-legal-container">
          <article className="pub-legal-section">
            <h2>1. Data Controller and Scope</h2>
            <p>
              This Privacy Policy applies to the Pesa-plan web application and API service.
              Pesa-plan is currently operated as an independent software platform and is not yet
              formally registered as a company or separate legal entity.
            </p>
            <p>
              Operator identity: <strong>[Operator Legal Name / Entity — to be confirmed]</strong>.
              Privacy contact: <strong>[Official Privacy Contact Email — to be confirmed]</strong>.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>2. Information We Collect</h2>
            <p>
              We process only information that users or authorised group officials provide to
              operate their group workspaces and enquiries:
            </p>
            <ul>
              <li>
                <strong>Account and profile information:</strong> Full name, email address,
                optional phone number, password hash, timezone preference, account status, login
                timestamps and account creation/update timestamps.
              </li>
              <li>
                <strong>Group, membership, roles and permissions:</strong> Group names, slugs,
                descriptions, categories, country, currency, optional group contact details,
                invitations, membership statuses, official positions, group-level roles and
                account-level permissions.
              </li>
              <li>
                <strong>Contributions, pledges, savings and shareholding records:</strong>{' '}
                Fundraising campaigns, member pledges, contributions, savings deposits/withdrawals,
                share unit holdings, contribution arrangements, obligations and penalties.
              </li>
              <li>
                <strong>Loans, investments, expenses and welfare records:</strong> Loan
                applications, repayment schedules and repayments, investment periods and return
                distributions, operational expenses, approval decisions and welfare assistance
                requests and disbursements.
              </li>
              <li>
                <strong>Ledger transactions and journal entries:</strong> Double-entry financial
                transactions, debit and credit journal lines, payment references and reversal
                records.
              </li>
              <li>
                <strong>Uploaded statements and supporting documents:</strong> External M-Pesa,
                bank, cash or other statement files and reconciliation session matches or dispute
                notes uploaded by authorised users.
              </li>
              <li>
                <strong>Audit trails and authentication/session information:</strong> Action audit
                logs (actor, action type, resource identifier, before/after values, IP address and
                user agent) and active refresh-session records.
              </li>
              <li>
                <strong>Contact form submissions:</strong> Full name, email address, subject,
                message, submission timestamp, IP address and user agent submitted via the public{' '}
                <Link to="/contact">Contact page</Link>.
              </li>
            </ul>
          </article>

          <article className="pub-legal-section">
            <h2>3. Purposes and Lawful Bases for Processing</h2>
            <p>
              Under Kenya&apos;s Data Protection Act, 2019, we rely on distinct lawful bases
              depending on the processing activity rather than treating all processing as consent:
            </p>
            <ul>
              <li>
                <strong>Performance of a contract / service requested by you:</strong> User
                authentication, profile management, group creation, membership management,
                double-entry financial record keeping, approval workflows, statement reconciliation
                and financial reporting.
              </li>
              <li>
                <strong>Legitimate interests:</strong> Maintaining system security, preventing
                unauthorised access, enforcing separation of duties, preserving immutable audit
                trails for group accountability and responding to public contact enquiries.
              </li>
              <li>
                <strong>Compliance with legal obligations:</strong> Retaining financial or audit
                records where required by applicable Kenyan law or responding to lawful requests
                from competent authorities.
              </li>
              <li>
                <strong>Consent:</strong> Where optional profile details (such as an optional phone
                number) or future optional communications are provided by you.
              </li>
            </ul>
          </article>

          <article className="pub-legal-section">
            <h2>4. Data Storage, Hosting and Third-Party Service Providers</h2>
            <p>
              Pesa-plan uses managed infrastructure providers to operate the web application, API
              and database:
            </p>
            <ul>
              <li>
                <strong>Frontend hosting (Vercel):</strong> Serves the React single-page
                application.
              </li>
              <li>
                <strong>Backend API hosting (Render):</strong> Runs the NestJS API service,
                authentication, permission enforcement and ledger workflows.
              </li>
              <li>
                <strong>Database (Neon PostgreSQL):</strong> Stores relational user, group,
                ledger, audit and contact submission records.
              </li>
              <li>
                <strong>Document and statement storage:</strong> Uploaded reconciliation
                statements are stored in a private storage directory (or private S3-compatible
                object storage when configured) outside public web roots and served only after
                server-side permission checks.
              </li>
              <li>
                <strong>Email delivery:</strong> Automated transactional email delivery is not yet
                configured in production; contact enquiries are persisted in the Neon PostgreSQL
                database for review.
              </li>
            </ul>
            <p>
              Specific cloud hosting regions and formal data processing agreements with providers
              are <strong>[to be confirmed prior to public launch]</strong>.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>5. Data Security and Retention</h2>
            <p>
              <strong>Implemented security controls:</strong> Passwords are hashed using bcrypt
              (cost factor 12). Authentication uses short-lived in-memory JWT access tokens paired
              with an <code>httpOnly</code> refresh cookie (<code>pesa_refresh_token</code>). The API
              enforces Helmet HTTP security headers, strict CORS origin allowlists, request rate
              limiting, strict DTO input validation (<code>whitelist</code> and{' '}
              <code>forbidNonWhitelisted</code>), server-side role-based access control, immutable
              posted ledger records, audit logging and private statement file storage with upload
              size limits.
            </p>
            <p>
              <strong>Account deletion and retention framework:</strong> When you request account
              deletion from your Profile page (subject to resolving any sole group ownership), your
              account access is disabled immediately, all active sessions are revoked, and the
              account enters a 90-day grace period during which you may cancel the request. Once
              the 90-day grace period expires, eligible personal account details (such as your name,
              email address, phone number and credentials) are anonymised by scheduled processing.
              Data held in database backups or third-party infrastructure storage may persist until
              the applicable backup or storage retention periods expire.
            </p>
            <p>
              <strong>Preservation of historical group financial records:</strong> Deleting or
              deactivating a member&apos;s personal account must not destroy historical group
              financial transactions or compromise double-entry ledger integrity. Historical
              contributions, loans, approvals and audit records remain available to the group where
              necessary for collective accountability and auditability, containing only the minimum
              information required so a former member may remain represented in historical records
              without retaining an active personal account.
            </p>
            <p>
              Formal retention schedules for uploaded reconciliation statements, contact form
              submissions and authentication/audit logs are{' '}
              <strong>[to be confirmed in the operational retention schedule]</strong>.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>6. Cookies and Session Handling</h2>
            <p>
              Pesa-plan uses an essential <code>httpOnly</code> cookie (
              <code>pesa_refresh_token</code>, configured with <code>SameSite=None; Secure</code> in
              production) scoped to the authentication refresh endpoint so signed-in sessions
              persist across page reloads. Pesa-plan does not use third-party advertising or
              analytics tracking cookies.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>7. Data Subject Rights</h2>
            <p>
              Under Kenya&apos;s Data Protection Act, 2019, you have the right to request access to
              your personal data, request correction of inaccurate information, request deletion or
              anonymisation of your personal account (subject to the preservation of shared group
              ledger integrity and legal obligations), and object to or restrict certain
              processing.
            </p>
            <p>
              You also have the right to lodge a complaint with the{' '}
              <strong>Office of the Data Protection Commissioner (ODPC)</strong> in Kenya if you
              believe your data protection rights have been infringed.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>8. Children&apos;s Data</h2>
            <p>
              Pesa-plan is designed for adult members and authorised officials of savings groups,
              investment groups, cooperatives and organised collectives. It is not intended for
              use by children under the age of 18, and we do not knowingly collect personal data
              from minors.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>9. International Data Transfers</h2>
            <p>
              Because Pesa-plan relies on cloud hosting providers (Vercel, Render and Neon),
              personal and group data may be processed on servers located outside Kenya. Where
              cross-border transfers occur, they are subject to appropriate safeguards as required
              under Kenya&apos;s Data Protection Act, 2019. Specific server regions and transfer
              documentation are <strong>[to be confirmed prior to public launch]</strong>.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>10. Privacy Enquiries and Policy Updates</h2>
            <p>
              For privacy-related enquiries or rights requests, use our{' '}
              <Link to="/contact">Contact page</Link> or contact{' '}
              <strong>[Official Privacy Contact Email — to be confirmed]</strong>. Please also
              review our <Link to="/terms">Terms of Service</Link>. We may update this Privacy
              Policy as the platform evolves, and material changes will be reflected on this page
              with an updated revision date.
            </p>
          </article>
        </div>
      </section>
    </PublicLayout>
  );
}
