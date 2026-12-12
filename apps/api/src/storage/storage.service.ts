import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageProvider } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { MonitoringService } from '../monitoring/monitoring.service';

const ALLOWED_STATEMENT_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls']);

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly provider: 'local' | 's3';
  private readonly localDir: string;
  private readonly bucket: string;
  private readonly region: string;
  private readonly endpoint: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private s3Client: S3Client | null = null;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly monitoringService?: MonitoringService,
  ) {
    this.provider = this.configService.get<'local' | 's3'>('storage.provider', 'local');
    this.localDir = this.configService.get<string>('storage.localDir', './storage/private');
    this.bucket = this.configService.get<string>('storage.bucket', 'pesa-plan-documents');
    this.region = this.configService.get<string>('storage.region', 'auto');
    this.endpoint = this.configService.get<string>('storage.endpoint', '');
    this.accessKeyId = this.configService.get<string>('storage.accessKeyId', '');
    this.secretAccessKey = this.configService.get<string>('storage.secretAccessKey', '');
  }

  getProviderEnum(): StorageProvider {
    return this.provider === 's3' ? StorageProvider.S3 : StorageProvider.LOCAL;
  }

  getConfigurationStatus(): { provider: 'local' | 's3'; configured: boolean } {
    if (this.provider === 's3') {
      const configured = Boolean(
        this.bucket && this.endpoint && this.accessKeyId && this.secretAccessKey,
      );
      return { provider: 's3', configured };
    }
    return { provider: 'local', configured: Boolean(this.localDir) };
  }

  generateStatementKey(accountId: string, originalName: string): string {
    const ext = path.extname(originalName).toLowerCase();
    const safeExt = ALLOWED_STATEMENT_EXTENSIONS.has(ext) ? ext : '.dat';
    return `statements/${accountId}/${randomUUID()}${safeExt}`;
  }

  async putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<{ provider: StorageProvider; key: string }> {
    const providerEnum = this.getProviderEnum();

    if (providerEnum === StorageProvider.S3) {
      const client = this.getS3Client();
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: this.bucket,
            Key: params.key,
            Body: params.body,
            ContentType: params.contentType,
          }),
        );
        return { provider: StorageProvider.S3, key: params.key };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          JSON.stringify({
            event: 'STORAGE_PUT_FAILED',
            provider: 's3',
            key: params.key,
            error: message,
          }),
        );
        this.monitoringService?.reportError({
          event: 'STORAGE_OPERATION_FAILED',
          severity: 'error',
          message: `R2/S3 putObject failed: ${message}`,
          context: { operation: 'putObject', provider: 's3', key: params.key },
        });
        throw new ServiceUnavailableException(
          'Failed to store statement file in private object storage.',
        );
      }
    }

    const fullPath = this.resolveSafeLocalPath(params.key);
    try {
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, params.body);
      return { provider: StorageProvider.LOCAL, key: params.key };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        JSON.stringify({
          event: 'STORAGE_PUT_FAILED',
          provider: 'local',
          key: params.key,
          error: message,
        }),
      );
      throw new ServiceUnavailableException('Failed to store statement file in local storage.');
    }
  }

  async getObject(params: { key: string; provider?: StorageProvider }): Promise<Buffer> {
    const targetProvider = params.provider ?? this.getProviderEnum();

    if (targetProvider === StorageProvider.S3) {
      const client = this.getS3Client();
      try {
        const response = await client.send(
          new GetObjectCommand({
            Bucket: this.bucket,
            Key: params.key,
          }),
        );
        if (!response.Body) {
          throw new NotFoundException('Stored statement file could not be located.');
        }
        const bytes = await response.Body.transformToByteArray();
        return Buffer.from(bytes);
      } catch (error) {
        if (error instanceof NotFoundException) {
          throw error;
        }
        const errObj = error as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (errObj?.name === 'NoSuchKey' || errObj?.$metadata?.httpStatusCode === 404) {
          this.logger.warn(
            JSON.stringify({
              event: 'STORAGE_GET_NOT_FOUND',
              provider: 's3',
              key: params.key,
            }),
          );
          throw new NotFoundException('Stored statement file could not be located.');
        }
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          JSON.stringify({
            event: 'STORAGE_GET_FAILED',
            provider: 's3',
            key: params.key,
            error: message,
          }),
        );
        this.monitoringService?.reportError({
          event: 'STORAGE_OPERATION_FAILED',
          severity: 'error',
          message: `R2/S3 getObject failed: ${message}`,
          context: { operation: 'getObject', provider: 's3', key: params.key },
        });
        throw new ServiceUnavailableException(
          'Unable to retrieve statement file from private object storage.',
        );
      }
    }

    const fullPath = this.resolveSafeLocalPath(params.key);
    try {
      return await fs.readFile(fullPath);
    } catch {
      this.logger.warn(
        JSON.stringify({
          event: 'STORAGE_GET_NOT_FOUND',
          provider: 'local',
          key: params.key,
        }),
      );
      throw new NotFoundException('Stored statement file could not be located.');
    }
  }

  async deleteObjectQuietly(params: { key: string; provider?: StorageProvider }): Promise<boolean> {
    const targetProvider = params.provider ?? this.getProviderEnum();

    if (targetProvider === StorageProvider.S3) {
      try {
        const client = this.getS3Client();
        await client.send(
          new DeleteObjectCommand({
            Bucket: this.bucket,
            Key: params.key,
          }),
        );
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          JSON.stringify({
            event: 'STORAGE_ORPHAN_CLEANUP_FAILED',
            provider: 's3',
            key: params.key,
            error: message,
          }),
        );
        this.monitoringService?.reportError({
          event: 'STORAGE_OPERATION_FAILED',
          severity: 'error',
          message: `R2/S3 orphan cleanup failed: ${message}`,
          context: { operation: 'deleteObject', provider: 's3', key: params.key },
        });
        return false;
      }
    }

    try {
      const fullPath = this.resolveSafeLocalPath(params.key);
      await fs.unlink(fullPath);
      return true;
    } catch (error) {
      const errObj = error as { code?: string };
      if (errObj?.code === 'ENOENT') {
        return true;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        JSON.stringify({
          event: 'STORAGE_ORPHAN_CLEANUP_FAILED',
          provider: 'local',
          key: params.key,
          error: message,
        }),
      );
      return false;
    }
  }

  private resolveSafeLocalPath(storageKey: string): string {
    const baseDir = path.resolve(this.localDir);
    const fullPath = path.resolve(baseDir, storageKey);
    const relative = path.relative(baseDir, fullPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new NotFoundException('Invalid storage key.');
    }
    return fullPath;
  }

  private getS3Client(): S3Client {
    if (this.s3Client) {
      return this.s3Client;
    }
    if (!this.bucket || !this.endpoint || !this.accessKeyId || !this.secretAccessKey) {
      throw new ServiceUnavailableException('Private object storage is not configured.');
    }
    this.s3Client = new S3Client({
      region: this.region || 'auto',
      endpoint: this.endpoint,
      credentials: {
        accessKeyId: this.accessKeyId,
        secretAccessKey: this.secretAccessKey,
      },
      forcePathStyle: true,
    });
    return this.s3Client;
  }
}
