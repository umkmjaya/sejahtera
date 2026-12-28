// Cloudflare Pages same-origin proxy to the Railway API.
// This keeps browser requests on kbzen.pages.dev and avoids cross-origin
// preflight/CORS failures while preserving the user's Supabase bearer token.
const API_ORIGIN = "https://sejahtera-production.up.railway.app";

export async function onRequest({ request }) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("cf-connecting-ip");
  headers.delete("cf-ipcountry");

  const init = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  try {
    const upstream = await fetch(target.toString(), init);
    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete("access-control-allow-origin");
    responseHeaders.delete("access-control-allow-headers");
    responseHeaders.delete("access-control-allow-methods");
    responseHeaders.set("Cache-Control", "no-store");
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    return Response.json(
      { error: "Cloudflare tidak dapat menghubungi layanan render.", detail: String(error).slice(0, 300) },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
