const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }

  // Option A: Metered Open Relay (Free 20 GB/mo, NO credit card required)
  const meteredDomain = (Deno.env.get("METERED_DOMAIN") || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const meteredApiKey = (Deno.env.get("METERED_API_KEY") || "").trim();
  if (meteredDomain && meteredApiKey) {
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
      );
      const data = await res.json();
      if (!res.ok) {
        return new Response(JSON.stringify(data), { status: res.status, headers });
      }
      const iceServers = Array.isArray(data) ? data : data?.iceServers || [];
      return new Response(JSON.stringify({ provider: "metered", iceServers }), { headers });
    } catch (err) {
      return new Response(
        JSON.stringify({ error: (err as Error)?.message || "Failed to fetch Metered TURN credentials" }),
        { status: 500, headers },
      );
    }
  }

  // Option B: Cloudflare Calls TURN
  const cfKeyId = (Deno.env.get("CLOUDFLARE_TURN_KEY_ID") || "").trim();
  const cfToken = (Deno.env.get("CLOUDFLARE_TURN_API_TOKEN") || "").trim();
  if (cfKeyId && cfToken) {
    try {
      const res = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 86400 }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        return new Response(JSON.stringify(data), { status: res.status, headers });
      }
      return new Response(JSON.stringify({ provider: "cloudflare", iceServers: data.iceServers || [] }), { headers });
    } catch (err) {
      return new Response(
        JSON.stringify({ error: (err as Error)?.message || "Failed to generate Cloudflare TURN credentials" }),
        { status: 500, headers },
      );
    }
  }

  return new Response(
    JSON.stringify({
      error: "Configure either METERED_DOMAIN + METERED_API_KEY or CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN in Supabase Secrets.",
    }),
    { status: 500, headers },
  );
});
