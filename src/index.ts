import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpAgent } from "agents/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Props, refreshStravaToken, StravaHandler } from "./strava-handler";
import { StravaClient } from "./strava-api";

const ALLOWED_USERIDS = new Set([
	// For example: '1234567890',
]);

const ActivityType = [
	'AlpineSki', 'BackcountrySki', 'Canoeing', 'Crossfit', 'EBikeRide',
	'Elliptical', 'Golf', 'Handcycle', 'Hike', 'IceSkate', 'InlineSkate',
	'Kayaking', 'Kitesurf', 'NordicSki', 'Ride', 'RockClimbing', 'RollerSki',
	'Rowing', 'Run', 'Sail', 'Skateboard', 'Snowboard', 'Snowshoe', 'Soccer',
	'StairStepper', 'StandUpPaddling', 'Surfing', 'Swim', 'Velomobile',
	'VirtualRide', 'VirtualRun', 'Walk', 'WeightTraining', 'Wheelchair',
	'Windsurf', 'Workout', 'Yoga'
] as const;

type ActivityType = typeof ActivityType[number];

export class StravaMCP extends McpAgent<unknown, unknown, Props> {
	server = new McpServer({
		name: "Strava MCP",
		version: "1.0.0",
	});

	private getClient(): StravaClient {
		return new StravaClient(this.props.accessToken, this.props.userId, this.env.OAUTH_KV);
	}

	async init() {
		this.server.tool(
			"getLoggedInAthlete",
			"Get user info from Strava",
			{},
			async () => {
				const athlete = await this.getClient().getLoggedInAthlete();
				return {
					content: [
						{
							type: "text",
							text: JSON.stringify(athlete),
						},
					],
				};
			},
		);

		this.server.tool(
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
				const activity = await this.getClient().createActivity({
					name,
					sport_type,
					start_date_local,
					elapsed_time,
					distance,
					description,
				});
				return {
					content: [{
						type: "text",
						text: JSON.stringify(activity),
					}],
				};
			},
		);

