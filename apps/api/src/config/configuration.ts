export interface AppConfiguration {
  nodeEnv: string;
  port: number;
  timezone: string;
  defaultCurrency: string;
  corsOrigins: string[];
  databaseUrl: string;
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessExpiresIn: string;
    refreshExpiresIn: string;
  };
  storage: {
    provider: 'local' | 's3';
    localDir: string;
    maxFileSizeBytes: number;
    bucket: string;
    region: string;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
  };
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    from: string;
  };
  monitoring: {
    alertWebhookUrl: string;
  };
}

export default (): AppConfiguration => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const accessSecret =
    process.env.JWT_SECRET ??
    (nodeEnv === 'production' ? '' : 'pesa-plan-dev-access-secret-min-32-chars');
  const refreshSecret =
    process.env.JWT_REFRESH_SECRET ??
    (nodeEnv === 'production' ? '' : 'pesa-plan-dev-refresh-secret-min-32-chars');

  if (nodeEnv === 'production' && (!accessSecret || !refreshSecret)) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be configured in production.');
  }

  const rawStorageProvider = (process.env.STORAGE_PROVIDER ?? '').trim().toLowerCase();
  const storageProvider: 'local' | 's3' =
    rawStorageProvider === 's3' || rawStorageProvider === 'r2' ? 's3' : 'local';
  const storageBucket = (process.env.STORAGE_BUCKET ?? 'pesa-plan-documents').trim();
  const storageRegion = (process.env.STORAGE_REGION ?? 'auto').trim();
  const storageEndpoint = (process.env.STORAGE_ENDPOINT ?? '').trim();
  const storageAccessKeyId = (process.env.STORAGE_ACCESS_KEY_ID ?? '').trim();
  const storageSecretAccessKey = (process.env.STORAGE_SECRET_ACCESS_KEY ?? '').trim();

  if (nodeEnv === 'production' && storageProvider !== 's3') {
    throw new Error(
      'STORAGE_PROVIDER must be set to "s3" or "r2" in production; local filesystem storage is not permitted.',
    );
  }

  if (
    storageProvider === 's3' &&
    (!storageBucket || !storageEndpoint || !storageAccessKeyId || !storageSecretAccessKey)
  ) {
    throw new Error(
      'STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_ACCESS_KEY_ID, and STORAGE_SECRET_ACCESS_KEY must be configured when STORAGE_PROVIDER is s3/r2.',
    );
  }

  return {
    nodeEnv,
    port: Number.parseInt(
      process.env.PORT ?? process.env.API_PORT ?? '3000',
      10,
    ),
    timezone: process.env.APP_TIMEZONE ?? 'Africa/Nairobi',
    defaultCurrency: process.env.DEFAULT_CURRENCY ?? 'KES',
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    databaseUrl: process.env.DATABASE_URL ?? '',
    jwt: {
      accessSecret,
      refreshSecret,
      accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
      refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
    },
    storage: {
      provider: storageProvider,
      localDir: process.env.STORAGE_LOCAL_DIR ?? './storage/private',
      maxFileSizeBytes: Number.parseInt(process.env.STORAGE_MAX_FILE_SIZE_BYTES ?? '10485760', 10),
      bucket: storageBucket,
      region: storageRegion,
      endpoint: storageEndpoint,
      accessKeyId: storageAccessKeyId,
      secretAccessKey: storageSecretAccessKey,
    },
    smtp: {
      host: process.env.SMTP_HOST ?? '',
      port: Number.parseInt(process.env.SMTP_PORT ?? '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      from: process.env.SMTP_FROM ?? 'no-reply@pesa-plan.local',
    },
    monitoring: {
      alertWebhookUrl: (process.env.ALERT_WEBHOOK_URL ?? '').trim(),
    },
  };
};
