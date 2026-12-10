const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!authorization || !supabaseUrl || !anonKey) {
    return json({ error: "Sign in is required to send SafeTrack alerts." }, 401);
  }
  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: authorization },
  }).catch(() => null);
  if (!userResponse?.ok) return json({ error: "Sign in is required to send SafeTrack alerts." }, 401);

  const brevoKey = Deno.env.get("BREVO_API_KEY") || "";
  if (!brevoKey) return json({ error: "SafeTrack email is not configured on the server." }, 503);

  try {
    const payload = await req.json();
    const recipient = String(payload?.to?.[0]?.email || "").trim();
    const guardian = String(payload?.to?.[0]?.name || "Trusted Contact").slice(0, 120);
    const subject = String(payload?.subject || "").trim().slice(0, 180);
    const htmlContent = String(payload?.htmlContent || "");
    const textContent = String(payload?.textContent || "").slice(0, 12000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return json({ error: "A valid guardian email is required." }, 400);
    }
    if (!subject || !htmlContent || htmlContent.length > 60000) {
      return json({ error: "The SafeTrack email content is invalid." }, 400);
    }

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": brevoKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: "Wayora SafeTrack", email: "adityadav664@gmail.com" },
        to: [{ email: recipient, name: guardian }],
        subject,
        htmlContent,
        textContent,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return json({ error: result?.message || `Email delivery failed (${response.status}).` }, response.status);
    }
    return json({ messageId: result?.messageId || "" });
  } catch {
    return json({ error: "SafeTrack email delivery failed." }, 500);
  }
});