		this.server.tool(
			"getActivity",
			"Get details of a specific activity",
			{
				id: z.number({ description: "Activity ID" }),
			},
			async ({ id }) => {
				const activity = await this.getClient().getActivity(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(activity),
					}],
				};
			},
		);

		this.server.tool(
			"listAthleteActivities",
			"List authenticated athlete's activities",
			{
				page: z.number({ description: "Page number (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
				before: z.number({ description: "Unix timestamp (optional)" }).optional(),
				after: z.number({ description: "Unix timestamp (optional)" }).optional(),
			},
			async ({ page, per_page, before, after }) => {
				const activities = await this.getClient().listAthleteActivities({
					page,
					per_page,
					before,
					after,
				});
				return {
					content: [{
						type: "text",
						text: JSON.stringify(activities),
					}],
				};
			},
		);

		this.server.tool(
			"getClub",
			"Get details about a specific club",
			{
				id: z.number({ description: "Club ID" }),
			},
			async ({ id }) => {
				const club = await this.getClient().getClub(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(club),
					}],
				};
			},
		);

		this.server.tool(
			"listAthleteClubs",
			"List clubs for authenticated athlete",
			{},
			async () => {
				const clubs = await this.getClient().listAthleteClubs();
				return {
					content: [{
						type: "text",
						text: JSON.stringify(clubs),
					}],
				};
			},
		);

		this.server.tool(
			"getRoute",
			"Get details about a specific route",
			{
				id: z.number({ description: "Route ID" }),
			},
			async ({ id }) => {
				const route = await this.getClient().getRoute(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(route),
					}],
				};
			},
		);

		this.server.tool(
			"listAthleteRoutes",
			"List routes for authenticated athlete",
			{
				page: z.number({ description: "Page number (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
			},
			async ({ page, per_page }) => {
				const routes = await this.getClient().listAthleteRoutes({ athleteId: this.props.userId, page, per_page });
				return {
					content: [{
						type: "text",
						text: JSON.stringify(routes),
					}],
				};
			},
		);

		this.server.tool(
			"getActivityZones",
			"Get zones for a specific activity",
			{
				id: z.number({ description: "Activity ID" }),
			},
			async ({ id }) => {
				const zones = await this.getClient().getActivityZones(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(zones),
					}],
				};
			},
		);

		this.server.tool(
			"getActivityLaps",
			"Get laps for a specific activity",
			{
				id: z.number({ description: "Activity ID" }),
			},
			async ({ id }) => {
				const laps = await this.getClient().getActivityLaps(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(laps),
					}],
				};
			},
		);

		this.server.tool(
			"getActivityKudoers",
			"Get kudoers for a specific activity",
			{
				id: z.number({ description: "Activity ID" }),
				page: z.number({ description: "Page number (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
			},
			async ({ id, page, per_page }) => {
				const kudoers = await this.getClient().getActivityKudoers(id, { page, per_page });
				return {
					content: [{
						type: "text",
						text: JSON.stringify(kudoers),
					}],
				};
			},
		);

		this.server.tool(
			"getActivityComments",
			"Get comments for a specific activity",
			{
				id: z.number({ description: "Activity ID" }),
				page: z.number({ description: "Page number (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
			},
			async ({ id, page, per_page }) => {
				const comments = await this.getClient().getActivityComments(id, { page, per_page });
				return {
					content: [{
						type: "text",
						text: JSON.stringify(comments),
					}],
				};
			},
		);

		this.server.tool(
			"getAthleteStats",
			"Get statistics for a specific athlete",
			{
				id: z.number({ description: "Athlete ID" }),
			},
			async ({ id }) => {
				const stats = await this.getClient().getAthleteStats(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(stats),
					}],
				};
			},
		);

		this.server.tool(
			"getAthleteZones",
			"Get heart rate and power zones for authenticated athlete",
			{},
			async () => {
				const zones = await this.getClient().getAthleteZones();
				return {
					content: [{
						type: "text",
						text: JSON.stringify(zones),
					}],
				};
			},
		);

		this.server.tool(
			"getSegment",
			"Get details about a specific segment",
			{
				id: z.number({ description: "Segment ID" }),
			},
			async ({ id }) => {
				const segment = await this.getClient().getSegment(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(segment),
					}],
				};
			},
		);

		this.server.tool(
			"getSegmentEfforts",
			"Get efforts for a specific segment",
			{
				segmentId: z.number({ description: "Segment ID" }),
				start_date_local: z.string({ description: "ISO 8601 formatted date time (optional)" }).optional(),
				end_date_local: z.string({ description: "ISO 8601 formatted date time (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
			},
			async ({ segmentId, start_date_local, end_date_local, per_page }) => {
				const efforts = await this.getClient().getSegmentEfforts(segmentId, {
					start_date_local,
					end_date_local,
					per_page,
				});
				return {
					content: [{
						type: "text",
						text: JSON.stringify(efforts),
					}],
				};
			},
		);

		this.server.tool(
			"starSegment",
			"Star or unstar a segment",
			{
				segmentId: z.number({ description: "Segment ID" }),
				starred: z.boolean({ description: "Whether to star or unstar the segment" }),
			},
			async ({ segmentId, starred }) => {
				const result = await this.getClient().starSegment(segmentId, starred);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(result),
					}],
				};
			},
		);

		this.server.tool(
			"getActivityStreams",
			"Get streams for a specific activity",
			{
				id: z.number({ description: "Activity ID" }),
				keys: z.array(z.string(), { description: "Array of stream types to return" }),
			},
			async ({ id, keys }) => {
				const streams = await this.getClient().getActivityStreams(id, keys);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(streams),
					}],
				};
			},
		);

		this.server.tool(
			"getSegmentStreams",
			"Get streams for a specific segment",
			{
				id: z.number({ description: "Segment ID" }),
				keys: z.array(z.string(), { description: "Array of stream types to return" }),
			},
			async ({ id, keys }) => {
				const streams = await this.getClient().getSegmentStreams(id, keys);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(streams),
					}],
				};
			},
		);

		this.server.tool(
			"getSegmentEffortStreams",
			"Get streams for a specific segment effort",
			{
				id: z.number({ description: "Segment Effort ID" }),
				keys: z.array(z.string(), { description: "Array of stream types to return" }),
			},
			async ({ id, keys }) => {
				const streams = await this.getClient().getSegmentEffortStreams(id, keys);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(streams),
					}],
				};
			},
		);

		this.server.tool(
			"updateLoggedInAthlete",
			"Update the currently authenticated athlete",
			{
				weight: z.number({ description: "The weight of the athlete in kilograms" }),
			},
			async ({ weight }) => {
				const athlete = await this.getClient().updateLoggedInAthlete(weight);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(athlete),
					}],
				};
			},
		);

		this.server.tool(
			"getAthleteKoms",
			"Get athlete's KOMs/QOMs/CRs",
			{
				id: z.number({ description: "Athlete ID" }),
				page: z.number({ description: "Page number (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
			},
			async ({ id, page, per_page }) => {
				const koms = await this.getClient().getAthleteKoms(id, { page, per_page });
				return {
					content: [{
						type: "text",
						text: JSON.stringify(koms),
					}],
				};
			},
		);

		this.server.tool(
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
				const activity = await this.getClient().updateActivity(id, params);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(activity),
					}],
				};
			},
		);

		this.server.tool(
			"deleteActivity",
			"Delete an activity",
			{
				id: z.number({ description: "Activity ID" }),
			},
			async ({ id }) => {
				await this.getClient().deleteActivity(id);
				return {
					content: [{
						type: "text",
						text: "Activity deleted successfully",
					}],
				};
			},
		);

		this.server.tool(
			"getActivityPhotos",
			"Get photos from an activity",
			{
				id: z.number({ description: "Activity ID" }),
			},
			async ({ id }) => {
				const photos = await this.getClient().getActivityPhotos(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(photos),
					}],
				};
			},
		);

		this.server.tool(
			"getRelatedActivities",
			"Get related activities",
			{
				id: z.number({ description: "Activity ID" }),
			},
			async ({ id }) => {
				const activities = await this.getClient().getRelatedActivities(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(activities),
					}],
				};
			},
		);

		this.server.tool(
			"getClubAnnouncements",
			"Get club announcements",
			{
				id: z.number({ description: "Club ID" }),
			},
			async ({ id }) => {
				const announcements = await this.getClient().getClubAnnouncements(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(announcements),
					}],
				};
			},
		);

		this.server.tool(
			"getClubAdmins",
			"Get club administrators",
			{
				id: z.number({ description: "Club ID" }),
			},
			async ({ id }) => {
				const admins = await this.getClient().getClubAdmins(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(admins),
					}],
				};
			},
		);

		this.server.tool(
			"getRouteStreams",
			"Get route streams",
			{
				id: z.number({ description: "Route ID" }),
			},
			async ({ id }) => {
				const streams = await this.getClient().getRouteStreams(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(streams),
					}],
				};
			},
		);

		this.server.tool(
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
				const route = await this.getClient().createRoute(params);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(route),
					}],
				};
			},
		);

		this.server.tool(
			"exportRouteGPX",
			"Export route as GPX",
			{
				id: z.number({ description: "Route ID" }),
			},
			async ({ id }) => {
				const gpx = await this.getClient().exportRouteGPX(id);
				return {
					content: [{
						type: "text",
						text: await gpx.text(),
					}],
				};
			},
		);

		this.server.tool(
			"exportRouteTCX",
			"Export route as TCX",
			{
				id: z.number({ description: "Route ID" }),
			},
			async ({ id }) => {
				const tcx = await this.getClient().exportRouteTCX(id);
				return {
					content: [{
						type: "text",
						text: await tcx.text(),
					}],
				};
			},
		);

		this.server.tool(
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
				const segments = await this.getClient().exploreSegments({
					...params,
					bounds: params.bounds
				});
				return {
					content: [{
						type: "text",
						text: JSON.stringify(segments),
					}],
				};
			},
		);

		this.server.tool(
			"getStarredSegments",
			"List starred segments",
			{
				page: z.number({ description: "Page number (optional)" }).optional(),
				per_page: z.number({ description: "Items per page (optional)" }).optional(),
			},
			async ({ page, per_page }) => {
				const segments = await this.getClient().getStarredSegments({ page, per_page });
				return {
					content: [{
						type: "text",
						text: JSON.stringify(segments),
					}],
				};
			},
		);

		this.server.tool(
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
				const leaderboard = await this.getClient().getSegmentLeaderboard(id, params);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(leaderboard),
					}],
				};
			},
		);

		this.server.tool(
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
				const upload = await this.getClient().createUpload({ ...params, file });
				return {
					content: [{
						type: "text",
						text: JSON.stringify(upload),
					}],
				};
			},
		);

		this.server.tool(
			"getGear",
			"Get details about a specific gear (equipment)",
			{
				id: z.string({ description: "Gear ID" }),
			},
			async ({ id }) => {
				const gear = await this.getClient().getGear(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(gear),
					}],
				};
			},
		);

		this.server.tool(
			"getSegmentEffort",
			"Get details about a specific segment effort",
			{
				id: z.number({ description: "Segment Effort ID" }),
			},
			async ({ id }) => {
				const effort = await this.getClient().getSegmentEffort(id);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(effort),
					}],
				};
			},
		);

		this.server.tool(
			"getUploadStatus",
			"Get upload status",
			{
				uploadId: z.number({ description: "Upload ID" }),
			},
			async ({ uploadId }) => {
				const status = await this.getClient().getUploadStatus(uploadId);
				return {
					content: [{
						type: "text",
						text: JSON.stringify(status),
					}],
				};
			},
		);
	}
}

export default new OAuthProvider({
	apiRoute: "/sse",
	apiHandler: StravaMCP.mount("/sse"),
	defaultHandler: StravaHandler,
	authorizeEndpoint: "/authorize",
	tokenEndpoint: "/token",
	clientRegistrationEndpoint: "/register",
	tokenExchangeCallback: async (options) => {
		if (options.grantType === "refresh_token") {
			return {
				...options.props,
				...await refreshStravaToken(options.props.refreshToken)
			}
		}
		return options.props
	}
});
