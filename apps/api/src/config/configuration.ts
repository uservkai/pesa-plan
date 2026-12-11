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
  };
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
  };
  emailVerification: {
    otpTtlMinutes: number;
    resendCooldownSeconds: number;
    maxAttempts: number;
  };
  auth: {
    allowDevDemoBypass: boolean;
    devDemoEmails: string[];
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
      provider: process.env.STORAGE_PROVIDER === 's3' ? 's3' : 'local',
      localDir: process.env.STORAGE_LOCAL_DIR ?? './storage/private',
      maxFileSizeBytes: Number.parseInt(process.env.STORAGE_MAX_FILE_SIZE_BYTES ?? '10485760', 10),
      bucket: process.env.STORAGE_BUCKET ?? 'pesa-plan-documents',
      region: process.env.STORAGE_REGION ?? 'af-south-1',
    },
    smtp: {
      host: process.env.SMTP_HOST?.trim() ?? '',
      port: Number.parseInt(process.env.SMTP_PORT ?? '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      user: process.env.SMTP_USER?.trim() ?? '',
      pass: process.env.SMTP_PASS ?? '',
      from: process.env.SMTP_FROM?.trim() || 'no-reply@pesa-plan.local',
    },
    emailVerification: {
      otpTtlMinutes: Number.parseInt(process.env.EMAIL_VERIFICATION_TTL_MINUTES ?? '15', 10),
      resendCooldownSeconds: Number.parseInt(
        process.env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS ?? '60',
        10,
      ),
      maxAttempts: Number.parseInt(process.env.EMAIL_VERIFICATION_MAX_ATTEMPTS ?? '5', 10),
    },
    auth: {
      // Development/test demo bypass is NEVER permitted in production.
      allowDevDemoBypass:
        nodeEnv !== 'production' && process.env.ALLOW_DEV_DEMO_BYPASS === 'true',
      devDemoEmails:
        nodeEnv !== 'production'
          ? (process.env.DEV_DEMO_EMAILS ?? '')
              .split(',')
              .map((e) => e.trim().toLowerCase())
              .filter(Boolean)
          : [],
    },
  };
};
