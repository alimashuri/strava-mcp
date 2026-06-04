import { CacheManager, CACHE_TTL, RateLimiter, DEFAULT_RATE_LIMITS } from './cache';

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

export class StravaClient {
  private baseUrl = 'https://www.strava.com/api/v3';
  private accessToken: string;
  private userId: string;
  private cache: CacheManager;
  private rateLimiter: RateLimiter;

  constructor(accessToken: string, userId: string, kv: KVNamespace) {
    this.accessToken = accessToken;
    this.userId = userId;
    this.cache = new CacheManager(kv, 300);
    this.rateLimiter = new RateLimiter(kv, DEFAULT_RATE_LIMITS);
  }

  private async checkRateLimit(): Promise<void> {
    const result = await this.rateLimiter.check(this.userId);
    if (!result.allowed) {
      throw new Error(`Rate limit exceeded. Retry after ${result.retryAfter} seconds`);
    }
  }

  private async incrementRateLimit(): Promise<void> {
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

  // Athletes
  async getLoggedInAthlete(): Promise<DetailedAthlete> {
    const cacheKey = this.buildCacheKey('/athlete');
    return this.cache.getOrSet(
      'athlete',
      this.userId,
      cacheKey,
      () => this.request<DetailedAthlete>('/athlete'),
      CACHE_TTL.athlete
    );
  }

  async updateLoggedInAthlete(weight: number): Promise<DetailedAthlete> {
    const result = await this.request('/athlete', {
      method: 'PUT',
      body: JSON.stringify({ weight }),
    });
    await this.cache.delete('athlete', this.userId, '/athlete');
    return result;
  }

  async getAthleteKoms(id: number, params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/athletes/${id}/koms`, params);
    return this.cache.getOrSet(
      'koms',
      this.userId,
      cacheKey,
      () => this.request(`/athletes/${id}/koms${this.buildQueryString(params || {})}`),
      CACHE_TTL.koms
    );
  }

  // Activities
  async createActivity(params: CreateActivityParams): Promise<any> {
    const result = await this.request('/activities', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    await this.cache.delete('activities', this.userId, '/athlete/activities');
    return result;
  }

  async getActivity(id: number): Promise<any> {
    const cacheKey = this.buildCacheKey(`/activities/${id}`);
    return this.cache.getOrSet(
      'activity',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}`),
      CACHE_TTL.activity
    );
  }

  async listAthleteActivities(params?: {
    before?: number;
    after?: number;
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey('/athlete/activities', params);
    return this.cache.getOrSet(
      'activities',
      this.userId,
      cacheKey,
      () => this.request(`/athlete/activities${this.buildQueryString(params || {})}`),
      CACHE_TTL.activities
    );
  }

  async updateActivity(id: number, params: {
    name?: string;
    type?: string;
    sport_type?: string;
    description?: string;
    gear_id?: string;
    commute?: boolean;
    trainer?: boolean;
  }): Promise<any> {
    const result = await this.request(`/activities/${id}`, {
      method: 'PUT',
      body: JSON.stringify(params),
    });
    await this.cache.delete('activity', this.userId, `/activities/${id}`);
    await this.cache.delete('activities', this.userId, '/athlete/activities');
    return result;
  }

  async deleteActivity(id: number): Promise<void> {
    await this.request(`/activities/${id}`, {
      method: 'DELETE',
    });
    await this.cache.delete('activity', this.userId, `/activities/${id}`);
    await this.cache.delete('activities', this.userId, '/athlete/activities');
  }

  async getActivityPhotos(id: number): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/photos`);
    return this.cache.getOrSet(
      'photos',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/photos`),
      CACHE_TTL.photos
    );
  }

  async getRelatedActivities(id: number): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/related`);
    return this.cache.getOrSet(
      'activities',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/related`),
      CACHE_TTL.activities
    );
  }

  // Clubs
  async getClub(id: number): Promise<any> {
    const cacheKey = this.buildCacheKey(`/clubs/${id}`);
    return this.cache.getOrSet(
      'club',
      this.userId,
      cacheKey,
      () => this.request(`/clubs/${id}`),
      CACHE_TTL.club
    );
  }

  async listAthleteClubs(params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey('/athlete/clubs', params);
    return this.cache.getOrSet(
      'clubs',
      this.userId,
      cacheKey,
      () => {
        const queryParams = new URLSearchParams();
        if (params?.page) queryParams.append('page', params.page.toString());
        if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
        const queryString = queryParams.toString();
        return this.request(`/athlete/clubs${queryString ? `?${queryString}` : ''}`);
      },
      CACHE_TTL.clubs
    );
  }

  async getClubAnnouncements(id: number): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/clubs/${id}/announcements`);
    return this.cache.getOrSet(
      'announcements',
      this.userId,
      cacheKey,
      () => this.request(`/clubs/${id}/announcements`),
      CACHE_TTL.announcements
    );
  }

  async getClubAdmins(id: number): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/clubs/${id}/admins`);
    return this.cache.getOrSet(
      'admins',
      this.userId,
      cacheKey,
      () => this.request(`/clubs/${id}/admins`),
      CACHE_TTL.admins
    );
  }

  // Routes
  async getRoute(id: number): Promise<any> {
    const cacheKey = this.buildCacheKey(`/routes/${id}`);
    return this.cache.getOrSet(
      'route',
      this.userId,
      cacheKey,
      () => this.request(`/routes/${id}`),
      CACHE_TTL.route
    );
  }

  async listAthleteRoutes(params: {
    athleteId: string;
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/athletes/${params.athleteId}/routes`, params);
    return this.cache.getOrSet(
      'routes',
      this.userId,
      cacheKey,
      () => {
        const queryParams = new URLSearchParams();
        if (params?.page) queryParams.append('page', params.page.toString());
        if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
        const queryString = queryParams.toString();
        return this.request(`/athletes/${params.athleteId}/routes${queryString ? `?${queryString}` : ''}`);
      },
      CACHE_TTL.routes
    );
  }

  async listClubActivities(clubId: number, params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/clubs/${clubId}/activities`, params);
    return this.cache.getOrSet(
      'activities',
      this.userId,
      cacheKey,
      () => {
        const queryParams = new URLSearchParams();
        if (params?.page) queryParams.append('page', params.page.toString());
        if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
        const queryString = queryParams.toString();
        return this.request(`/clubs/${clubId}/activities${queryString ? `?${queryString}` : ''}`);
      },
      CACHE_TTL.activities
    );
  }

  async listClubMembers(clubId: number, params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/clubs/${clubId}/members`, params);
    return this.cache.getOrSet(
      'members',
      this.userId,
      cacheKey,
      () => {
        const queryParams = new URLSearchParams();
        if (params?.page) queryParams.append('page', params.page.toString());
        if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
        const queryString = queryParams.toString();
        return this.request(`/clubs/${clubId}/members${queryString ? `?${queryString}` : ''}`);
      },
      CACHE_TTL.members
    );
  }

  async getRouteStreams(id: number): Promise<any> {
    const cacheKey = this.buildCacheKey(`/routes/${id}/streams`);
    return this.cache.getOrSet(
      'streams',
      this.userId,
      cacheKey,
      () => this.request(`/routes/${id}/streams`),
      CACHE_TTL.streams
    );
  }

  async createRoute(params: {
    name: string;
    description?: string;
    type?: string;
    private?: boolean;
    timestamp?: number;
    segments?: number[];
  }): Promise<any> {
    return this.request('/routes', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async exportRouteGPX(id: number): Promise<Blob> {
    await this.checkRateLimit();
    const response = await fetch(`${this.baseUrl}/routes/${id}/export_gpx`, {
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
      },
    });
    await this.incrementRateLimit();
    return response.blob();
  }

  async exportRouteTCX(id: number): Promise<Blob> {
    await this.checkRateLimit();
    const response = await fetch(`${this.baseUrl}/routes/${id}/export_tcx`, {
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
      },
    });
    await this.incrementRateLimit();
    return response.blob();
  }

  // Segments
  async getSegment(id: number): Promise<any> {
    const cacheKey = this.buildCacheKey(`/segments/${id}`);
    return this.cache.getOrSet(
      'segment',
      this.userId,
      cacheKey,
      () => this.request(`/segments/${id}`),
      CACHE_TTL.segment
    );
  }

  async getSegmentEfforts(segmentId: number, params?: {
    start_date_local?: string;
    end_date_local?: string;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/segments/${segmentId}/all_efforts`, params);
    return this.cache.getOrSet(
      'segments',
      this.userId,
      cacheKey,
      () => {
        const queryParams = new URLSearchParams();
        if (params?.start_date_local) queryParams.append('start_date_local', params.start_date_local);
        if (params?.end_date_local) queryParams.append('end_date_local', params.end_date_local);
        if (params?.per_page) queryParams.append('per_page', params.per_page.toString());
        const queryString = queryParams.toString();
        return this.request(`/segments/${segmentId}/all_efforts${queryString ? `?${queryString}` : ''}`);
      },
      CACHE_TTL.segments
    );
  }

  async starSegment(segmentId: number, starred: boolean): Promise<any> {
    const result = await this.request(`/segments/${segmentId}/starred`, {
      method: 'PUT',
      body: JSON.stringify({ starred }),
    });
    await this.cache.delete('starred', this.userId, '/segments/starred');
    return result;
  }

  async exploreSegments(params: {
    bounds: {
      sw_lat: number;
      sw_lng: number;
      ne_lat: number;
      ne_lng: number;
    };
    activity_type?: string;
    min_cat?: number;
    max_cat?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey('/segments/explore', params);
    return this.cache.getOrSet(
      'segments',
      this.userId,
      cacheKey,
      () => {
        const queryParams = new URLSearchParams();
        queryParams.append('bounds', [params.bounds.sw_lat, params.bounds.sw_lng, params.bounds.ne_lat, params.bounds.ne_lng].join(','));
        if (params.activity_type) queryParams.append('activity_type', params.activity_type);
        if (params.min_cat) queryParams.append('min_cat', params.min_cat.toString());
        if (params.max_cat) queryParams.append('max_cat', params.max_cat.toString());
        return this.request(`/segments/explore?${queryParams.toString()}`);
      },
      CACHE_TTL.segments
    );
  }

  async getStarredSegments(params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey('/segments/starred', params);
    return this.cache.getOrSet(
      'starred',
      this.userId,
      cacheKey,
      () => this.request(`/segments/starred${this.buildQueryString(params || {})}`),
      CACHE_TTL.starred
    );
  }

  async getSegmentLeaderboard(id: number, params?: {
    gender?: string;
    age_group?: string;
    weight_class?: string;
    following?: boolean;
    club_id?: number;
    date_range?: string;
    context_entries?: number;
    page?: number;
    per_page?: number;
  }): Promise<any> {
    const cacheKey = this.buildCacheKey(`/segments/${id}/leaderboard`, params);
    return this.cache.getOrSet(
      'leaderboard',
      this.userId,
      cacheKey,
      () => {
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
      },
      CACHE_TTL.leaderboard
    );
  }

  // Activities
  async getActivityZones(id: number): Promise<ActivityZone[]> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/zones`);
    return this.cache.getOrSet(
      'zones',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/zones`),
      CACHE_TTL.zones
    );
  }

  async getActivityLaps(id: number): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/laps`);
    return this.cache.getOrSet(
      'laps',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/laps`),
      CACHE_TTL.laps
    );
  }

  async getActivityKudoers(id: number, params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/kudos`, params);
    return this.cache.getOrSet(
      'kudos',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/kudos${this.buildQueryString(params || {})}`),
      CACHE_TTL.kudos
    );
  }

  async getActivityComments(id: number, params?: {
    page?: number;
    per_page?: number;
  }): Promise<any[]> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/comments`, params);
    return this.cache.getOrSet(
      'comments',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/comments${this.buildQueryString(params || {})}`),
      CACHE_TTL.comments
    );
  }

  // Athletes
  async getAthleteStats(id: number): Promise<ActivityStats> {
    const cacheKey = this.buildCacheKey(`/athletes/${id}/stats`);
    return this.cache.getOrSet(
      'stats',
      this.userId,
      cacheKey,
      () => this.request(`/athletes/${id}/stats`),
      CACHE_TTL.stats
    );
  }

  async getAthleteZones(): Promise<any> {
    const cacheKey = this.buildCacheKey('/athlete/zones');
    return this.cache.getOrSet(
      'zones',
      this.userId,
      cacheKey,
      () => this.request('/athlete/zones'),
      CACHE_TTL.zones
    );
  }

  // Uploads
  async createUpload(params: {
    file: Blob;
    name?: string;
    description?: string;
    trainer?: boolean;
    commute?: boolean;
    data_type?: string;
    external_id?: string;
  }): Promise<any> {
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
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
      },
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
    const cacheKey = this.buildCacheKey(`/uploads/${uploadId}`);
    return this.cache.getOrSet(
      'upload',
      this.userId,
      cacheKey,
      () => this.request(`/uploads/${uploadId}`),
      CACHE_TTL.upload
    );
  }

  // Gears
  async getGear(id: string): Promise<any> {
    const cacheKey = this.buildCacheKey(`/gear/${id}`);
    return this.cache.getOrSet(
      'gear',
      this.userId,
      cacheKey,
      () => this.request(`/gear/${id}`),
      CACHE_TTL.club
    );
  }

  // Segment Efforts
  async getSegmentEffort(id: number): Promise<any> {
    const cacheKey = this.buildCacheKey(`/segment_efforts/${id}`);
    return this.cache.getOrSet(
      'segment_efforts',
      this.userId,
      cacheKey,
      () => this.request(`/segment_efforts/${id}`),
      CACHE_TTL.segment
    );
  }

  // Streams
  async getActivityStreams(id: number, keys: string[]): Promise<any> {
    const cacheKey = this.buildCacheKey(`/activities/${id}/streams`, { keys: keys.join(',') });
    return this.cache.getOrSet(
      'streams',
      this.userId,
      cacheKey,
      () => this.request(`/activities/${id}/streams?keys=${keys.join(',')}`),
      CACHE_TTL.streams
    );
  }

  async getSegmentStreams(id: number, keys: string[]): Promise<any> {
    const cacheKey = this.buildCacheKey(`/segments/${id}/streams`, { keys: keys.join(',') });
    return this.cache.getOrSet(
      'streams',
      this.userId,
      cacheKey,
      () => this.request(`/segments/${id}/streams?keys=${keys.join(',')}`),
      CACHE_TTL.streams
    );
  }

  async getSegmentEffortStreams(id: number, keys: string[]): Promise<any> {
    const cacheKey = this.buildCacheKey(`/segment_efforts/${id}/streams`, { keys: keys.join(',') });
    return this.cache.getOrSet(
      'streams',
      this.userId,
      cacheKey,
      () => this.request(`/segment_efforts/${id}/streams?keys=${keys.join(',')}`),
      CACHE_TTL.streams
    );
  }
}
