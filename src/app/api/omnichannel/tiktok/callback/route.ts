/**
 * TikTok Shop redirects sellers to this URL after authorization.
 * Token exchange is intentionally enabled in a later integration step, once
 * the TikTok app credentials and authorization contract are available.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: Request) {
  const callbackUrl = new URL(request.url);
  const hasAuthorizationResponse = callbackUrl.searchParams.has("code")
    || callbackUrl.searchParams.has("auth_code");

  if (hasAuthorizationResponse) {
    // Never echo or log authorization codes. This response makes it clear that
    // the callback URL exists while preventing an incomplete OAuth flow from
    // appearing successful or storing credentials prematurely.
    return Response.json(
      { error: "tiktok_authorization_not_configured", message: "Callback diterima. Pertukaran token TikTok Shop belum diaktifkan." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  return Response.json(
    { status: "ready", provider: "tiktok_shop", message: "Endpoint callback TikTok Shop KS25 tersedia." },
    { headers: NO_STORE_HEADERS },
  );
}
