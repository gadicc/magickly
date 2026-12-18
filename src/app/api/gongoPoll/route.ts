/** Older clients must recover their offline work before making SQL edits. */
export async function POST() {
  return Response.json(
    {
      error: "LEGACY_CLIENT_UPGRADE_REQUIRED",
      recovery: "Open this site in the current app to preserve offline work.",
    },
    {
      status: 410,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie, Authorization",
      },
    },
  );
}
