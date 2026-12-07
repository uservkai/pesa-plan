import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function setupSwagger(app: INestApplication): void {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Pesa-plan API')
    .setDescription(
      'Group Financial Management, Reconciliation and Accountability Platform REST API (v1)',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Enter JWT access token',
      },
      'access-token',
    )
    .addTag('Health', 'Service and database readiness endpoints')
    .addTag('Auth', 'Authentication, session management, and password recovery')
    .addTag('Users', 'Authenticated user profile, groups, and invitations')
    .addTag('Groups', 'Group management, memberships, invitations, and role access control')
    .addTag('Financial Accounts', 'Group financial accounts, configuration, and account-level RBAC')
    .addTag('Ledger & Transactions', 'Double-entry chart of accounts, journal posting, and reversals')
    .addTag('Fundraising & Harambee', 'Campaign targets, pledges, contributions, and progress tracking')
    .addTag('Expenses & Disbursements', 'Expense requests, configurable approvals, and ledger payouts')
    .addTag('Share-Based Savings', 'Share configuration, purchases, redemptions, and surplus distributions')
    .addTag('Savings & Lending', 'Member savings, loan applications, interest assessment, and repayments')
    .addTag('Welfare & Emergency Funds', 'Welfare contributions, eligibility rules, assistance requests, and payouts')
    .addTag('Statement Import & Reconciliation', 'CSV/XLSX statement import, matching, discrepancy investigation, and reconciliation reports')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });
}
