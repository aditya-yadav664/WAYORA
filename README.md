# WAYORA

Run npm install and copy .env.example to .env.local. Supply a browser-restricted Geoapify key and the Supabase project URL and publishable key. Run npm run dev for local development or npm run build for a static deployment. Configure the host to serve index.html for /explore. Add the deployed site and explorer return URLs to the Supabase Auth redirect allowlist. The frontend offers Google OAuth exclusively. Provider settings are managed separately in Supabase.

## Route comparison

Search covers India. Departure, estimated arrival and opening schedules use India Standard Time. Geoapify supplies OSM-derived vector tiles, addresses, routes, places and place details. Distinct routing preferences can produce the same street path. WAYORA compares 31 equally spaced samples in both directions, merging candidates when at least 29 samples in each direction fall within 40 metres.

The corridor is 120 metres on either side of the line. Each section queries six category groups independently. Place IDs are deduplicated and projected onto the route. Requests run sequentially with cancellation and a bounded ten-minute memory cache. A returned page of 100 places is flagged as incomplete. The urban analysis limit is 24 km per route. Up to eight missing schedules per route are enriched automatically, with additional details requested when a place is opened.

Passing times use distance progress interpolated through timed steps, falling back to proportional route duration. The opening_hours library evaluates OSM schedules. Unlisted schedules, unsupported Indian holiday rules and lookup failures remain unknown.

## Interpreting scores

The six specified weights total 90. A complete normalized score is raw points divided by 90, multiplied by 100. The component weights and prototype thresholds live in src/explore/config.js. Each density component saturates at its threshold. The gap and turn components decline linearly. Partial results show earned points, assessable weight and the range attributable to unassessed components. That range is not a statistical confidence interval. Coverage counts describe the records retrieved, not all activity on the street.

A low score is not evidence of danger. Routes, street activity and opening times are estimates. Searches and route histories are not stored in Supabase. Verified community records require a confirmed schema and read policy before a layer can be connected.

## Google business information

Set VITE_GOOGLE_MAPS_API_KEY in .env.local for local development and in the hosting environment before building. In the same billing-enabled Google Cloud project, enable Maps JavaScript API and Places UI Kit. Restrict the browser key to the production website and the intended localhost development origin using HTTP referrers. Apply API restrictions to those two services. Configure usage quotas and billing alerts for the project. [Google setup guide](https://developers.google.com/maps/documentation/javascript/places-ui-kit/get-started)

A selected map place opens an optional Google listing search biased toward its OSM coordinates. Choose a matching listing to see its Google details. Route discovery searches one category within 500 metres of one of four distance-based anchors. Six listings are requested per search. Panning, scoring and initial page load do not start a Google search. Changing a category or section while discovery is open requests a new search. Google controls the standard result cards, including any thumbnails they show. The selected detail card requests name, address, opening hours, website and phone.

Google displays its own schedule and current status inside the official widget. Future passing-time estimates remain tied to the independently evaluated OSM schedules. Google content stays in the widget session, outside the map layers, score calculation and database. If Google denies a request without supplying a reason, WAYORA shows a general failure with a retry control.
