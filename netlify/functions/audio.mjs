const SONG_HOSTS = [
  /(^|\.)ngfiles\.com$/,
  /(^|\.)newgrounds\.com$/,
  /^geometrydashfiles\.b-cdn\.net$/,
  /^geometrydashcontent\.b-cdn\.net$/,
];
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range",
  "Access-Control-Expose-Headers": "X-Nf-Request-Id",
};
const isAllowedUrl = (url) =>
  url.protocol === "https:" && SONG_HOSTS.some((host) => host.test(url.hostname));

async function fetchSong(url) {
  let current = url;
  for (let redirects = 0; redirects < 5; redirects++) {
    const response = await fetch(current, { redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("Location");
    if (!location) return response;
    const next = new URL(location, current);
    if (!isAllowedUrl(next)) {
      return new Response("not allowed", { status: 403 });
    }
    current = next;
  }
  return new Response("too many redirects", { status: 508 });
}

export default async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== "GET") {
    return new Response("method not allowed", { status: 405, headers: CORS });
  }

  let url;
  try {
    url = new URL(new URL(request.url).searchParams.get("url") || "");
  } catch {
    return new Response("bad url", { status: 400, headers: CORS });
  }
  if (!isAllowedUrl(url)) {
    return new Response("not allowed", { status: 403, headers: CORS });
  }

  let upstream;
  try {
    upstream = await fetchSong(url);
  } catch {
    return new Response("song server unreachable", { status: 502, headers: CORS });
  }
  if (!upstream.ok) {
    return new Response("song not found", { status: upstream.status, headers: CORS });
  }

  const headers = {
    ...CORS,
    "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg",
    "Cache-Control": "public, max-age=2592000",
  };
  const contentRange = upstream.headers.get("Content-Range");
  if (contentRange) headers["Content-Range"] = contentRange;
  return new Response(upstream.body, { status: upstream.status, headers });
};
