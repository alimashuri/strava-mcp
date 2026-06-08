import { CacheManager, CACHE_TTL, RateLimiter, DEFAULT_RATE_LIMITS } from './cache';
import { env } from 'cloudflare:workers';

interface DetailedAthlete {
  id: number;
  firstname: string;
  lastname: string;
  profile_medium: string;
  profile: string;
  city: string;
  state: string;
  country: string;
  sex: 'M' | 'F';
  summit: boolean;
  created_at: string;
  updated_at: string;
  follower_count: number;
  friend_count: number;
  measurement_preference: 'feet' | 'meters';
  ftp?: number;
  weight?: number;
  clubs: any[];
  bikes: any[];
  shoes: any[];
}

interface CreateActivityParams {
  name: string;
  sport_type: string;
  start_date_local: string;
  elapsed_time: number;
  type?: string;
  description?: string;
  distance?: number;
  trainer?: number;
  commute?: number;
}

interface ActivityZone {
  score: number;
  distribution_buckets: any[];
  type: string;
  resource_state: number;
  sensor_based: boolean;
}

interface ActivityStats {
  biggest_ride_distance: number;
  biggest_climb_elevation_gain: number;
  recent_ride_totals: any;
  recent_run_totals: any;
  recent_swim_totals: any;
  ytd_ride_totals: any;
  ytd_run_totals: any;
  ytd_swim_totals: any;
  all_ride_totals: any;
  all_run_totals: any;
  all_swim_totals: any;
}

interface StravaTokenResponse {
  access_token: string;
  refresh_token: string;
}

export class StravaClient {
  private baseUrl = 'https://www.strava.com/api/v3';
  private accessToken: string;
  private refreshToken: string;
  private userId: string;
  private cache: CacheManager | null;
  private rateLimiter: RateLimiter | null;

  constructor(accessToken: string, userId?: string, kv?: KVNamespace) {
    this.accessToken = accessToken;
    this.refreshToken = accessToken; // default to same value; will be set by getClient()
    this.userId = userId || '';
    this.cache = kv ? new CacheManager(kv, 300) : null;
    this.rateLimiter = kv ? new RateLimiter(kv, DEFAULT_RATE_LIMITS) : null;
  }

  setRefreshToken(refreshToken: string): void {
    this.refreshToken = refreshToken;
  }

  private async checkRateLimit(): Promise<void> {
    if (!this.rateLimiter) return;
    const result = await this.rateLimiter.check(this.userId);
    if (!result.allowed) {
      throw new Error(`Rate limit exceeded. Retry after ${result.retryAfter} seconds`);
    }
  }

