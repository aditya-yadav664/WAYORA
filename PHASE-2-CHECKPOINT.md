# Phase 2 checkpoint

The existing explorer now has on-demand Google Places UI Kit discovery from a selected OSM place and from four distance-based route sections. Results are selectable. Google renders the details card. Route scores, MapLibre markers and Supabase records still use their original inputs. Local API values remain in the ignored .env.local file.

Research references:
- https://developers.google.com/maps/documentation/javascript/places-ui-kit/overview
- https://developers.google.com/maps/documentation/javascript/places-ui-kit/place-search
- https://developers.google.com/maps/documentation/javascript/places-ui-kit/place-details
- https://developers.google.com/maps/documentation/javascript/places-ui-kit/get-started

Browser findings: on this SDK version the search widget requires a supported content preset and selectable=true for interactive listings. Standard result cards can load Google thumbnails automatically. The detail widget uses individual content elements for hours, contact information and address.

Verified: production build; a real Bengaluru route and OSM marker; a Google text-search match; a details element after a programmatic selection; nearby section/category changes; mobile dialog width. Simulated generic and quota errors produced the intended messages. Missing-key handling and a single Google bootstrap script on retry were checked.

Resume with a physical click on a search result and verify the rendered hours, including the weekly schedule, in the official widget. The last complete route test did not establish this visually. Check a listing without hours and verify the fallback wording, then rerun the production build after any fixes. The browser test scratch files are under %TEMP%/wayora-qa. The key is already configured locally. Do not copy credentials into tracked files.
