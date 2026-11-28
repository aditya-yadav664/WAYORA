import { createClient } from "npm:@supabase/supabase-js@2";
const service = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers });
  const body = await req.json().catch(() => null);
  if (
    typeof body?.id !== "string" ||
    !/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(
      body.id,
    )
  )
    return new Response(null, { status: 400, headers });
  const { data } = await service
    .from("verified_street_reports")
    .select("photo_path,expires_at")
    .eq("id", body.id)
    .maybeSingle();
  if (!data?.photo_path) return new Response(null, { status: 404, headers });
  const ttl = Math.min(
    90,
    Math.floor((Date.parse(data.expires_at) - Date.now()) / 1000),
  );
  if (ttl < 1) return new Response(null, { status: 404, headers });
  const signed = await service.storage
    .from("wayora-report-photos")
    .createSignedUrl(data.photo_path, ttl);
  return Response.json(
    { url: signed.data?.signedUrl },
    { status: signed.error ? 503 : 200, headers },
  );
});
