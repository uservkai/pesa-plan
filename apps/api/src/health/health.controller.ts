import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators';
import { HealthService } from './health.service';

export class HealthStatusDto {
  @ApiProperty({ example: 'ok', enum: ['ok', 'degraded'] })
  status!: 'ok' | 'degraded';

  @ApiProperty({ example: 'pesa-plan-api' })
  service!: string;

  @ApiProperty({ example: '0.1.0' })
  version!: string;

  @ApiProperty({ example: 'connected', enum: ['connected', 'disconnected'] })
  database!: 'connected' | 'disconnected';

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
}
