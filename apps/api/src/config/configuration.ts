export interface AppConfiguration {
  nodeEnv: string;
  port: number;
  timezone: string;
  defaultCurrency: string;
  corsOrigins: string[];
  databaseUrl: string;
  storage: {
    provider: 'local' | 's3';
    localDir: string;
    maxFileSizeBytes: number;
    bucket: string;
    region: string;
  };
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    from: string;
  };
}

export default (): AppConfiguration => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number.parseInt(process.env.API_PORT ?? '3000', 10),
  timezone: process.env.APP_TIMEZONE ?? 'Africa/Nairobi',
  defaultCurrency: process.env.DEFAULT_CURRENCY ?? 'KES',
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  databaseUrl: process.env.DATABASE_URL ?? '',
  storage: {
    provider: process.env.STORAGE_PROVIDER === 's3' ? 's3' : 'local',
    localDir: process.env.STORAGE_LOCAL_DIR ?? './storage/private',
    maxFileSizeBytes: Number.parseInt(process.env.STORAGE_MAX_FILE_SIZE_BYTES ?? '10485760', 10),
    bucket: process.env.STORAGE_BUCKET ?? 'pesa-plan-documents',
    region: process.env.STORAGE_REGION ?? 'af-south-1',
  },
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number.parseInt(process.env.SMTP_PORT ?? '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    from: process.env.SMTP_FROM ?? 'no-reply@pesa-plan.local',
  },
});
