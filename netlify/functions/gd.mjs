const GD = "https://www.boomlings.com/database/";
const PAGES = new Set([
  "getGJLevels21.php",
  "downloadGJLevel22.php",
  "getGJSongInfo.php",
  "getGJDailyLevel.php",
]);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Expose-Headers": "X-Nf-Request-Id",
};

export default async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== "POST") {
    return new Response("method not allowed", { status: 405, headers: CORS });
  }

  const page = new URL(request.url).searchParams.get("page") || "";
  if (!PAGES.has(page)) {
    return new Response("not allowed", { status: 403, headers: CORS });
  }

  const body = await request.text();
  if (body.length > 2000) {
    return new Response("request too large", { status: 413, headers: CORS });
  }

  let upstream;
  try {
    upstream = await fetch(GD + page, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "",
      },
      body,
    });
  } catch {
    return new Response("GD server unreachable", { status: 502, headers: CORS });
  }

  const text = await upstream.text();
  if (/^\s*</.test(text)) {
    return new Response("blocked by the GD server", { status: 502, headers: CORS });
  }
  return new Response(text, {
    status: upstream.status,
    headers: { ...CORS, "Content-Type": "text/plain" },
  });
};
