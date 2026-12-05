import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    if (!process.env.DATABASE_URL) {
      this.logger.warn(
        'DATABASE_URL is not configured; skipping eager PostgreSQL connection on startup.',
      );
      return;
    }

    try {
      await this.$connect();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Unable to connect to PostgreSQL during startup: ${message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async checkConnectivity(): Promise<{ connected: boolean; detail?: string }> {
    if (!process.env.DATABASE_URL) {
      return { connected: false, detail: 'DATABASE_URL not configured' };
    }

    try {
      await this.$queryRaw`SELECT 1`;
      return { connected: true };
    } catch (error) {
      return {
        connected: false,
        detail: error instanceof Error ? error.message : 'Database connectivity check failed',
      };
    }
  }
}
