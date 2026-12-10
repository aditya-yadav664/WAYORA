const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const categories = [
  "Route Advisory",
  "Safe Check-in",
  "Active Crowd",
  "Quiet / Dark Stretch",
  "Transit / Metro",
  "Companion / Escort",
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const key = Deno.env.get("GEMINI_API_KEY") || "";
  if (!key) return json({ error: "Gemini is not configured on the server." }, 503);

  try {
    const { body } = await req.json();
    const post = String(body || "").trim().slice(0, 2000);
    if (post.length < 8) return json({ category: null });
    const prompt = [
      "Classify this Bengaluru street safety community post into exactly one category:",
      categories.join(", "),
      "Rules: route advice or avoiding shortcuts = Route Advisory; personal safe arrival = Safe Check-in; busy shops or crowds = Active Crowd; dark/empty lanes or broken lights = Quiet / Dark Stretch; BMTC or Namma Metro schedules/stops = Transit / Metro; seeking a walking companion = Companion / Escort.",
      `Post: ${post}`,
      "Reply with only the exact category name.",
    ].join("\n");
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 16 },
        }),
      },
    );
    if (!response.ok) return json({ category: null });
    const result = await response.json();
    const raw = String(result?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim().toLowerCase();
    const category = categories.find((item) => item.toLowerCase() === raw) || null;
    return json({ category });
  } catch {
    return json({ category: null });
  }
});