  private async incrementRateLimit(): Promise<void> {
    if (!this.rateLimiter) return;
    await this.rateLimiter.increment(this.userId);
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    await this.checkRateLimit();

    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (response.status === 401) {
      const refreshed = await this.refreshTokenIfNeeded();
      if (!refreshed) {
        throw new Error('Failed to refresh access token');
      }
      return this.request(endpoint, options);
    }

    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get('Retry-After') || '60');
      throw new Error(`Strava API rate limit exceeded. Retry after ${retryAfter} seconds`);
    }

    if (!response.ok) {
      throw new Error(`Strava API error: ${response.status} ${response.statusText}`);
    }

    await this.incrementRateLimit();
    return response.json();
  }

  private async refreshTokenIfNeeded(): Promise<boolean> {
    try {
      const params = new URLSearchParams({
        client_id: env.STRAVA_CLIENT_ID,
        client_secret: env.STRAVA_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: this.refreshToken,
      });

      const response = await fetch('https://www.strava.com/api/v3/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });

      if (!response.ok) {
        console.log('[StravaClient] Token refresh failed:', response.status);
        return false;
      }

      const tokens = await response.json() as StravaTokenResponse;
      this.accessToken = tokens.access_token;
      this.refreshToken = tokens.refresh_token;
      return true;
    } catch (error) {
      console.log('[StravaClient] Token refresh error:', error);
      return false;
    }
  }

  private buildQueryString(params: Record<string, number | undefined>): string {
    const queryParams = new URLSearchParams();
    
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        queryParams.append(key, value.toString());
      }
    });

    const queryString = queryParams.toString();
    return queryString ? `?${queryString}` : '';
  }

  private buildCacheKey(endpoint: string, params?: Record<string, any>): string {
    if (!params) return endpoint;
    const sortedParams = Object.entries(params)
      .filter(([_, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('&');
    return sortedParams ? `${endpoint}?${sortedParams}` : endpoint;
  }

  private async cachedRequest<T>(
    prefix: string,
    endpoint: string,
    fetcher: () => Promise<T>,
    ttl: number,
    params?: Record<string, any>
  ): Promise<T> {
    if (!this.cache) {
      return fetcher();
    }
    const cacheKey = this.buildCacheKey(endpoint, params);
    return this.cache.getOrSet(prefix, this.userId, cacheKey, fetcher, ttl);
  }

  // Athletes
  async getLoggedInAthlete(): Promise<DetailedAthlete> {
    return this.cachedRequest('athlete', '/athlete', () => this.request('/athlete'), CACHE_TTL.athlete);
  }

  async updateLoggedInAthlete(weight: number): Promise<DetailedAthlete> {
    const result = await this.request('/athlete', {
      method: 'PUT',
      body: JSON.stringify({ weight }),
    });
    if (this.cache) await this.cache.delete('athlete', this.userId, '/athlete');
    return result;
  }

  async getAthleteKoms(id: number, params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('koms', `/athletes/${id}/koms`, () => this.request(`/athletes/${id}/koms${this.buildQueryString(params || {})}`), CACHE_TTL.koms, params);
  }

  // Activities
  async createActivity(params: CreateActivityParams): Promise<any> {
    const result = await this.request('/activities', { method: 'POST', body: JSON.stringify(params) });
    if (this.cache) await this.cache.delete('activities', this.userId, '/athlete/activities');
    return result;
  }

  async getActivity(id: number): Promise<any> {
    return this.cachedRequest('activity', `/activities/${id}`, () => this.request(`/activities/${id}`), CACHE_TTL.activity);
  }

  async listAthleteActivities(params?: { before?: number; after?: number; page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('activities', '/athlete/activities', () => this.request(`/athlete/activities${this.buildQueryString(params || {})}`), CACHE_TTL.activities, params);
  }

  async updateActivity(id: number, params: { name?: string; type?: string; sport_type?: string; description?: string; gear_id?: string; commute?: boolean; trainer?: boolean }): Promise<any> {
    const result = await this.request(`/activities/${id}`, { method: 'PUT', body: JSON.stringify(params) });
    if (this.cache) {
      await this.cache.delete('activity', this.userId, `/activities/${id}`);
      await this.cache.delete('activities', this.userId, '/athlete/activities');
    }
    return result;
  }

  async deleteActivity(id: number): Promise<void> {
    await this.request(`/activities/${id}`, { method: 'DELETE' });
    if (this.cache) {
      await this.cache.delete('activity', this.userId, `/activities/${id}`);
      await this.cache.delete('activities', this.userId, '/athlete/activities');
    }
  }

  async getActivityPhotos(id: number): Promise<any[]> {
    return this.cachedRequest('photos', `/activities/${id}/photos`, () => this.request(`/activities/${id}/photos`), CACHE_TTL.photos);
  }

  async getRelatedActivities(id: number): Promise<any[]> {
    return this.cachedRequest('activities', `/activities/${id}/related`, () => this.request(`/activities/${id}/related`), CACHE_TTL.activities);
  }

  // Clubs
  async getClub(id: number): Promise<any> {
    return this.cachedRequest('club', `/clubs/${id}`, () => this.request(`/clubs/${id}`), CACHE_TTL.club);
  }

  async listAthleteClubs(params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('clubs', '/athlete/clubs', () => {
      const queryParams = new URLSearchParams();
      if (params?.page) queryParams.append('page', params.page.toString());
      if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
      const queryString = queryParams.toString();
      return this.request(`/athlete/clubs${queryString ? `?${queryString}` : ''}`);
    }, CACHE_TTL.clubs, params);
  }

  async getClubAnnouncements(id: number): Promise<any[]> {
    return this.cachedRequest('announcements', `/clubs/${id}/announcements`, () => this.request(`/clubs/${id}/announcements`), CACHE_TTL.announcements);
  }

  async getClubAdmins(id: number): Promise<any[]> {
    return this.cachedRequest('admins', `/clubs/${id}/admins`, () => this.request(`/clubs/${id}/admins`), CACHE_TTL.admins);
  }

  // Routes
  async getRoute(id: number): Promise<any> {
    return this.cachedRequest('route', `/routes/${id}`, () => this.request(`/routes/${id}`), CACHE_TTL.route);
  }

  async listAthleteRoutes(params: { athleteId: string; page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('routes', `/athletes/${params.athleteId}/routes`, () => {
      const queryParams = new URLSearchParams();
      if (params?.page) queryParams.append('page', params.page.toString());
      if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
      const queryString = queryParams.toString();
      return this.request(`/athletes/${params.athleteId}/routes${queryString ? `?${queryString}` : ''}`);
    }, CACHE_TTL.routes, params);
  }

  async listClubActivities(clubId: number, params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('activities', `/clubs/${clubId}/activities`, () => {
      const queryParams = new URLSearchParams();
      if (params?.page) queryParams.append('page', params.page.toString());
      if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
      const queryString = queryParams.toString();
      return this.request(`/clubs/${clubId}/activities${queryString ? `?${queryString}` : ''}`);
    }, CACHE_TTL.activities, params);
  }

  async listClubMembers(clubId: number, params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('members', `/clubs/${clubId}/members`, () => {
      const queryParams = new URLSearchParams();
      if (params?.page) queryParams.append('page', params.page.toString());
      if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
      const queryString = queryParams.toString();
      return this.request(`/clubs/${clubId}/members${queryString ? `?${queryString}` : ''}`);
    }, CACHE_TTL.members, params);
  }

  async getRouteStreams(id: number): Promise<any> {
    return this.cachedRequest('streams', `/routes/${id}/streams`, () => this.request(`/routes/${id}/streams`), CACHE_TTL.streams);
  }

  async createRoute(params: { name: string; description?: string; type?: string; private?: boolean; timestamp?: number; segments?: number[] }): Promise<any> {
    return this.request('/routes', { method: 'POST', body: JSON.stringify(params) });
  }

  async exportRouteGPX(id: number): Promise<Blob> {
    await this.checkRateLimit();
    const response = await fetch(`${this.baseUrl}/routes/${id}/export_gpx`, { headers: { 'Authorization': `Bearer ${this.accessToken}` } });
    await this.incrementRateLimit();
    return response.blob();
  }

  async exportRouteTCX(id: number): Promise<Blob> {
    await this.checkRateLimit();
    const response = await fetch(`${this.baseUrl}/routes/${id}/export_tcx`, { headers: { 'Authorization': `Bearer ${this.accessToken}` } });
    await this.incrementRateLimit();
    return response.blob();
  }

  // Gears
  async getGear(id: string): Promise<any> {
    return this.cachedRequest('gear', `/gear/${id}`, () => this.request(`/gear/${id}`), CACHE_TTL.club);
  }

  // Segments
  async getSegment(id: number): Promise<any> {
    return this.cachedRequest('segment', `/segments/${id}`, () => this.request(`/segments/${id}`), CACHE_TTL.segment);
  }

  async getSegmentEffort(id: number): Promise<any> {
    return this.cachedRequest('segment_efforts', `/segment_efforts/${id}`, () => this.request(`/segment_efforts/${id}`), CACHE_TTL.segment);
  }

  async getSegmentEfforts(segmentId: number, params?: { start_date_local?: string; end_date_local?: string; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('segments', `/segments/${segmentId}/all_efforts`, () => {
      const queryParams = new URLSearchParams();
      if (params?.start_date_local) queryParams.append('start_date_local', params.start_date_local);
      if (params?.end_date_local) queryParams.append('end_date_local', params.end_date_local);
      if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
      const queryString = queryParams.toString();
      return this.request(`/segments/${segmentId}/all_efforts${queryString ? `?${queryString}` : ''}`);
    }, CACHE_TTL.segments, params);
  }

  async starSegment(segmentId: number, starred: boolean): Promise<any> {
    const result = await this.request(`/segments/${segmentId}/starred`, { method: 'PUT', body: JSON.stringify({ starred }) });
    if (this.cache) await this.cache.delete('starred', this.userId, '/segments/starred');
    return result;
  }

  async exploreSegments(params: { bounds: { sw_lat: number; sw_lng: number; ne_lat: number; ne_lng: number }; activity_type?: string; min_cat?: number; max_cat?: number }): Promise<any[]> {
    return this.cachedRequest('segments', '/segments/explore', () => {
      const queryParams = new URLSearchParams();
      queryParams.append('bounds', [params.bounds.sw_lat, params.bounds.sw_lng, params.bounds.ne_lat, params.bounds.ne_lng].join(','));
      if (params.activity_type) queryParams.append('activity_type', params.activity_type);
      if (params.min_cat) queryParams.append('min_cat', params.min_cat.toString());
      if (params.max_cat) queryParams.append('max_cat', params.max_cat.toString());
      return this.request(`/segments/explore?${queryParams.toString()}`);
    }, CACHE_TTL.segments, params);
  }

  async getStarredSegments(params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('starred', '/segments/starred', () => this.request(`/segments/starred${this.buildQueryString(params || {})}`), CACHE_TTL.starred, params);
  }

  async getSegmentLeaderboard(id: number, params?: { gender?: string; age_group?: string; weight_class?: string; following?: boolean; club_id?: number; date_range?: string; context_entries?: number; page?: number; per_page?: number }): Promise<any> {
    return this.cachedRequest('leaderboard', `/segments/${id}/leaderboard`, () => {
      const queryParams = new URLSearchParams();
      if (params?.gender) queryParams.append('gender', params.gender);
      if (params?.age_group) queryParams.append('age_group', params.age_group);
      if (params?.weight_class) queryParams.append('weight_class', params.weight_class);
      if (params?.following) queryParams.append('following', params.following.toString());
      if (params?.club_id) queryParams.append('club_id', params.club_id.toString());
      if (params?.date_range) queryParams.append('date_range', params.date_range);
      if (params?.context_entries) queryParams.append('context_entries', params.context_entries.toString());
      if (params?.page) queryParams.append('page', params.page.toString());
      if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
      return this.request(`/segments/${id}/leaderboard?${queryParams.toString()}`);
    }, CACHE_TTL.leaderboard, params);
  }

  // Activity Details
  async getActivityZones(id: number): Promise<ActivityZone[]> {
    return this.cachedRequest('zones', `/activities/${id}/zones`, () => this.request(`/activities/${id}/zones`), CACHE_TTL.zones);
  }

  async getActivityLaps(id: number): Promise<any[]> {
    return this.cachedRequest('laps', `/activities/${id}/laps`, () => this.request(`/activities/${id}/laps`), CACHE_TTL.laps);
  }

  async getActivityKudoers(id: number, params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('kudos', `/activities/${id}/kudos`, () => this.request(`/activities/${id}/kudos${this.buildQueryString(params || {})}`), CACHE_TTL.kudos, params);
  }

  async getActivityComments(id: number, params?: { page?: number; per_page?: number }): Promise<any[]> {
    return this.cachedRequest('comments', `/activities/${id}/comments`, () => this.request(`/activities/${id}/comments${this.buildQueryString(params || {})}`), CACHE_TTL.comments, params);
  }

  // Athletes
  async getAthleteStats(id: number): Promise<ActivityStats> {
    return this.cachedRequest('stats', `/athletes/${id}/stats`, () => this.request(`/athletes/${id}/stats`), CACHE_TTL.stats);
  }

  async getAthleteZones(): Promise<any> {
    return this.cachedRequest('zones', '/athlete/zones', () => this.request('/athlete/zones'), CACHE_TTL.zones);
  }

  // Uploads
  async createUpload(params: { file: Blob; name?: string; description?: string; trainer?: boolean; commute?: boolean; data_type?: string; external_id?: string }): Promise<any> {
    await this.checkRateLimit();
    const formData = new FormData();
    formData.append('file', params.file);
    if (params.name) formData.append('name', params.name);
    if (params.description) formData.append('description', params.description);
    if (params.trainer) formData.append('trainer', params.trainer.toString());
    if (params.commute) formData.append('commute', params.commute.toString());
    if (params.data_type) formData.append('data_type', params.data_type);
    if (params.external_id) formData.append('external_id', params.external_id);

    const response = await fetch(`${this.baseUrl}/uploads`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.accessToken}` },
      body: formData,
    });

    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get('Retry-After') || '60');
      throw new Error(`Strava API rate limit exceeded. Retry after ${retryAfter} seconds`);
    }

    if (!response.ok) {
      throw new Error(`Strava API error: ${response.status} ${response.statusText}`);
    }

    await this.incrementRateLimit();
    return response.json();
  }

  async getUploadStatus(uploadId: number): Promise<any> {
    return this.cachedRequest('upload', `/uploads/${uploadId}`, () => this.request(`/uploads/${uploadId}`), CACHE_TTL.upload);
  }

  // Streams
  async getActivityStreams(id: number, keys: string[]): Promise<any> {
    return this.cachedRequest('streams', `/activities/${id}/streams`, () => this.request(`/activities/${id}/streams?keys=${keys.join(',')}`), CACHE_TTL.streams, { keys: keys.join(',') });
  }

  async getSegmentStreams(id: number, keys: string[]): Promise<any> {
    return this.cachedRequest('streams', `/segments/${id}/streams`, () => this.request(`/segments/${id}/streams?keys=${keys.join(',')}`), CACHE_TTL.streams, { keys: keys.join(',') });
  }

  async getSegmentEffortStreams(id: number, keys: string[]): Promise<any> {
    return this.cachedRequest('streams', `/segment_efforts/${id}/streams`, () => this.request(`/segment_efforts/${id}/streams?keys=${keys.join(',')}`), CACHE_TTL.streams, { keys: keys.join(',') });
  }
}
