import { INestApplication, RequestMethod } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppController } from './app.controller';
import { HealthController } from './health/health.controller';
import { HealthService } from './health/health.service';
import { PrismaService } from './prisma/prisma.service';

describe('AppController (Public Root Endpoint)', () => {
  let app: INestApplication;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: unknown) => {
      if (key === 'nodeEnv') return 'production';
      if (key === 'defaultCurrency') return 'KES';
      if (key === 'timezone') return 'Africa/Nairobi';
      return defaultValue;
    }),
  };

  const mockPrismaService = {
    checkConnectivity: jest.fn().mockResolvedValue({ connected: true }),
  };

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AppController, HealthController],
      providers: [
        HealthService,
        Reflector,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1', {
      exclude: [{ path: '/', method: RequestMethod.GET }],
    });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
  });

  it('GET / returns HTTP 200 with public API metadata and no sensitive info', async () => {
    const response = await request(app.getHttpServer()).get('/').expect(200);

    expect(response.body).toEqual({
      name: 'Pesa-plan API',
      status: 'operational',
      environment: 'production',
      apiPrefix: '/api/v1',
      description:
        'Backend REST API service for Pesa-plan group financial management, accountability, and reconciliation.',
    });
  });

  it('preserves existing /api/v1/health route under the global prefix', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

    expect(response.body).toEqual(
      expect.objectContaining({
        status: 'ok',
        service: 'pesa-plan-api',
        database: 'connected',
      }),
    );
  });
});
