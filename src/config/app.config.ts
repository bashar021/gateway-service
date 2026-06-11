import { registerAs } from '@nestjs/config';

const DEFAULT_PORT = 5000;
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface AppConfig {
  nodeEnv: string;
  port: number;
  globalPrefix: string;
  corsOrigins: string[] | true;
  aiServiceBaseUrl: string;
  aiServiceTimeoutMs: number;
  maxImageBytes: number;
}

export default registerAs(
  'app',
  (): AppConfig => ({
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: toNumber(process.env.PORT, DEFAULT_PORT),
    globalPrefix: process.env.GLOBAL_PREFIX ?? 'api/v1',
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS),
    aiServiceBaseUrl: trimTrailingSlash(
      process.env.AI_SERVICE_BASE_URL ?? 'http://127.0.0.1:4000',
    ),
    aiServiceTimeoutMs: toNumber(
      process.env.AI_SERVICE_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
    ),
    maxImageBytes: toNumber(process.env.MAX_IMAGE_BYTES, DEFAULT_MAX_IMAGE_BYTES),
  }),
);

function toNumber(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseCorsOrigins(value: string | undefined): string[] | true {
  if (!value || value === '*') {
    return true;
  }

  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}
