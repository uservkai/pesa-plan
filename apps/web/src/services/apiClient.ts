import { getApiBaseUrl } from '../config/env';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  database: 'connected' | 'disconnected';
  defaultCurrency: string;
  timezone: string;
  timestamp: string;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const baseUrl = getApiBaseUrl().replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'include',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }

  return (await response.json()) as HealthResponse;
}
