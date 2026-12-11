import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from './auth/auth.decorators';

export class RootInfoDto {
  @ApiProperty({ example: 'Pesa-plan API' })
  name!: string;

  @ApiProperty({ example: 'operational' })
  status!: string;

  @ApiProperty({ example: 'production' })
  environment!: string;

  @ApiProperty({ example: '/api/v1' })
  apiPrefix!: string;

  @ApiProperty({
    example:
      'Backend REST API service for Pesa-plan group financial management, accountability, and reconciliation.',
  })
  description!: string;
}

@ApiTags('Root')
@Controller()
export class AppController {
  constructor(private readonly configService: ConfigService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Public root endpoint identifying the Pesa-plan backend API' })
  @ApiOkResponse({ type: RootInfoDto })
  getRoot(): RootInfoDto {
    return {
      name: 'Pesa-plan API',
      status: 'operational',
      environment: this.configService.get<string>('nodeEnv', 'development'),
      apiPrefix: '/api/v1',
      description:
        'Backend REST API service for Pesa-plan group financial management, accountability, and reconciliation.',
    };
  }
}
