import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type MonitoringEventType =
  | 'API_UNHANDLED_EXCEPTION'
  | 'SCHEDULED_JOB_FAILED'
  | 'DB_CONNECTIVITY_FAILED'
  | 'STORAGE_OPERATION_FAILED'
  | 'SECURITY_RATE_LIMIT';

export interface MonitoringErrorReport {
  event: MonitoringEventType;
  severity: 'warn' | 'error' | 'critical';
  message: string;
  context?: Record<string, string | number | boolean | undefined>;
}

@Injectable()
export class MonitoringService {
  private readonly logger = new Logger(MonitoringService.name);
  private readonly nodeEnv: string;
  private readonly alertWebhookUrl: string;

  constructor(@Optional() private readonly configService?: ConfigService) {
    this.nodeEnv = this.configService?.get<string>('nodeEnv', 'development') ?? 'development';
    this.alertWebhookUrl = this.configService?.get<string>('monitoring.alertWebhookUrl', '') ?? '';
  }

  logRequest(entry: {
    requestId: string;
    method: string;
    path: string;
    statusCode: number;
    durationMs: number;
  }): void {
    const payload = JSON.stringify({
      event: 'HTTP_REQUEST',
      ...entry,
      timestamp: new Date().toISOString(),
    });

    if (entry.statusCode >= 500) {
      this.logger.error(payload);
    } else if (entry.statusCode >= 400) {
      this.logger.warn(payload);
    } else if (entry.path.startsWith('/api/v1/health')) {
      this.logger.debug(payload);
    } else {
      this.logger.log(payload);
    }
  }

  reportError(report: MonitoringErrorReport): void {
    const payload = {
      service: 'pesa-plan-api',
      environment: this.nodeEnv,
      event: report.event,
      severity: report.severity,
      message: report.message,
      context: report.context ?? {},
      timestamp: new Date().toISOString(),
    };

    const serialized = JSON.stringify(payload);
    if (report.severity === 'warn') {
      this.logger.warn(serialized);
    } else {
      this.logger.error(serialized);
    }

    if (
      this.alertWebhookUrl &&
      this.nodeEnv !== 'test' &&
      (report.severity === 'error' || report.severity === 'critical')
    ) {
      void this.dispatchWebhook(payload);
    }
  }

  private async dispatchWebhook(payload: Record<string, unknown>): Promise<void> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        await fetch(this.alertWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        JSON.stringify({
          event: 'ALERT_WEBHOOK_DELIVERY_FAILED',
          error: msg,
        }),
      );
    }
  }
}
