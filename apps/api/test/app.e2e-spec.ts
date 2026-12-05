import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupSwagger } from '../src/config/swagger.config';

describe('Platform Foundation Endpoints (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns readiness payload', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

    expect(response.body).toEqual(
      expect.objectContaining({
        service: 'pesa-plan-api',
        version: '0.1.0',
        defaultCurrency: 'KES',
        timezone: 'Africa/Nairobi',
      }),
    );
    expect(['ok', 'degraded']).toContain(response.body.status);
    expect(['connected', 'disconnected']).toContain(response.body.database);
  });

  it('GET /api/docs-json exposes OpenAPI specification with /api/v1/health', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

    expect(response.body.info).toEqual(
      expect.objectContaining({
        title: 'Pesa-plan API',
        version: '1.0.0',
      }),
    );
    expect(response.body.paths).toHaveProperty('/api/v1/health');
  });
});
