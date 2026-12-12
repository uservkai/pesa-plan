import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageProvider } from '@prisma/client';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import configuration from '../config/configuration';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pesa-storage-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  function createConfig(overrides: Record<string, unknown>): ConfigService {
    const defaults: Record<string, unknown> = {
      'storage.provider': 'local',
      'storage.localDir': tmpDir,
      'storage.bucket': 'pesa-plan-private',
      'storage.region': 'auto',
      'storage.endpoint': 'https://example.r2.cloudflarestorage.com',
      'storage.accessKeyId': 'test-access-key',
      'storage.secretAccessKey': 'test-secret-key',
    };
    const merged = { ...defaults, ...overrides };
    return {
      get: jest.fn((key: string, fallback?: unknown) =>
        key in merged ? merged[key] : fallback,
      ),
    } as unknown as ConfigService;
  }

  it('generates unpredictable UUID storage keys without exposing original filename', () => {
    const service = new StorageService(createConfig({}));
    const key1 = service.generateStatementKey('acc-1', 'secret-bank-statement-january.csv');
    const key2 = service.generateStatementKey('acc-1', 'secret-bank-statement-january.csv');

    expect(key1).toMatch(/^statements\/acc-1\/[0-9a-f-]{36}\.csv$/);
    expect(key2).toMatch(/^statements\/acc-1\/[0-9a-f-]{36}\.csv$/);
    expect(key1).not.toBe(key2);
    expect(key1).not.toContain('secret-bank-statement');
  });

  it('stores, reads, and deletes objects in Cloudflare R2 / S3 mode via @aws-sdk/client-s3', async () => {
    const sendSpy = jest.spyOn(S3Client.prototype, 'send');
    sendSpy.mockImplementation(async (command: unknown) => {
      if (command instanceof PutObjectCommand) {
        return {};
      }
      if (command instanceof GetObjectCommand) {
        return {
          Body: {
            transformToByteArray: async () => Uint8Array.from(Buffer.from('csv,data\n1,2')),
          },
        };
      }
      if (command instanceof DeleteObjectCommand) {
        return {};
      }
      return {};
    });

    const service = new StorageService(createConfig({ 'storage.provider': 's3' }));
    expect(service.getProviderEnum()).toBe(StorageProvider.S3);

    const stored = await service.putObject({
      key: 'statements/acc-1/uuid-1.csv',
      body: Buffer.from('csv,data\n1,2'),
      contentType: 'text/csv',
    });
    expect(stored).toEqual({
      provider: StorageProvider.S3,
      key: 'statements/acc-1/uuid-1.csv',
    });

    const downloaded = await service.getObject({
      key: stored.key,
      provider: StorageProvider.S3,
    });
    expect(downloaded.toString('utf8')).toBe('csv,data\n1,2');

    const deleted = await service.deleteObjectQuietly({
      key: stored.key,
      provider: StorageProvider.S3,
    });
    expect(deleted).toBe(true);
    expect(sendSpy).toHaveBeenCalledTimes(3);
  });

  it('throws ServiceUnavailableException when R2 upload fails', async () => {
    jest
      .spyOn(S3Client.prototype, 'send')
      .mockImplementationOnce(async () => {
        throw new Error('R2 network timeout');
      });

    const service = new StorageService(createConfig({ 'storage.provider': 's3' }));
    await expect(
      service.putObject({
        key: 'statements/acc-1/uuid-fail.csv',
        body: Buffer.from('data'),
        contentType: 'text/csv',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('throws NotFoundException when R2 object is missing (NoSuchKey)', async () => {
    const noSuchKeyErr = Object.assign(new Error('The specified key does not exist.'), {
      name: 'NoSuchKey',
      $metadata: { httpStatusCode: 404 },
    });
    jest.spyOn(S3Client.prototype, 'send').mockImplementationOnce(async () => {
      throw noSuchKeyErr;
    });

    const service = new StorageService(createConfig({ 'storage.provider': 's3' }));
    await expect(
      service.getObject({
        key: 'statements/acc-1/missing.csv',
        provider: StorageProvider.S3,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('returns false without throwing when R2 orphan cleanup fails', async () => {
    jest
      .spyOn(S3Client.prototype, 'send')
      .mockImplementationOnce(async () => {
        throw new Error('Delete denied');
      });

    const service = new StorageService(createConfig({ 'storage.provider': 's3' }));
    const result = await service.deleteObjectQuietly({
      key: 'statements/acc-1/orphan.csv',
      provider: StorageProvider.S3,
    });
    expect(result).toBe(false);
  });

  it('prevents path traversal in local storage mode', async () => {
    const service = new StorageService(createConfig({ 'storage.provider': 'local' }));
    await expect(
      service.getObject({
        key: '../../etc/passwd',
        provider: StorageProvider.LOCAL,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects local storage or missing R2 credentials when NODE_ENV=production', () => {
    const origEnv = { ...process.env };
    try {
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = 'prod-access-secret-at-least-32-chars-long';
      process.env.JWT_REFRESH_SECRET = 'prod-refresh-secret-at-least-32-chars-long';
      process.env.STORAGE_PROVIDER = 'local';

      expect(() => configuration()).toThrow(/STORAGE_PROVIDER must be set to "s3" or "r2"/i);

      process.env.STORAGE_PROVIDER = 'r2';
      process.env.STORAGE_BUCKET = 'pesa-plan-private';
      process.env.STORAGE_ENDPOINT = '';
      process.env.STORAGE_ACCESS_KEY_ID = '';
      process.env.STORAGE_SECRET_ACCESS_KEY = '';

      expect(() => configuration()).toThrow(/STORAGE_BUCKET, STORAGE_ENDPOINT/i);
    } finally {
      process.env = origEnv;
    }
  });
});
