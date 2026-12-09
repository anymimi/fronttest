export interface FreeTierLimits {
  /** Maximum number of projects allowed per tenant during the free tier. */
  maxProjectsPerTenant: number;
  /** Maximum byte size of a single HTML extension capture import payload. */
  maxImportPayloadBytes: number;
  /** Maximum API requests per key within `rateLimitWindowMs`. */
  rateLimitMaxRequests: number;
  /** Rate limiter window duration in milliseconds. */
  rateLimitWindowMs: number;
}

export const DEFAULT_FREE_TIER_LIMITS: FreeTierLimits = {
  maxProjectsPerTenant: 5,
  maxImportPayloadBytes: 512 * 1024, // 512 KiB
  rateLimitMaxRequests: 60,
  rateLimitWindowMs: 60_000,
};

export type FreeTierErrorCode =
  | "PROJECT_LIMIT_EXCEEDED"
  | "IMPORT_PAYLOAD_TOO_LARGE"
  | "RATE_LIMIT_EXCEEDED";

export class FreeTierLimitError extends Error {
  readonly statusCode: 403 | 413 | 429;
  readonly code: FreeTierErrorCode;
  readonly retryAfterSec?: number;

  constructor(
    code: FreeTierErrorCode,
    statusCode: 403 | 413 | 429,
    message: string,
    retryAfterSec?: number,
  ) {
    super(message);
    this.name = "FreeTierLimitError";
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfterSec = retryAfterSec;
  }
}

export function assertProjectQuota(
  currentProjectCount: number,
  limits: Pick<FreeTierLimits, "maxProjectsPerTenant"> = DEFAULT_FREE_TIER_LIMITS,
): void {
  if (currentProjectCount >= limits.maxProjectsPerTenant) {
    throw new FreeTierLimitError(
      "PROJECT_LIMIT_EXCEEDED",
      403,
      `Free tier project limit reached (${limits.maxProjectsPerTenant} projects per tenant).`,
    );
  }
}

export function getPayloadByteLength(payload: string | Buffer): number {
  return Buffer.isBuffer(payload)
    ? payload.byteLength
    : Buffer.byteLength(payload, "utf8");
}

export function assertImportPayloadSize(
  payload: string | Buffer,
  limits: Pick<FreeTierLimits, "maxImportPayloadBytes"> = DEFAULT_FREE_TIER_LIMITS,
): number {
  const bytes = getPayloadByteLength(payload);
  if (bytes > limits.maxImportPayloadBytes) {
    throw new FreeTierLimitError(
      "IMPORT_PAYLOAD_TOO_LARGE",
      413,
      `HTML capture import payload (${bytes} bytes) exceeds free tier limit of ${limits.maxImportPayloadBytes} bytes.`,
    );
  }
  return bytes;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
}

export class SlidingWindowRateLimiter {
  private readonly timestampsByKey = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options?: {
    maxRequests?: number;
    windowMs?: number;
    now?: () => number;
  }) {
    this.maxRequests =
      options?.maxRequests ?? DEFAULT_FREE_TIER_LIMITS.rateLimitMaxRequests;
    this.windowMs =
      options?.windowMs ?? DEFAULT_FREE_TIER_LIMITS.rateLimitWindowMs;
    this.now = options?.now ?? (() => Date.now());
  }

  check(key: string): RateLimitResult {
    const current = this.now();
    const cutoff = current - this.windowMs;
    const existing = this.timestampsByKey.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? current;
      const resetAt = oldest + this.windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - current) / 1000));
      this.timestampsByKey.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfterSec,
      };
    }

    active.push(current);
    this.timestampsByKey.set(key, active);
    const oldest = active[0] ?? current;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      resetAt: oldest + this.windowMs,
      retryAfterSec: 0,
    };
  }

  consume(key: string): RateLimitResult {
    const result = this.check(key);
    if (!result.allowed) {
      throw new FreeTierLimitError(
        "RATE_LIMIT_EXCEEDED",
        429,
        `API rate limit exceeded (${this.maxRequests} requests per ${this.windowMs}ms).`,
        result.retryAfterSec,
      );
    }
    return result;
  }

  reset(key?: string): void {
    if (key) {
      this.timestampsByKey.delete(key);
    } else {
      this.timestampsByKey.clear();
    }
  }
}
