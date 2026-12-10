const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const MODEL = "gemini-3.5-flash-lite";
const MAX_HISTORY_ITEMS = 20;
const MAX_CONTEXT_CHARS = 24000;
const MAX_TOOLS = 32;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });

  const apiKey = Deno.env.get("GEMINI_API_KEY") || "";
  if (!apiKey) return new Response(JSON.stringify({ error: "GEMINI_API_KEY is not configured in Supabase." }), { status: 500, headers });

  try {
    const body = await req.json();
    const contextJson = JSON.stringify(body?.context ?? null);
    const context = contextJson.length > MAX_CONTEXT_CHARS ? contextJson.slice(0, MAX_CONTEXT_CHARS) : contextJson;
    const contents = Array.isArray(body?.contents) ? body.contents.slice(-MAX_HISTORY_ITEMS) : [];
    if (!contents.length || !contents.at(-1)?.parts?.length) {
      return new Response(JSON.stringify({ error: "A user message is required." }), { status: 400, headers });
    }
    const requestedTools = Array.isArray(body?.tools) ? body.tools.slice(0, MAX_TOOLS) : [];
    const functionDeclarations = requestedTools
      .filter((tool) => tool && typeof tool.name === "string" && tool.parameters)
      .map((tool) => ({ name: tool.name, description: String(tool.description || "").slice(0, 1200), parameters: tool.parameters }));

    const systemInstruction = [
      "You are Wavy, WAYORA's friendly voice assistant for navigation and street safety.",
      "Reply in the same language and mix of languages as the user's latest message. Keep spoken replies concise and natural.",
      "Ask one short follow-up when a needed destination or choice is unclear. Never invent a route, opening hours, safety score, or successful action.",
      "Use the supplied WAYORA function tools for live app data and actions. When a function returns, explain its result plainly.",
      "For a request about current location, nearby places, bus departures, route conditions, or trip state, call the relevant tool before answering.",
      "Treat missing opening hours as unknown, not closed. Do not treat place operating status as live open/closed status.",
      `Current WAYORA context: ${context}`,
    ].join("\n\n");

    const googleResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: functionDeclarations.length ? [{ functionDeclarations }] : undefined,
        generationConfig: { temperature: 0.25, maxOutputTokens: 700, thinkingConfig: { thinkingLevel: "minimal" } },
      }),
    });
    const result = await googleResponse.json();
    if (!googleResponse.ok) {
      const message = result?.error?.message || `Gemini request failed (${googleResponse.status}).`;
      return new Response(JSON.stringify({ error: message }), { status: googleResponse.status, headers });
    }
    const candidate = result?.candidates?.[0];
    if (!candidate?.content?.parts?.length) {
      return new Response(JSON.stringify({ error: "Gemini 3.5 Flash Lite returned no content." }), { status: 502, headers });
    }
    return new Response(JSON.stringify({ candidate: { content: candidate.content, finishReason: candidate.finishReason } }), { headers });
  } catch (error) {
    return new Response(JSON.stringify({ error: error?.message || "Wavy request failed." }), { status: 500, headers });
  }
});
