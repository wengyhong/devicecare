export function isRetryableHttpStatus(status: number): boolean {
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new RangeError('HTTP status must be an integer between 100 and 599');
  }

  return status === 408 || status === 429 || status >= 500;
}
