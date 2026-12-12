import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MonitoringService } from '../monitoring/monitoring.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { HealthStatusDto } from './health.controller';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly monitoringService?: MonitoringService,
  ) {}

  async getStatus(): Promise<HealthStatusDto> {
    const db = await this.prisma.checkConnectivity();
    if (!db.connected) {
      this.monitoringService?.reportError({
        event: 'DB_CONNECTIVITY_FAILED',
        severity: 'critical',
        message: 'Health check reported database disconnected',
        context: { hasDetail: Boolean(db.detail) },
      });
    }

    const storage = this.storageService?.getConfigurationStatus() ?? {
      provider: this.configService.get<'local' | 's3'>('storage.provider', 'local'),
      configured: true,
    };

    return {
      status: db.connected ? 'ok' : 'degraded',
      service: 'pesa-plan-api',
      version: '0.1.0',
      database: db.connected ? 'connected' : 'disconnected',
      storage,
      defaultCurrency: this.configService.get<string>('defaultCurrency', 'KES'),
      timezone: this.configService.get<string>('timezone', 'Africa/Nairobi'),
      timestamp: new Date().toISOString(),
    };
  }
}
