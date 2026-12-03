# WAYORA

Run npm install and copy .env.example to .env.local. Supply a browser-restricted Geoapify key and the Supabase project URL and publishable key. Run npm run dev for local development or npm run build for a static deployment. Configure the host to serve index.html for /explore. Add the deployed site and explorer return URLs to the Supabase Auth redirect allowlist. The frontend offers Google OAuth exclusively. Provider settings are managed separately in Supabase.

## Route comparison

Search covers India. Departure, estimated arrival and opening schedules use India Standard Time. Geoapify supplies OSM-derived vector tiles, addresses, routes, places and place details. Distinct routing preferences can produce the same street path. WAYORA compares 31 equally spaced samples in both directions, merging candidates when at least 29 samples in each direction fall within 40 metres.

Place discovery uses Geoapify POST polyline queries with a 150, 300 or 500 metre corridor. Categories are paged independently at 200 results per page. The first pass allows three pages per section and category and expanded discovery allows six. The explorer flags incomplete results and preserves footprint geometry when Geoapify supplies it. OpenStreetMap and Geoapify coverage varies by area.

Passing times use distance progress interpolated through timed steps, falling back to proportional route duration. The opening_hours library evaluates OSM schedules. Unlisted schedules, unsupported Indian holiday rules and lookup failures remain unknown.

## Interpreting scores

The six specified weights total 90. A complete normalized score is raw points divided by 90, multiplied by 100. The component weights and prototype thresholds live in src/explore/config.js. Each density component saturates at its threshold. The gap and turn components decline linearly. Partial results show earned points, assessable weight and the range attributable to unassessed components. That range is not a statistical confidence interval. Coverage counts describe the records retrieved, not all activity on the street.

A low score is not evidence of danger. Routes, street activity and opening times are estimates. Searches and route histories are not stored in Supabase. Community observations are displayed in a separate verified layer.

## Google business information

Set VITE_GOOGLE_MAPS_API_KEY in .env.local for local development and in the hosting environment before building. In the same billing-enabled Google Cloud project, enable Maps JavaScript API, Places API (New) and Places UI Kit. Restrict the browser key to the production website and the intended localhost development origin using HTTP referrers. Apply API restrictions to these services. Configure usage quotas and billing alerts for the project. [Google setup guide](https://developers.google.com/maps/documentation/javascript/places-ui-kit/get-started)

Opening a supported business starts a distance-ranked Google UI Kit Nearby Search at its OSM point, within 140 metres and, if needed, once within 280 metres. When the widget only exposes IDs and locations, a second UI Kit name query restricted to the same neighbourhood corroborates nearby candidate IDs. Ambiguous branches require manual confirmation. These widget requests and selected detail cards can incur Google usage charges. Ambiguous branches retain the manual listing selector. Route discovery searches one category within 500 metres of one of four distance-based anchors. Six listings are requested per search. Panning, scoring and initial page load do not start a Google search. Changing a category or section while discovery is open requests a new search. Google controls the standard result cards, including any thumbnails they show. The selected detail card requests name, address, opening hours, website and phone.

Google displays its own schedule and current status inside the official widget. Future passing-time estimates remain tied to the independently evaluated OSM schedules. Google content stays in the widget session, outside the map layers, score calculation and database. If Google denies a request without supplying a reason, WAYORA shows a general failure with a retry control.


## Deploy community reports

The migration is in supabase/migrations/202611280001_street_reports.sql. Review the existing database schema and storage policies in the Supabase dashboard first. The public API did not expose a street_reports table during development. The migration runs transactionally and deliberately stops on naming conflicts. Apply it through a trusted database administration session or the linked Supabase CLI. Only infrastructure descriptions and explicitly selected points are published after moderation.

Deploy the verified-report-photo Edge Function with the CLI command below. It is a public, read-only endpoint. It accepts only a report UUID, checks the verified, unexpired projection and signs the approved private image for at most 90 seconds. Its service credential comes from the Edge runtime. The browser uses the publishable key.

    supabase functions deploy verified-report-photo --no-verify-jwt

After the intended moderator signs in with Google, verify their account in Supabase Authentication. In the project's SQL Editor, assign that account's UUID with a parameterized administrative insert or replace the placeholder below. Only a trusted database administrator should run this statement.

    insert into wayora_private.moderators(user_id) values ('<verified auth.users UUID>');

Moderators open Community street observations → Moderator review. Verification and explicit photo approval are separate decisions. The private action log records transitions. The default lifetime is 30 days from verification and can be adjusted in wayora_private.report_settings. Remaining live checks after deployment are Google-authenticated submission, actual storage upload, signed photo delivery, moderator review and public visibility on the deployed project.


## Phase 4 verification

Run npm test for geometry, matching, request cancellation, opening-hours and scoring regression tests. Run npm run test:browser after installing Playwright Chromium, or set WAYORA_TEST_BROWSER=msedge to use installed Edge. Browser tests use local provider fixtures. Development aggregate timings and counts are available from the diagnostics export in src/explore/requests.js. Metrics have fixed operation names and contain no addresses, coordinates or keys.


The explorer requests browser geolocation once on entry. It uses the permission-granted point as the default origin and asks Geoapify for a readable address. The editable origin and the location marker stay in the active page session.

Apply supabase/migrations/202611290001_place_suggestions.sql to enable establishment suggestions. Signed-in visitors can submit approximate map-selected points for review. Pending suggestions are available for administrative review in Supabase and do not appear in place discovery.

## Street Activity

Typical Activity derives mapped business and recurring-hours indicators from the selected route's existing place dataset. It evaluates hours at estimated passing times. The segment thresholds are in src/explore/streetActivity.js.

Apply supabase/migrations/202611290002_street_pulse.sql to enable Live Pulse. In the absence of stable provider street IDs the prototype groups manually selected route sections by a rounded 0.001-degree cell and four undirected orientation bins. Nearby parallel streets can share a bin, and routes through the same street can select different bins. Only the coarse key and an activity category are submitted. The private contributor ID is used by the RPC for rate limits and distinct-contributor verification. The public Realtime table contains coarse aggregate categories and freshness timestamps only. Signals require at least five contributors and expire conservatively from their oldest included bucket. Enable Supabase Cron (pg_cron) before applying the migration for physical cleanup every five minutes. Otherwise expired observations are removed on the next submission, and expired aggregates are already hidden by RLS.

The Route Activity Estimate still weights its six criteria out of 90 raw points. Version osm-activity-v2 measures gaps between listed-open everyday establishments and suppresses major-road coverage when road-class data covers less than 95% of the route distance.

## Android app

The `android/` project packages the same React application used by the website. It keeps the existing route planner, MapLibre map, place discovery, Google business details, community hub, safety setup and live tracking in one shared web bundle. The Android host launches directly into Explore, provides native GPS and microphone capture, photo selection, the native back button and Google OAuth with an app callback. The Android bottom navigation focuses on Explore, Community and SafeTrack; the website landing page remains available on the web.

Build a debug APK from this folder with `npm run android:build`. The output is `android/app/build/outputs/apk/debug/app-debug.apk`. The script builds the Vite app first and copies the current `dist/` bundle into the APK during the Gradle build.

For Google sign-in on Android, add the exact URI `wayora://auth/callback` to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**. The Android app uses this query-free callback so it matches an exact allowlist entry, then restores the requested app screen locally after exchanging the PKCE code. The existing Google provider and web OAuth client stay in use. No service-role key is added to the app.
