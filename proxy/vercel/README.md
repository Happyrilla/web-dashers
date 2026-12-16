# GD proxy on Vercel

GD's servers block requests that come from Cloudflare Workers, so the workers in `GD_PROXY_HOSTS` get a block page instead of levels. Requests from Vercel's servers are not blocked.

This is a drop-in proxy that uses the same URLs as the workers:

- `POST /getGJLevels21.php`, `/downloadGJLevel22.php`, `/getGJSongInfo.php`, `/getGJDailyLevel.php`
- `GET /audio-proxy?url=<song url>` (Newgrounds and GD's song CDNs only)

## Deploy

1. Import this repo on [vercel.com/new](https://vercel.com/new) and set **Root Directory** to `proxy/vercel`. No build settings are needed for the GD proxy.
2. Set `OWN_VERCEL_PROXY` in the root `index.html` to the deployment URL (for example `https://your-project.vercel.app`). It enables both the Boomlings proxy and community API.

Or from this folder with the Vercel CLI: `npx vercel --prod`.

## Community level library

The community library stores levels created in Web Dashers and is separate from the official Geometry Dash servers. Local levels remain private until their creator uses the share button. Published levels are immediately public and searchable.

1. Add a Neon Postgres database to this Vercel project using the Vercel Marketplace. Make sure the integration provides `WEB_DASHERS_DATABASE_URL` to the project. The API also accepts `DATABASE_URL` as a fallback.
2. Set `OWN_VERCEL_PROXY` in the root `index.html` to this Vercel deployment URL. The same setting enables both the existing GD proxy and community API.
3. Redeploy the GitHub Pages site. The API creates its tables automatically the first time a library endpoint is used.

Uploads are limited to five per IP per hour; searches to 60 per minute; level downloads to 120 per minute; removal requests to five per IP per hour. IP addresses are HMAC-hashed for rate limits and are not stored directly. Exact duplicate level data is rejected.

Publishing a level returns a random private owner key, which is stored only in that browser's local storage; the database stores only its hash. The **Request Removal** button sends a message and level ID to the site's Formspree inbox (`xgobebez`) only when that owner key matches. The request does not delete the level automatically. Clearing browser data loses that key, and levels published before owner keys were added cannot pass this check. This is not an account system or full moderation queue, and creator display names remain unverified. Custom-song audio is not uploaded; players need the song cached locally or can continue without it.

The game itself remains static on GitHub Pages. Vercel function and Neon database quotas apply to the community library, so exhausting them can temporarily disable upload/search/play for shared levels without taking down the game.

## Limits

The free Hobby plan includes a monthly allowance of function calls and bandwidth. Songs are streamed through the proxy, so they use most of the bandwidth.
