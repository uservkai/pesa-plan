import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators';
import { HealthService } from './health.service';

export class StorageHealthDto {
  @ApiProperty({ example: 's3', enum: ['local', 's3'] })
  provider!: 'local' | 's3';

  @ApiProperty({ example: true })
  configured!: boolean;
}

export class HealthStatusDto {
  @ApiProperty({ example: 'ok', enum: ['ok', 'degraded'] })
  status!: 'ok' | 'degraded';

  @ApiProperty({ example: 'pesa-plan-api' })
  service!: string;

  @ApiProperty({ example: '0.1.0' })
  version!: string;

  @ApiProperty({ example: 'connected', enum: ['connected', 'disconnected'] })
  database!: 'connected' | 'disconnected';

  @ApiProperty({ type: StorageHealthDto })
  storage!: StorageHealthDto;

  @ApiProperty({ example: 'KES' })
  defaultCurrency!: string;

  @ApiProperty({ example: 'Africa/Nairobi' })
  timezone!: string;

  @ApiProperty({ example: '2026-12-05T07:30:00.000Z' })
  timestamp!: string;
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Check API and database readiness status' })
  @ApiOkResponse({ type: HealthStatusDto })
  async getHealth(): Promise<HealthStatusDto> {
    return this.healthService.getStatus();
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Strict readiness probe returning HTTP 503 when database is unavailable' })
  @ApiOkResponse({ type: HealthStatusDto })
  @ApiServiceUnavailableResponse({ description: 'Database connectivity check failed' })
  async getReadiness(): Promise<HealthStatusDto> {
    const status = await this.healthService.getStatus();
    if (status.database !== 'connected') {
      throw new ServiceUnavailableException(status);
    }
    return status;
  }
}
