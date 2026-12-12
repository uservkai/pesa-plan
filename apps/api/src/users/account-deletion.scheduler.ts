import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { MonitoringService } from '../monitoring/monitoring.service';
import { UsersService } from './users.service';

const DELETION_SWEEP_INTERVAL_MS = 60 * 60 * 1000; // Hourly sweep

@Injectable()
export class AccountDeletionScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountDeletionScheduler.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly usersService: UsersService,
    @Optional() private readonly monitoringService?: MonitoringService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    this.timer = setInterval(() => {
      void this.runSweep();
    }, DELETION_SWEEP_INTERVAL_MS);

    // Do not keep the Node event loop alive solely for this background sweep.
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runSweep(now: Date = new Date()): Promise<{ processed: number; skipped: number }> {
    if (this.running) {
      return { processed: 0, skipped: 0 };
    }

    this.running = true;
    try {
      const result = await this.usersService.processExpiredDeletions(now);
      if (result.processed > 0) {
        this.logger.log(
          `Processed ${result.processed} expired account deletion(s) (skipped: ${result.skipped}).`,
        );
      }
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Account deletion sweep failed: ${message}`);
      this.monitoringService?.reportError({
        event: 'SCHEDULED_JOB_FAILED',
        severity: 'error',
        message: `Account deletion sweep failed: ${message}`,
        context: { job: 'AccountDeletionScheduler' },
      });
      return { processed: 0, skipped: 0 };
    } finally {
      this.running = false;
    }
  }
}
