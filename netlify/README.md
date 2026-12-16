# Netlify proxy

This deploys the Geometry Dash API and optional song proxy alongside the static site. It uses no extra packages.

## Deploy

1. In Netlify, choose **Add new site** → **Import an existing project** and connect the `Happyrilla/web-dashers` GitHub repository.
2. Leave the base directory and build command blank. The included `netlify.toml` sets the publish directory and functions directory.
3. Deploy the site and copy its `https://<site-name>.netlify.app` URL.
4. In `index.html`, replace the empty value in `OWN_NETLIFY_PROXY` with that URL (no trailing slash), then commit the change to `main`. GitHub Pages will redeploy and use your Netlify proxy first.
5. Test online level search. If the proxy returns an error, the Netlify function may be out of quota or Boomlings may be rejecting Netlify's upstream connection; changing the URL alone cannot fix those cases.

Netlify has usage limits, and this proxy does not make Boomlings accept requests from a host it blocks.

## Troubleshooting

When the game shows its server-error popup, the browser console logs a `[Web Dashers] Server error diagnostics` object. Expand it and copy the report when asking for help. It includes recent proxy attempts, response statuses, CORS headers, short error previews, and recent page errors. Request body values are not logged, and common secret-like values in response previews are redacted. Browsers do not reveal response status or body for requests blocked by CORS, so those entries show the browser's network error instead.
