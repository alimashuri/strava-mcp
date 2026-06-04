export interface CacheOptions {
  ttl: number; // Time to live in seconds
  prefix?: string;
}

export interface RateLimitOptions {
  perMinute: number;
  perHour: number;
  perDay: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfter?: number;
}

export class CacheManager {
  private kv: KVNamespace;
  private defaultTtl: number;

  constructor(kv: KVNamespace, defaultTtl: number = 300) {
    this.kv = kv;
    this.defaultTtl = defaultTtl;
  }

  private buildKey(prefix: string, userId: string, endpoint: string): string {
    return `${prefix}:${userId}:${endpoint}`;
  }

  async get<T>(prefix: string, userId: string, endpoint: string): Promise<T | null> {
    const key = this.buildKey(prefix, userId, endpoint);
    const cached = await this.kv.get(key, 'json');
    return cached as T | null;
  }

  async set<T>(prefix: string, userId: string, endpoint: string, data: T, ttl?: number): Promise<void> {
    const key = this.buildKey(prefix, userId, endpoint);
    await this.kv.put(key, JSON.stringify(data), {
      expirationTtl: ttl || this.defaultTtl
    });
  }

  async delete(prefix: string, userId: string, endpoint: string): Promise<void> {
    const key = this.buildKey(prefix, userId, endpoint);
    await this.kv.delete(key);
  }

  async getOrSet<T>(
    prefix: string,
    userId: string,
    endpoint: string,
    fetcher: () => Promise<T>,
    ttl?: number
  ): Promise<T> {
    const cached = await this.get<T>(prefix, userId, endpoint);
    if (cached !== null) {
      return cached;
    }

    const data = await fetcher();
    await this.set(prefix, userId, endpoint, data, ttl);
    return data;
  }
}

export class RateLimiter {
  private kv: KVNamespace;
  private limits: RateLimitOptions;

  constructor(kv: KVNamespace, limits: RateLimitOptions) {
    this.kv = kv;
    this.limits = limits;
  }

  private getMinuteKey(userId: string): string {
    const now = Math.floor(Date.now() / 60000);
    return `ratelimit:${userId}:minute:${now}`;
  }

  private getHourKey(userId: string): string {
    const now = Math.floor(Date.now() / 3600000);
    return `ratelimit:${userId}:hour:${now}`;
  }

  private getDayKey(userId: string): string {
    const now = Math.floor(Date.now() / 86400000);
    return `ratelimit:${userId}:day:${now}`;
  }

  async check(userId: string): Promise<RateLimitResult> {
    const minuteKey = this.getMinuteKey(userId);
    const hourKey = this.getHourKey(userId);
    const dayKey = this.getDayKey(userId);

    const [minuteCount, hourCount, dayCount] = await Promise.all([
      this.kv.get(minuteKey, 'json').then(v => (v as number) || 0),
      this.kv.get(hourKey, 'json').then(v => (v as number) || 0),
      this.kv.get(dayKey, 'json').then(v => (v as number) || 0),
    ]);

    if (minuteCount >= this.limits.perMinute) {
      return {
        allowed: false,
        remaining: 0,
        retryAfter: 60 - (Math.floor(Date.now() / 1000) % 60)
      };
    }

    if (hourCount >= this.limits.perHour) {
      return {
        allowed: false,
        remaining: 0,
        retryAfter: 3600 - (Math.floor(Date.now() / 1000) % 3600)
      };
    }

    if (dayCount >= this.limits.perDay) {
      return {
        allowed: false,
        remaining: 0,
        retryAfter: 86400 - (Math.floor(Date.now() / 1000) % 86400)
      };
    }

    return {
      allowed: true,
      remaining: Math.min(
        this.limits.perMinute - minuteCount,
        this.limits.perHour - hourCount,
        this.limits.perDay - dayCount
      )
    };
  }

  async increment(userId: string): Promise<void> {
    const minuteKey = this.getMinuteKey(userId);
    const hourKey = this.getHourKey(userId);
    const dayKey = this.getDayKey(userId);

    await Promise.all([
      this.incrementKey(minuteKey, 60),
      this.incrementKey(hourKey, 3600),
      this.incrementKey(dayKey, 86400),
    ]);
  }

  private async incrementKey(key: string, ttl: number): Promise<void> {
    const current = (await this.kv.get(key, 'json') as number) || 0;
    await this.kv.put(key, JSON.stringify(current + 1), {
      expirationTtl: ttl
    });
  }
}

export const CACHE_TTL = {
  athlete: 3600,
  activities: 300,
  activity: 600,
  clubs: 3600,
  club: 1800,
  routes: 1800,
  route: 900,
  segments: 600,
  segment: 300,
  stats: 1800,
  zones: 3600,
  streams: 600,
  photos: 1800,
  kudos: 300,
  comments: 300,
  laps: 600,
  koms: 600,
  leaderboard: 300,
  starred: 600,
  announcements: 1800,
  admins: 3600,
  members: 1800,
  upload: 0,
} as const;

export const DEFAULT_RATE_LIMITS: RateLimitOptions = {
  perMinute: 20,
  perHour: 200,
  perDay: 2000,
};
