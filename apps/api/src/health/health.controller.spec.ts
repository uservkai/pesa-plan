import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  let controller: HealthController;

  const mockPrismaService = {
    checkConnectivity: jest.fn(),
  };

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue: string) => {
      if (key === 'defaultCurrency') return 'KES';
      if (key === 'timezone') return 'Africa/Nairobi';
      return defaultValue;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('returns ok status when database is connected', async () => {
    mockPrismaService.checkConnectivity.mockResolvedValue({ connected: true });

    const result = await controller.getHealth();

    expect(result.status).toBe('ok');
    expect(result.database).toBe('connected');
    expect(result.defaultCurrency).toBe('KES');
    expect(result.timezone).toBe('Africa/Nairobi');
  });

  it('returns degraded status when database is disconnected', async () => {
    mockPrismaService.checkConnectivity.mockResolvedValue({
      connected: false,
      detail: 'DATABASE_URL not configured',
    });

    const result = await controller.getHealth();

    expect(result.status).toBe('degraded');
    expect(result.database).toBe('disconnected');
  });
});
