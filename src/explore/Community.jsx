import React, { useEffect, useState } from "react";
import nearest from "@turf/nearest-point-on-line";
import { supabase } from "../supabase";
export const categories = {
  lighting: "Streetlight not working",
  footpath: "Blocked footpath",
  sidewalk: "Damaged sidewalk",
  road: "Road damage",
  construction: "Temporary construction or obstruction",
  signal: "Crossing signal not working",
  other: "Other infrastructure issue",
};
const bucket = "wayora-report-photos";
const fields =
  "id,category,description,longitude,latitude,photo_path,photo_approved,status,created_at,updated_at,expires_at";
export function useReports() {
  const [reports, set] = useState([]),
    [visible, toggle] = useState(true),
    [draft, mark] = useState(null),
    [picking, pick] = useState(false),
    [selected, select] = useState(null),
    [error, fail] = useState(""),
    [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    const c = new AbortController();
    let reading = false;
    async function read() {
      if (reading) return;
      reading = true;
      try {
        if (!supabase) {
          fail("Community service is not configured.");
          return;
        }
        const data = [];
        let error = null;
        for (let offset = 0; active; offset += 500) {
          const page = await supabase
            .from("verified_street_reports")
            .select("*")
            .order("id")
            .range(offset, offset + 499)
            .abortSignal(
              AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
            );
          error = page.error;
          if (error) break;
          data.push(...page.data);
          if (page.data.length < 500) break;
        }
        if (active) {
          set(
            error
              ? []
              : data.filter(
                  (r) =>
                    Number.isFinite(r.latitude) &&
                    Number.isFinite(r.longitude) &&
                    Math.abs(r.latitude) <= 90 &&
                    Math.abs(r.longitude) <= 180 &&
                    Date.parse(r.expires_at) > Date.now(),
                ),
          );
          fail(error ? "Verified reports are unavailable." : "");
          select(
            (current) =>
              (current && data?.find((r) => r.id === current.id)) || null,
          );
        }
      } finally {
        reading = false;
      }
    }
    read();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") read();
    }, 60000);
    return () => {
      active = false;
      c.abort();
      clearInterval(timer);
    };
  }, [revision]);
  return {
    reports,
    visible,
    toggle,
    draft,
    mark,
    picking,
    pick,
    selected,
    select,
    error,
    revision,
    refresh: () => refresh((n) => n + 1),
  };
}
async function stripPhoto(file) {
  if (
    file.size > 8 * 1024 * 1024 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw Error("Choose a JPG, PNG or WebP under 8 MB.");
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 1400 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.78),
    );
    if (!blob || blob.size > 2097152) throw Error("Choose a smaller photo.");
    return blob;
  } finally {
    img.close();
  }
}
function Photo({ path, reportId }) {
  const [url, set] = useState("");
  useEffect(() => {
    let active = true;
    set("");
    if (path) {
      const lookup = reportId
        ? supabase.functions.invoke("verified-report-photo", {
            body: { id: reportId },
          })
        : supabase.storage.from(bucket).createSignedUrl(path, 90);
      lookup.then(({ data }) => {
        if (active) set(data?.signedUrl || data?.url || "");
      });
    }
    return () => {
      active = false;
    };
  }, [path, reportId]);
  return url ? (
    <img
      alt="Street condition submitted for review"
      src={url}
      style={{ maxWidth: "100%", maxHeight: 180 }}
    />
  ) : null;
}
export function ReportInfo({ r, close }) {
  const days = Math.floor((Date.now() - Date.parse(r.created_at)) / 86400000);
  return (
    <section className="place-info">
      <button onClick={close} aria-label="Close observation">
        ×
      </button>
      <small>Verified community observation</small>
      <h3>{categories[r.category]}</h3>
      <p>{r.description}</p>
      <small>
        Reported {days === 0 ? "today" : days + " days ago"} · Updated{" "}
        {new Date(r.updated_at).toLocaleDateString()}
      </small>
      <Photo path={r.photo_path} reportId={r.id} />
    </section>
  );
}
export function Community({ map, route, user, login }) {
  const [form, show] = useState(false),
    [confirmed, confirm] = useState(false),
    [message, note] = useState(""),
    [busy, work] = useState(false),
    [mine, own] = useState([]),
    [mod, moderator] = useState(false),
    [queue, list] = useState([]),
    [reviewing, review] = useState(null),
    [photoOK, approve] = useState(false),
    [moderating, manage] = useState(false);
  useEffect(() => {
    confirm(false);
  }, [map.draft]);
  useEffect(() => {
    let active = true;
    if (user && supabase) {
      (async () => {
        const { data: role } = await supabase.rpc("wayora_moderator");
        if (!active) return;
        moderator(role === true);
        const { data, error } = await supabase
          .from("street_reports")
          .select(fields)
          .order("created_at", { ascending: false })
          .limit(150);
        if (active) {
          if (error) note("Community submissions are unavailable.");
          else if (role) list(data || []);
          else own(data || []);
        }
      })();
    }
    return () => {
      active = false;
    };
  }, [user?.id, map.revision]);
  async function submit(e) {
    e.preventDefault();
    if (!confirmed || !map.draft || !user || busy) return;
    const target = e.currentTarget,
      f = new FormData(target);
    work(true);
    try {
      const file = f.get("photo");
      let path = null;
      if (file?.size) {
        const blob = await stripPhoto(file);
        path = crypto.randomUUID() + ".jpg";
        const u = await supabase.storage
          .from(bucket)
          .upload(path, blob, { contentType: "image/jpeg" });
        if (u.error) throw u.error;
      }
      const { error } = await supabase.from("street_reports").insert({
        category: f.get("category"),
        description: f.get("description").trim(),
        longitude: map.draft[0],
        latitude: map.draft[1],
        photo_path: path,
      });
      if (error) throw error;
      target.reset();
      map.mark(null);
      map.pick(false);
      show(false);
      map.refresh();
      note("Submitted for moderation. Your report is pending review.");
    } catch (e) {
      note(e.message || "Submission failed. Try again.");
    } finally {
      work(false);
    }
  }
  async function decide(decision) {
    work(true);
    try {
      const { error } = await supabase.rpc("moderate_street_report", {
        report: reviewing.id,
        decision,
        approve_photo: photoOK,
      });
      if (error) throw error;
      review(null);
      map.mark(null);
      map.refresh();
      note("Moderation decision saved.");
    } catch (e) {
      note(e.message);
    } finally {
      work(false);
    }
  }
  const nearby = route
    ? map.reports
        .map((r) => ({
          r,
          snap: nearest(route.line, [r.longitude, r.latitude]).properties,
        }))
        .filter(({ snap }) => snap.dist <= 0.12)
        .sort((a, b) => a.snap.location - b.snap.location)
    : [];
  return (
    <details className="community-panel">
      <summary>Community street observations</summary>
      <label>
        <input
          type="checkbox"
          checked={map.visible}
          onChange={(e) => {
            map.toggle(e.target.checked);
            map.select(null);
          }}
        />
        Verified reports on map
      </label>
      {map.error && <p>{map.error}</p>}
      {route && (
        <section>
          <strong>Community observations along this route</strong>
          {nearby.length ? (
            nearby.map(({ r, snap }) => (
              <button
                key={r.id}
                className="poi-entry"
                onClick={() => map.select(r)}
              >
                {categories[r.category]} · {snap.location.toFixed(1)} km from
                start · Verified · {new Date(r.created_at).toLocaleDateString()}
              </button>
            ))
          ) : (
            <p>
              {map.error
                ? "Report coverage unavailable."
                : "No current verified observations within 120 m."}
            </p>
          )}
        </section>
      )}
      <button
        className="secondary"
        onClick={() => {
          if (!user) {
            login();
            return;
          }
          show(true);
          map.pick(true);
          map.select(null);
          map.mark(null);
          note("Choose the affected point on the map.");
        }}
      >
        Report a street condition
      </button>
      {form && user && (
        <form onSubmit={submit}>
          <label>
            Category
            <select name="category">
              {Object.entries(categories).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Description
            <textarea
              name="description"
              required
              minLength={8}
              maxLength={400}
              placeholder="Describe the infrastructure issue. Leave out names and personal details."
            />
          </label>
          <label>
            Optional photo
            <input
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp"
            />
          </label>
          <small>
            Photograph the street feature. Avoid faces and number plates.
          </small>
          {map.draft && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />
              Confirm location {map.draft.map((n) => n.toFixed(5)).join(", ")}
            </label>
          )}
          <button
            type="button"
            onClick={() => {
              confirm(false);
              map.pick(true);
            }}
          >
            Choose point on map
          </button>
          <button
            className="primary"
            disabled={!confirmed || map.picking || busy}
          >
            Submit for review
          </button>
          <button
            type="button"
            onClick={() => {
              show(false);
              map.pick(false);
              map.mark(null);
            }}
          >
            Cancel
          </button>
        </form>
      )}
      {mine.length > 0 && (
        <details>
          <summary>My report statuses</summary>
          {mine.map((r) => (
            <p key={r.id}>
              {categories[r.category]} · {r.status.replace("_", " ")}
            </p>
          ))}
        </details>
      )}
      {mod && (
        <details onToggle={(e) => manage(e.currentTarget.open)}>
          <summary>Moderator review</summary>
          {moderating &&
            queue
              .filter((r) => ["verified", "pending_review"].includes(r.status))
              .map((r) => (
                <button
                  key={r.id}
                  className="poi-entry"
                  onClick={() => {
                    show(false);
                    map.pick(false);
                    review(r);
                    approve(r.photo_approved);
                    map.mark([r.longitude, r.latitude]);
                  }}
                >
                  {categories[r.category]} · {r.status}
                </button>
              ))}
          {reviewing && (
            <section>
              <p>{reviewing.description}</p>
              <small>
                Map point {reviewing.latitude}, {reviewing.longitude}
              </small>
              <Photo path={reviewing.photo_path} />
              {reviewing.photo_path && (
                <label>
                  <input
                    type="checkbox"
                    checked={photoOK}
                    onChange={(e) => approve(e.target.checked)}
                  />
                  Approve this photo for public display
                </label>
              )}
              {["verified", "resolved", "rejected"].map((status) => (
                <button
                  key={status}
                  disabled={busy}
                  onClick={() => decide(status)}
                >
                  {status === "verified"
                    ? "Verify"
                    : status === "resolved"
                      ? "Resolve"
                      : "Reject"}
                </button>
              ))}
            </section>
          )}
        </details>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
