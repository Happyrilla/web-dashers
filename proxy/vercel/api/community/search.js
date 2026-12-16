import {
  checkRateLimit,
  ensureCommunitySchema,
  getDatabase,
  jsonResponse,
  normalizeText,
} from "../../lib/community.js";

const PAGE_SIZE = 20;

export function OPTIONS() {
  return jsonResponse(null, 204);
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const query = normalizeText(url.searchParams.get("q") || "", 80);
    const page = Number.parseInt(url.searchParams.get("page") || "0", 10);
    if (!Number.isSafeInteger(page) || page < 0 || page > 1_000) {
      return jsonResponse({ error: "Invalid page." }, 400);
    }

    const sql = getDatabase();
    await ensureCommunitySchema(sql);
    const rateLimit = await checkRateLimit(sql, request, "search");
    if (!rateLimit.allowed) {
      return jsonResponse(
        { error: "Search limit reached. Try again shortly." },
        429,
        { "Retry-After": String(rateLimit.retryAfter) }
      );
    }

    const pattern = `%${query}%`;
    const offset = page * PAGE_SIZE;
    const [countRows, levels] = await Promise.all([
      sql`
        SELECT COUNT(*)::integer AS total
        FROM community_levels
        WHERE ${query} = '' OR level_name ILIKE ${pattern}
      `,
      sql`
        SELECT id, level_name, creator_name, song_id, song_name,
               level_length, created_at
        FROM community_levels
        WHERE ${query} = '' OR level_name ILIKE ${pattern}
        ORDER BY created_at DESC
        LIMIT ${PAGE_SIZE} OFFSET ${offset}
      `,
    ]);

    const total = Number(countRows[0]?.total || 0);
    return jsonResponse({
      page,
      pageSize: PAGE_SIZE,
      total,
      pages: Math.ceil(total / PAGE_SIZE),
      levels: levels.map((level) => ({
        id: level.id,
        name: level.level_name,
        author: level.creator_name,
        officialSong: level.song_id < 0 ? Math.abs(level.song_id) - 1 : 0,
        customSongID: level.song_id > 0 ? String(level.song_id) : null,
        songName: level.song_name,
        length: level.level_length,
        createdAt: level.created_at,
        source: "community",
        downloads: 0,
        likes: 0,
        stars: 0,
        coins: 0,
        coinsVerified: false,
        featured: false,
        epic: 0,
      })),
    });
  } catch (error) {
    console.error("Community level search failed", error);
    return jsonResponse({ error: "The community library is temporarily unavailable." }, 503);
  }
}

export function POST() {
  return jsonResponse({ error: "Method not allowed." }, 405);
}
