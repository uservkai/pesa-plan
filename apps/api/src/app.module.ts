import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountsModule } from './accounts/accounts.module';
import { AppController } from './app.controller';
import { AuditModule } from './audit/audit.module';
import { IdempotencyModule } from './common/idempotency/idempotency.module';
import { RequestLoggingMiddleware } from './common/middleware/request-logging.middleware';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import configuration from './config/configuration';
import { ContactModule } from './contact/contact.module';
import { ExpensesModule } from './expenses/expenses.module';
import { FundraisingModule } from './fundraising/fundraising.module';
import { GroupsModule } from './groups/groups.module';
import { HealthModule } from './health/health.module';
import { LedgerModule } from './ledger/ledger.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { RbacModule } from './rbac/rbac.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { SavingsLendingModule } from './savings-lending/savings-lending.module';
import { SharesModule } from './shares/shares.module';
import { StorageModule } from './storage/storage.module';
import { UsersModule } from './users/users.module';
import { WelfareModule } from './welfare/welfare.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: ['../../.env', '.env'],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
    PrismaModule,
    MonitoringModule,
    StorageModule,
    IdempotencyModule,
    AuditModule,
    NotificationsModule,
    RbacModule,
    AuthModule,
    UsersModule,
    GroupsModule,
    AccountsModule,
    LedgerModule,
    FundraisingModule,
    ExpensesModule,
    SharesModule,
    SavingsLendingModule,
    WelfareModule,
    ReconciliationModule,
    HealthModule,
    ContactModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestLoggingMiddleware).forRoutes('*');
  }
}
