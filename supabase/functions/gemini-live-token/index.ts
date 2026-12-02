const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";
  if (!geminiKey) {
    return new Response(
      JSON.stringify({ error: "GEMINI_API_KEY secret is not configured in Supabase." }),
      { status: 500, headers },
    );
  }
  try {
    const expireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/auth_tokens?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uses: 1,
          expireTime,
        }),
      },
    );
    const data = await res.json();
    if (!res.ok) {
      return new Response(JSON.stringify(data), { status: res.status, headers });
    }
    return new Response(JSON.stringify({ token: data.name, expireTime }), { headers });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error)?.message || "Token mint failed" }),
      { status: 500, headers },
    );
  }
});
