declare const __PESA_API_URL__: string | undefined;

export function getApiBaseUrl(): string {
  if (typeof __PESA_API_URL__ !== 'undefined' && __PESA_API_URL__) {
    return __PESA_API_URL__;
  }
  return '/api/v1';
}
