import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { MonitoringService } from './monitoring.service';

describe('MonitoringService & HttpExceptionFilter', () => {
  it('logs structured error reports without throwing when webhook is unconfigured', () => {
    const configService = {
      get: jest.fn((key: string, fallback?: unknown) => {
        if (key === 'nodeEnv') return 'test';
        if (key === 'monitoring.alertWebhookUrl') return '';
        return fallback;
      }),
    } as unknown as ConfigService;

    const monitoring = new MonitoringService(configService);
    const errorSpy = jest.spyOn((monitoring as any).logger, 'error').mockImplementation(() => {});

    monitoring.reportError({
      event: 'SCHEDULED_JOB_FAILED',
      severity: 'error',
      message: 'Sweep failed',
      context: { job: 'AccountDeletionScheduler' },
    });

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('SCHEDULED_JOB_FAILED'));
  });

  it('captures 5xx exceptions in HttpExceptionFilter without leaking query strings', () => {
    const reportError = jest.fn();
    const monitoring = { reportError } as unknown as MonitoringService;
    const filter = new HttpExceptionFilter(monitoring);
    jest.spyOn((filter as any).logger, 'error').mockImplementation(() => {});

    const statusMock = jest.fn().mockReturnThis();
    const jsonMock = jest.fn();
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status: statusMock, json: jsonMock }),
        getRequest: () => ({
          method: 'GET',
          originalUrl: '/api/v1/accounts?token=secret123',
          url: '/api/v1/accounts?token=secret123',
          requestId: 'req-12345678',
        }),
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new HttpException('Unexpected failure', HttpStatus.INTERNAL_SERVER_ERROR), host);

    expect(statusMock).toHaveBeenCalledWith(500);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        path: '/api/v1/accounts',
        requestId: 'req-12345678',
      }),
    );
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'API_UNHANDLED_EXCEPTION',
        severity: 'error',
        context: expect.objectContaining({
          path: '/api/v1/accounts',
          requestId: 'req-12345678',
        }),
      }),
    );
  });
});
