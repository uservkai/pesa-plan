import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  Optional,
} from '@nestjs/common';
import { Response } from 'express';
import { MonitoringService } from '../../monitoring/monitoring.service';
import type { RequestWithId } from '../middleware/request-logging.middleware';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(@Optional() private readonly monitoringService?: MonitoringService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithId>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : 'Internal server error';

    const cleanPath = (request.originalUrl || request.url || '/').split('?')[0];
    const requestId = request.requestId;

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const errorName = exception instanceof Error ? exception.name : 'UnknownError';
      const errorMessage = exception instanceof Error ? exception.message : String(exception);
      const trace = exception instanceof Error ? exception.stack : undefined;

      if (this.monitoringService) {
        this.monitoringService.reportError({
          event: 'API_UNHANDLED_EXCEPTION',
          severity: 'error',
          message: `${request.method} ${cleanPath} -> ${status}: ${errorMessage}`,
          context: {
            requestId,
            method: request.method,
            path: cleanPath,
            statusCode: status,
            errorName,
          },
        });
      }
      this.logger.error(`${request.method} ${cleanPath} -> ${status} [${requestId ?? 'no-req-id'}]`, trace);
    } else if (status === HttpStatus.TOO_MANY_REQUESTS) {
      this.monitoringService?.reportError({
        event: 'SECURITY_RATE_LIMIT',
        severity: 'warn',
        message: `Rate limit exceeded on ${request.method} ${cleanPath}`,
        context: {
          requestId,
          method: request.method,
          path: cleanPath,
          statusCode: status,
        },
      });
    }

    const message =
      typeof exceptionResponse === 'object' &&
      exceptionResponse !== null &&
      'message' in exceptionResponse
        ? (exceptionResponse as { message: unknown }).message
        : exceptionResponse;

    response.status(status).json({
      success: false,
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: cleanPath,
      ...(requestId ? { requestId } : {}),
      error: message,
    });
  }
}
