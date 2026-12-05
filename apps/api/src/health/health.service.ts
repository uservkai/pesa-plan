import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import type { HealthStatusDto } from './health.controller';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async getStatus(): Promise<HealthStatusDto> {
    const db = await this.prisma.checkConnectivity();

    return {
      status: db.connected ? 'ok' : 'degraded',
      service: 'pesa-plan-api',
      version: '0.1.0',
      database: db.connected ? 'connected' : 'disconnected',
      defaultCurrency: this.configService.get<string>('defaultCurrency', 'KES'),
      timezone: this.configService.get<string>('timezone', 'Africa/Nairobi'),
      timestamp: new Date().toISOString(),
    };
  }
}
