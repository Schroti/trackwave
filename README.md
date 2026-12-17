# Trackwave

Trackwave is a release tracker for followed artists.

## Architecture

- frontend: React + Vite + TypeScript + Tailwind + Zustand
- server: Node + Express BFF with provider abstraction (Deezer default, Spotify optional)
- deployment: single Docker container (server serves frontend static build)

## Development

1. Install dependencies:
   - `cd frontend && npm install`
   - `cd ../server && npm install`
2. Create `.env` in project root based on `.env.example`.
   - default provider is Deezer and works without Spotify credentials
   - Spotify credentials are optional and only required if you explicitly use provider `spotify`
3. Run frontend and server in separate terminals:
   - `npm run dev:server` (in root)
   - `npm run dev:frontend` (in root)
4. Open http://localhost:5173

## Production With Docker

1. Add `.env` file in root (copy `.env.example`). It is passed to the container via `env_file`.
   - Deezer default works out of the box
   - Spotify credentials can be added optionally for dual-provider support
   - set `MUSICBRAINZ_CONTACT` so MusicBrainz doesn't rate-limit your IP
   - DB paths are fixed to the `trackwave_data` volume (`/app/data`) by `docker-compose.yml`
2. Build and run:
   - `docker compose up --build -d`
3. App runs on http://localhost:8787

## Deploying The Published Image

The image is published as `schroti/trackwave` on Docker Hub (`latest` plus commit-hash tags).

- Publish a new version (from this repo): `docker compose build && docker compose push`
- On the server, only `deploy/docker-compose.yml` and a `.env` are needed:
  - first start: `docker compose up -d`
  - update: `docker compose pull && docker compose up -d`

## Notes

- Deezer is used as default provider to avoid premium-account dependency.
- Spotify secrets stay on the server side only and are optional.
- Browser talks only to `/api` routes exposed by the BFF.
- Followed artists are persisted server-side in SQLite (`TRACKWAVE_DB_PATH`) and no longer only in browser state.
- Following a new artist triggers an immediate full sync (artist detail + full release history) and stores the snapshot.
- Existing followed artists are refreshed daily by the built-in scheduler (`SCHEDULER_DAILY_TIME`, default `00:15` in `Europe/Berlin`).
- Deezer API responses are cached in a persistent SQLite file (`CACHE_DB_PATH`) to reduce quota pressure and survive restarts.
- Deezer outbound requests are globally hard-throttled to 50 requests per 5 seconds.
- Artist album lists use a short cache freshness window (`DEEZER_ARTIST_ALBUMS_MAX_AGE_MS`, default 5 minutes) so brand-new releases appear quickly.
- Artist detail data is available via `/api/artists/:id/detail`, and detail pages load full release history grouped by type (bounded by `DEEZER_MAX_RELEASES` / `SPOTIFY_MAX_RELEASES`).
- The Weekly page shows a weekly mix of unheard songs, made every Monday (`WEEKLY_PLAYLIST_HOUR`, default 5) from the Maloja listening history (`MALOJA_URL`, falls back to the Navidrome library) with Deezer's related artists and optionally Last.fm (`LASTFM_API_KEY`). It can also be kept as a private Deezer playlist through the deemix ARL.
- The Library page finds singles that came out again on an album: it moves their songs (and scrobbles) to the album in Maloja (needs `MALOJA_PASSWORD` or the password in the settings) and can delete the duplicate single from beets through the import API.
