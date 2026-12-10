import { Link } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';

export function TermsPage() {
  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">Legal &amp; Governance</span>
          <h1 className="pub-page-title">Terms of Service</h1>
          <p className="pub-page-lead">
            Conditions governing access to and use of the Pesa-plan group financial management and
            record-keeping platform.
          </p>
          <p className="pub-legal-meta">Effective &amp; Last Updated: 10 December 2026</p>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container pub-legal-container">
          <article className="pub-legal-section">
            <h2>1. Acceptance of Terms</h2>
            <p>
              By creating an account, accessing or using Pesa-plan, you agree to be bound by these
              Terms of Service and acknowledge our{' '}
              <Link to="/privacy-policy">Privacy Policy</Link>. If you use Pesa-plan on behalf of
              a savings group, chama, cooperative or other collective, you confirm that you are
              authorised to use the platform for that group.
            </p>
            <p>
              Operator identity: <strong>[Operator Legal Name / Entity — to be confirmed]</strong>.
              Pesa-plan is not currently registered as a separate corporate entity.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>2. Platform Purpose and Non-Custodial Scope</h2>
            <p>
              Pesa-plan is a financial management, double-entry record-keeping, approval workflow
              and statement reconciliation platform.{' '}
              <strong>
                Pesa-plan is not a bank, deposit-taking institution, payment processor or financial
                custodian. Pesa-plan does not hold, receive, safeguard or transfer members&apos;
                funds.
              </strong>
            </p>
            <p>
              All money remains in your group&apos;s external financial arrangements, such as its
              M-Pesa, bank or cash accounts. Recording a contribution, loan disbursement, repayment
              or expense in Pesa-plan creates an accounting record only and does not independently
              verify that physical or electronic funds have moved externally.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>3. Account Creation and User Responsibilities</h2>
            <p>
              You must provide accurate registration information, maintain the confidentiality of
              your password and account sessions, and promptly notify your group administrators if
              you suspect unauthorised access to your account.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>4. Group Membership, Roles and Permissions</h2>
            <p>
              Each group is solely responsible for its own constitution, bylaws, internal
              decision-making procedures and compliance with applicable laws. Group administrators
              manage member invitations, roles and account-level permissions within the platform.
            </p>
            <p>
              Platform roles and permissions govern access within Pesa-plan only and do not
              independently establish legal authority to act for a group. Groups and authorised
              officials remain responsible for verifying transactions and handling external funds
              lawfully. Users must not misuse assigned privileges or attempt to access records
              belonging to other groups.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>5. Financial Records and Ledger Rules</h2>
            <p>
              Posted financial transactions in Pesa-plan are immutable to protect audit integrity.
              Errors in posted records must be corrected through explicit reversal entries rather
              than silently altering historical entries. Financial reports and balances depend on the
              completeness and accuracy of information entered by group users, and groups must
              regularly reconcile platform records against their actual external M-Pesa, bank and
              cash statements.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>6. Acceptable Use</h2>
            <p>
              You agree not to misuse Pesa-plan, bypass authentication or permission controls,
              upload malicious files, interfere with service availability, or use the platform to
              record or facilitate unlawful activity.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>7. Service Availability, Suspension and Termination</h2>
            <p>
              While we aim to maintain reliable access, scheduled maintenance, hosting outages or
              security incidents may affect availability. We may suspend or terminate access where
              reasonably necessary to address security risks, unlawful conduct or material breaches
              of these Terms.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>8. Data, Account Deletion and Historical Records</h2>
            <p>
              Deactivating or deleting a personal user account is distinct from removing a
              member&apos;s access to a group or erasing historical group records. Under our intended
              account deletion framework (subject to backend implementation and legal obligations),
              personal account details enter a 90-day deletion process before deletion or
              anonymisation, while historical group financial records and audit trails are
              preserved where necessary to maintain group accountability and double-entry ledger
              integrity.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>9. Responsibilities, Limitations and Disclaimers</h2>
            <p>
              Pesa-plan is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis
              as record-keeping software. Pesa-plan is not responsible for disputes between group
              members, external payment or banking failures, or losses arising from inaccurate data
              entered by group users. Nothing in these Terms excludes or limits liability where
              such exclusion or limitation is prohibited under Kenyan law.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>10. Complaints and Dispute Resolution</h2>
            <p>
              If you have a complaint or dispute regarding the platform, please first raise it
              through our <Link to="/contact">Contact page</Link> or via{' '}
              <strong>[Official Support Contact — to be confirmed]</strong> so we can seek an
              amicable resolution. Specific formal dispute resolution venues are{' '}
              <strong>[to be confirmed upon legal review]</strong>.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>11. Governing Law</h2>
            <p>
              These Terms of Service are governed by the laws of the Republic of Kenya, including
              principles under the Constitution of Kenya, the Data Protection Act, 2019, and other
              applicable Kenyan laws and regulations.
            </p>
          </article>

          <article className="pub-legal-section">
            <h2>12. Changes to These Terms</h2>
            <p>
              We may update these Terms of Service as Pesa-plan evolves. Material changes will be
              published on this page with an updated effective date. Continued use of the platform
              after updates take effect constitutes acceptance of the revised Terms.
            </p>
          </article>
        </div>
      </section>
    </PublicLayout>
  );
}
