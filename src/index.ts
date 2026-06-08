import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Props, refreshStravaToken, StravaHandler } from "./strava-handler";
import { StravaClient } from "./strava-api";

const ActivityType = [
	'AlpineSki', 'BackcountrySki', 'Canoeing', 'Crossfit', 'EBikeRide',
	'Elliptical', 'Golf', 'Handcycle', 'Hike', 'IceSkate', 'InlineSkate',
	'Kayaking', 'Kitesurf', 'NordicSki', 'Ride', 'RockClimbing', 'RollerSki',
	'Rowing', 'Run', 'Sail', 'Skateboard', 'Snowboard', 'Snowshoe', 'Soccer',
	'StairStepper', 'StandUpPaddling', 'Surfing', 'Swim', 'Velomobile',
	'VirtualRide', 'VirtualRun', 'Walk', 'WeightTraining', 'Wheelchair',
	'Windsurf', 'Workout', 'Yoga'
] as const;

type ActivityTypeEnum = typeof ActivityType[number];

function getClient(env: Env): StravaClient {
	const auth = getMcpAuthContext();
	const props = auth?.props as Props;
	const client = new StravaClient(props.accessToken, props.userId, env.OAUTH_KV);
	client.setRefreshToken(props.refreshToken);
	return client;
}

function createServer(env: Env) {
	const server = new McpServer({
		name: "Strava MCP",
		version: "1.0.0",
	});

	server.tool(
		"getLoggedInAthlete",
		"Get user info from Strava",
		{},
		async () => {
			const athlete = await getClient(env).getLoggedInAthlete();
			return { content: [{ type: "text", text: JSON.stringify(athlete) }] };
		},
	);

	server.tool(
		"createActivity",
		"Create a new activity on Strava",
		{
			name: z.string({ description: "The name of the activity" }),
			sport_type: z.enum(ActivityType, { description: "Sport type of the activity" }),
			start_date_local: z.string({ description: "ISO 8601 formatted date time" }),
			elapsed_time: z.number({ description: "Activity duration in seconds" }),
			distance: z.number({ description: "Distance in meters (optional)" }).optional(),
			description: z.string({ description: "Activity description (optional)" }).optional(),
		},
		async ({ name, sport_type, start_date_local, elapsed_time, distance, description }) => {
			const activity = await getClient(env).createActivity({ name, sport_type, start_date_local, elapsed_time, distance, description });
			return { content: [{ type: "text", text: JSON.stringify(activity) }] };
		},
	);

	server.tool(
		"getActivity",
		"Get details of a specific activity",
		{ id: z.number({ description: "Activity ID" }) },
		async ({ id }) => {
			const activity = await getClient(env).getActivity(id);
			return { content: [{ type: "text", text: JSON.stringify(activity) }] };
		},
	);

	server.tool(
		"listAthleteActivities",
		"List authenticated athlete's activities",
		{
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
			before: z.number({ description: "Unix timestamp (optional)" }).optional(),
			after: z.number({ description: "Unix timestamp (optional)" }).optional(),
		},
		async ({ page, per_page, before, after }) => {
			const activities = await getClient(env).listAthleteActivities({ page, per_page, before, after });
			return { content: [{ type: "text", text: JSON.stringify(activities) }] };
		},
	);

	server.tool(
		"getClub",
		"Get details about a specific club",
		{ id: z.number({ description: "Club ID" }) },
		async ({ id }) => {
			const club = await getClient(env).getClub(id);
			return { content: [{ type: "text", text: JSON.stringify(club) }] };
		},
	);

	server.tool(
		"listAthleteClubs",
		"List clubs for authenticated athlete",
		{},
		async () => {
			const clubs = await getClient(env).listAthleteClubs();
			return { content: [{ type: "text", text: JSON.stringify(clubs) }] };
		},
	);

	server.tool(
		"getRoute",
		"Get details about a specific route",
		{ id: z.number({ description: "Route ID" }) },
		async ({ id }) => {
			const route = await getClient(env).getRoute(id);
			return { content: [{ type: "text", text: JSON.stringify(route) }] };
		},
	);

	server.tool(
		"listAthleteRoutes",
		"List routes for authenticated athlete",
		{
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ page, per_page }) => {
			const auth = getMcpAuthContext();
			const props = auth?.props as Props;
			const routes = await getClient(env).listAthleteRoutes({ athleteId: props.userId, page, per_page });
			return { content: [{ type: "text", text: JSON.stringify(routes) }] };
		},
	);

	server.tool(
		"getActivityZones",
		"Get zones for a specific activity",
		{ id: z.number({ description: "Activity ID" }) },
		async ({ id }) => {
			const zones = await getClient(env).getActivityZones(id);
			return { content: [{ type: "text", text: JSON.stringify(zones) }] };
		},
	);

	server.tool(
		"getActivityLaps",
		"Get laps for a specific activity",
		{ id: z.number({ description: "Activity ID" }) },
		async ({ id }) => {
			const laps = await getClient(env).getActivityLaps(id);
			return { content: [{ type: "text", text: JSON.stringify(laps) }] };
		},
	);

	server.tool(
		"getActivityKudoers",
		"Get kudoers for a specific activity",
		{
			id: z.number({ description: "Activity ID" }),
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ id, page, per_page }) => {
			const kudoers = await getClient(env).getActivityKudoers(id, { page, per_page });
			return { content: [{ type: "text", text: JSON.stringify(kudoers) }] };
		},
	);

	server.tool(
		"getActivityComments",
		"Get comments for a specific activity",
		{
			id: z.number({ description: "Activity ID" }),
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ id, page, per_page }) => {
			const comments = await getClient(env).getActivityComments(id, { page, per_page });
			return { content: [{ type: "text", text: JSON.stringify(comments) }] };
		},
	);

	server.tool(
		"getAthleteStats",
		"Get statistics for a specific athlete",
		{ id: z.number({ description: "Athlete ID" }) },
		async ({ id }) => {
			const stats = await getClient(env).getAthleteStats(id);
			return { content: [{ type: "text", text: JSON.stringify(stats) }] };
		},
	);

	server.tool(
		"getAthleteZones",
		"Get heart rate and power zones for authenticated athlete",
		{},
		async () => {
			const zones = await getClient(env).getAthleteZones();
			return { content: [{ type: "text", text: JSON.stringify(zones) }] };
		},
	);

	server.tool(
		"getSegment",
		"Get details about a specific segment",
		{ id: z.number({ description: "Segment ID" }) },
		async ({ id }) => {
			const segment = await getClient(env).getSegment(id);
			return { content: [{ type: "text", text: JSON.stringify(segment) }] };
		},
	);

	server.tool(
		"getSegmentEfforts",
		"Get efforts for a specific segment",
		{
			segmentId: z.number({ description: "Segment ID" }),
			start_date_local: z.string({ description: "ISO 8601 formatted date time (optional)" }).optional(),
			end_date_local: z.string({ description: "ISO 8601 formatted date time (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ segmentId, start_date_local, end_date_local, per_page }) => {
			const efforts = await getClient(env).getSegmentEfforts(segmentId, { start_date_local, end_date_local, per_page });
			return { content: [{ type: "text", text: JSON.stringify(efforts) }] };
		},
	);

	server.tool(
		"starSegment",
		"Star or unstar a segment",
		{
			segmentId: z.number({ description: "Segment ID" }),
			starred: z.boolean({ description: "Whether to star or unstar the segment" }),
		},
		async ({ segmentId, starred }) => {
			const result = await getClient(env).starSegment(segmentId, starred);
			return { content: [{ type: "text", text: JSON.stringify(result) }] };
		},
	);

	server.tool(
		"getActivityStreams",
		"Get streams for a specific activity",
		{
			id: z.number({ description: "Activity ID" }),
			keys: z.array(z.string(), { description: "Array of stream types to return" }),
		},
		async ({ id, keys }) => {
			const streams = await getClient(env).getActivityStreams(id, keys);
			return { content: [{ type: "text", text: JSON.stringify(streams) }] };
		},
	);

	server.tool(
		"getSegmentStreams",
		"Get streams for a specific segment",
		{
			id: z.number({ description: "Segment ID" }),
			keys: z.array(z.string(), { description: "Array of stream types to return" }),
		},
		async ({ id, keys }) => {
			const streams = await getClient(env).getSegmentStreams(id, keys);
			return { content: [{ type: "text", text: JSON.stringify(streams) }] };
		},
	);

	server.tool(
		"getSegmentEffortStreams",
		"Get streams for a specific segment effort",
		{
			id: z.number({ description: "Segment Effort ID" }),
			keys: z.array(z.string(), { description: "Array of stream types to return" }),
		},
		async ({ id, keys }) => {
			const streams = await getClient(env).getSegmentEffortStreams(id, keys);
			return { content: [{ type: "text", text: JSON.stringify(streams) }] };
		},
	);

	server.tool(
		"updateLoggedInAthlete",
		"Update the currently authenticated athlete",
		{ weight: z.number({ description: "The weight of the athlete in kilograms" }) },
		async ({ weight }) => {
			const athlete = await getClient(env).updateLoggedInAthlete(weight);
			return { content: [{ type: "text", text: JSON.stringify(athlete) }] };
		},
	);

	server.tool(
		"getAthleteKoms",
		"Get athlete's KOMs/QOMs/CRs",
		{
			id: z.number({ description: "Athlete ID" }),
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ id, page, per_page }) => {
			const koms = await getClient(env).getAthleteKoms(id, { page, per_page });
			return { content: [{ type: "text", text: JSON.stringify(koms) }] };
		},
	);

	server.tool(
		"updateActivity",
		"Update an activity",
		{
			id: z.number({ description: "Activity ID" }),
			name: z.string({ description: "Activity name (optional)" }).optional(),
			type: z.string({ description: "Activity type (optional)" }).optional(),
			sport_type: z.string({ description: "Sport type (optional)" }).optional(),
			description: z.string({ description: "Activity description (optional)" }).optional(),
			gear_id: z.string({ description: "Gear ID (optional)" }).optional(),
			commute: z.boolean({ description: "Whether this is a commute (optional)" }).optional(),
			trainer: z.boolean({ description: "Whether this is a trainer activity (optional)" }).optional(),
		},
		async ({ id, ...params }) => {
			const activity = await getClient(env).updateActivity(id, params);
			return { content: [{ type: "text", text: JSON.stringify(activity) }] };
		},
	);

	server.tool(
		"deleteActivity",
		"Delete an activity",
		{ id: z.number({ description: "Activity ID" }) },
		async ({ id }) => {
			await getClient(env).deleteActivity(id);
			return { content: [{ type: "text", text: "Activity deleted successfully" }] };
		},
	);

	server.tool(
		"getActivityPhotos",
		"Get photos from an activity",
		{ id: z.number({ description: "Activity ID" }) },
		async ({ id }) => {
			const photos = await getClient(env).getActivityPhotos(id);
			return { content: [{ type: "text", text: JSON.stringify(photos) }] };
		},
	);

	server.tool(
		"getRelatedActivities",
		"Get related activities",
		{ id: z.number({ description: "Activity ID" }) },
		async ({ id }) => {
			const activities = await getClient(env).getRelatedActivities(id);
			return { content: [{ type: "text", text: JSON.stringify(activities) }] };
		},
	);

	server.tool(
		"getClubAnnouncements",
		"Get club announcements",
		{ id: z.number({ description: "Club ID" }) },
		async ({ id }) => {
			const announcements = await getClient(env).getClubAnnouncements(id);
			return { content: [{ type: "text", text: JSON.stringify(announcements) }] };
		},
	);

	server.tool(
		"getClubAdmins",
		"Get club administrators",
		{ id: z.number({ description: "Club ID" }) },
		async ({ id }) => {
			const admins = await getClient(env).getClubAdmins(id);
			return { content: [{ type: "text", text: JSON.stringify(admins) }] };
		},
	);

	server.tool(
		"getRouteStreams",
		"Get route streams",
		{ id: z.number({ description: "Route ID" }) },
		async ({ id }) => {
			const streams = await getClient(env).getRouteStreams(id);
			return { content: [{ type: "text", text: JSON.stringify(streams) }] };
		},
	);

	server.tool(
		"createRoute",
		"Create a route",
		{
			name: z.string({ description: "Route name" }),
			description: z.string({ description: "Route description (optional)" }).optional(),
			type: z.string({ description: "Route type (optional)" }).optional(),
			private: z.boolean({ description: "Whether the route is private (optional)" }).optional(),
			timestamp: z.number({ description: "Timestamp (optional)" }).optional(),
			segments: z.array(z.number(), { description: "Segment IDs (optional)" }).optional(),
		},
		async (params) => {
			const route = await getClient(env).createRoute(params);
			return { content: [{ type: "text", text: JSON.stringify(route) }] };
		},
	);

	server.tool(
		"exportRouteGPX",
		"Export route as GPX",
		{ id: z.number({ description: "Route ID" }) },
		async ({ id }) => {
			const gpx = await getClient(env).exportRouteGPX(id);
			return { content: [{ type: "text", text: await gpx.text() }] };
		},
	);

	server.tool(
		"exportRouteTCX",
		"Export route as TCX",
		{ id: z.number({ description: "Route ID" }) },
		async ({ id }) => {
			const tcx = await getClient(env).exportRouteTCX(id);
			return { content: [{ type: "text", text: await tcx.text() }] };
		},
	);

	server.tool(
		"exploreSegments",
		"Explore segments",
		{
			bounds: z.object({
				sw_lat: z.number({ description: "Southwest latitude" }),
				sw_lng: z.number({ description: "Southwest longitude" }),
				ne_lat: z.number({ description: "Northeast latitude" }),
				ne_lng: z.number({ description: "Northeast longitude" })
			}, { description: "Bounding box coordinates" }),
			activity_type: z.string({ description: "Activity type (optional)" }).optional(),
			min_cat: z.number({ description: "Minimum category (optional)" }).optional(),
			max_cat: z.number({ description: "Maximum category (optional)" }).optional(),
		},
		async (params) => {
			const segments = await getClient(env).exploreSegments({ ...params, bounds: params.bounds });
			return { content: [{ type: "text", text: JSON.stringify(segments) }] };
		},
	);

	server.tool(
		"getStarredSegments",
		"List starred segments",
		{
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ page, per_page }) => {
			const segments = await getClient(env).getStarredSegments({ page, per_page });
			return { content: [{ type: "text", text: JSON.stringify(segments) }] };
		},
	);

	server.tool(
		"getSegmentLeaderboard",
		"Get segment leaderboard",
		{
			id: z.number({ description: "Segment ID" }),
			gender: z.string({ description: "Gender filter (optional)" }).optional(),
			age_group: z.string({ description: "Age group filter (optional)" }).optional(),
			weight_class: z.string({ description: "Weight class filter (optional)" }).optional(),
			following: z.boolean({ description: "Filter by following (optional)" }).optional(),
			club_id: z.number({ description: "Club ID filter (optional)" }).optional(),
			date_range: z.string({ description: "Date range filter (optional)" }).optional(),
			context_entries: z.number({ description: "Number of context entries (optional)" }).optional(),
			page: z.number({ description: "Page number (optional)" }).optional(),
			per_page: z.number({ description: "Items per page (optional)" }).optional(),
		},
		async ({ id, ...params }) => {
			const leaderboard = await getClient(env).getSegmentLeaderboard(id, params);
			return { content: [{ type: "text", text: JSON.stringify(leaderboard) }] };
		},
	);

	server.tool(
		"createUpload",
		"Upload an activity",
		{
			file: z.string({ description: "Base64 encoded file data" }),
			name: z.string({ description: "Activity name (optional)" }).optional(),
			description: z.string({ description: "Activity description (optional)" }).optional(),
			trainer: z.boolean({ description: "Whether this is a trainer activity (optional)" }).optional(),
			commute: z.boolean({ description: "Whether this is a commute (optional)" }).optional(),
			data_type: z.string({ description: "Data type (optional)" }).optional(),
			external_id: z.string({ description: "External ID (optional)" }).optional(),
		},
		async (params) => {
			const file = new Blob([Uint8Array.from(atob(params.file).split('').map(c => c.charCodeAt(0)))]);
			const upload = await getClient(env).createUpload({ ...params, file });
			return { content: [{ type: "text", text: JSON.stringify(upload) }] };
		},
	);

	server.tool(
		"getGear",
		"Get details about a specific gear (equipment)",
		{ id: z.string({ description: "Gear ID" }) },
		async ({ id }) => {
			const gear = await getClient(env).getGear(id);
			return { content: [{ type: "text", text: JSON.stringify(gear) }] };
		},
	);

	server.tool(
		"getSegmentEffort",
		"Get details about a specific segment effort",
		{ id: z.number({ description: "Segment Effort ID" }) },
		async ({ id }) => {
			const effort = await getClient(env).getSegmentEffort(id);
			return { content: [{ type: "text", text: JSON.stringify(effort) }] };
		},
	);

	server.tool(
		"getUploadStatus",
		"Get upload status",
		{ uploadId: z.number({ description: "Upload ID" }) },
		async ({ uploadId }) => {
			const status = await getClient(env).getUploadStatus(uploadId);
			return { content: [{ type: "text", text: JSON.stringify(status) }] };
		},
	);

	return server;
}

const mcpApiHandler = {
	fetch: (request: Request, env: Env, ctx: ExecutionContext) => {
		const server = createServer(env);
		const url = new URL(request.url);
		return createMcpHandler(server, { route: url.pathname })(request, env, ctx);
	},
};

export default new OAuthProvider({
	apiRoute: ["/mcp", "/sse"],
	apiHandler: mcpApiHandler,
	defaultHandler: StravaHandler,
	authorizeEndpoint: "/authorize",
	tokenEndpoint: "/token",
	clientRegistrationEndpoint: "/register",
	tokenExchangeCallback: async (options) => {
		if (options.grantType === "refresh_token") {
			return {
				...options.props,
				...await refreshStravaToken(options.props.refreshToken as string)
			}
		}
		return options.props
	}
});
