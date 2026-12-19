import React, { useEffect, useState } from "react";
import nearest from "@turf/nearest-point-on-line";
import { Flag } from "lucide-react";
import { supabase } from "../supabase";
import { reverse } from "./api";
import { classifyCommunityPost } from "./communityTagging";
import { placeGroups } from "./discovery";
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
          if (error || !Array.isArray(page.data)) break;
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
    }, 180000);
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
  const [openPanel, setOpenPanel] = useState(false),
    [reportKind, setReportKind] = useState("issue"),
    [form, show] = useState(false),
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
  async function publishReportToCommunity({ user, coords, categoryLabel, bodyText }) {
    let areaName = `Near ${coords[1].toFixed(3)}, ${coords[0].toFixed(3)}`;
    try {
      const rev = await reverse(coords);
      const parts = String(rev || "")
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p && !/^(bengaluru|bangalore|karnataka|india|\d{6})$/i.test(p));
      if (parts.length >= 2) areaName = `${parts[0]}, ${parts[1]}`;
      else if (parts[0]) areaName = parts[0];
    } catch {
      /* keep coordinate fallback */
    }
    const authorName =
      user?.user_metadata?.full_name ||
      user?.email?.split("@")[0] ||
      "Wayora Commuter";
    const category = classifyCommunityPost(bodyText, "Route Advisory");
    const postEntry = {
      id: `report-${Date.now()}`,
      userId: user?.id || "guest",
      authorName,
      authorGender:
        user?.user_metadata?.gender && user.user_metadata.gender !== "Prefer not to say"
          ? user.user_metadata.gender
          : "",
      areaName,
      category,
      body: `[${categoryLabel}] ${bodyText}`,
      helpfulCount: 1,
      replies: [],
      createdAt: Date.now(),
      fromStreetReport: true,
    };
    try {
      const existing = JSON.parse(localStorage.getItem("wayora_comm_posts_v2") || "[]");
      const next = [postEntry, ...(Array.isArray(existing) ? existing : [])].slice(0, 80);
      localStorage.setItem("wayora_comm_posts_v2", JSON.stringify(next));
    } catch {
      /* ignore */
    }
    if (supabase && user) {
      supabase
        .from("community_posts")
        .insert({
          user_id: user.id,
          author_name: postEntry.authorName,
          author_gender: postEntry.authorGender || "Commuter",
          area_name: postEntry.areaName,
          category: postEntry.category,
          body: postEntry.body,
          helpful_count: 1,
        })
        .catch(() => {});
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (!confirmed || !map.draft || !user || busy) return;
    const target = e.currentTarget,
      f = new FormData(target);
    const catKey = f.get("category");
    const catLabel = categories[catKey] || "Street issue";
    const desc = f.get("description").trim();
    const coords = map.draft;
    work(true);
    try {
      const file = f.get("photo");
      let path = null;
      if (file?.size) {
        try {
          const blob = await stripPhoto(file);
          path = crypto.randomUUID() + ".jpg";
          const u = await supabase.storage
            .from(bucket)
            .upload(path, blob, { contentType: "image/jpeg" });
          if (u.error) path = null;
        } catch {
          path = null;
        }
      }
      if (supabase) {
        const { error } = await supabase.from("street_reports").insert({
          category: catKey,
          description: desc,
          longitude: coords[0],
          latitude: coords[1],
          photo_path: path,
        });
        if (error && !/schema cache|could not find the table/i.test(error.message || "")) {
          throw error;
        }
      }
      await publishReportToCommunity({
        user,
        coords,
        categoryLabel: catLabel,
        bodyText: desc,
      });
      target.reset();
      map.mark(null);
      map.pick(false);
      show(false);
      map.refresh();
      note("Street report published and added to Community updates.");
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
  async function submitMissingPlace(e) {
    e.preventDefault();
    if (!confirmed || !map.draft || busy) return;
    const target = e.currentTarget;
    const f = new FormData(target);
    const placeName = f.get("name").trim();
    const cat = f.get("category");
    const notes = f.get("notes").trim();
    const coords = map.draft;
    work(true);
    try {
      if (supabase) {
        const { error } = await supabase
          .from("place_suggestions")
          .insert({
            name: placeName,
            category: cat,
            longitude: coords[0],
            latitude: coords[1],
            notes,
          });
        if (error && !/schema cache|could not find the table/i.test(error.message || "")) {
          throw error;
        }
      }
      await publishReportToCommunity({
        user,
        coords,
        categoryLabel: "Missing place added",
        bodyText: `${placeName}${notes ? ` — ${notes}` : ""}`,
      });
      target.reset();
      show(false);
      map.pick(false);
      map.mark(null);
      note("Establishment added and shared in Community updates.");
    } catch {
      note("Could not submit suggestion right now. Try again later.");
    } finally {
      work(false);
    }
  }

  return (
    <section className="report-street-card">
      <button
        type="button"
        className="report-street-cta"
        aria-expanded={openPanel}
        onClick={() => {
          const next = !openPanel;
          setOpenPanel(next);
          if (next) {
            show(true);
            map.pick(true);
            map.select(null);
            map.mark(null);
            note("Click the point on the map to pin this location.");
          } else {
            show(false);
            map.pick(false);
            map.mark(null);
            note("");
          }
        }}
      >
        <Flag size={14} />
        <span>Report a street condition</span>
      </button>

      {openPanel && (
        <div className="report-street-drawer">
          <div className="report-kind-tabs" role="tablist" aria-label="Report type">
            <button
              type="button"
              role="tab"
              aria-selected={reportKind === "issue"}
              onClick={() => setReportKind("issue")}
            >
              Street issue
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reportKind === "place"}
              onClick={() => setReportKind("place")}
            >
              Missing shop / place
            </button>
          </div>

          {reportKind === "issue" ? (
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
                  placeholder="Describe the street issue (dark stretch, broken light, blocked path). No names or personal details."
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
              {map.draft && (
                <label className="confirm-pin-check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  Confirm pin ({map.draft.map((n) => n.toFixed(4)).join(", ")})
                </label>
              )}
              <div className="report-btn-row">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    confirm(false);
                    map.pick(true);
                  }}
                >
                  Choose point on map
                </button>
                {user ? (
                  <button
                    className="primary"
                    disabled={!confirmed || map.picking || busy}
                  >
                    Submit report
                  </button>
                ) : (
                  <button type="button" className="primary" onClick={login}>
                    Log in to submit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpenPanel(false);
                    show(false);
                    map.pick(false);
                    map.mark(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitMissingPlace}>
              <label>
                Establishment name
                <input name="name" minLength={2} maxLength={120} required placeholder="e.g. Sri Lakshmi Medicals" />
              </label>
              <label>
                Category
                <select name="category">
                  {placeGroups.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Opening hours or notes
                <input name="notes" maxLength={400} placeholder="e.g. Open till 11 PM daily" />
              </label>
              {map.draft && (
                <label className="confirm-pin-check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  Confirm pin ({map.draft.map((n) => n.toFixed(4)).join(", ")})
                </label>
              )}
              <div className="report-btn-row">
                <button
                  type="button"
                  className="secondary"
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
                  Submit place
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPanel(false);
                    show(false);
                    map.pick(false);
                    map.mark(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <label className="pin-visibility-row">
            <input
              type="checkbox"
              checked={map.visible}
              onChange={(e) => {
                map.toggle(e.target.checked);
                map.select(null);
              }}
            />
            Show verified reports on map
          </label>

          {mine.length > 0 && (
            <details>
              <summary>My report statuses ({mine.length})</summary>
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
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </section>
  );
}
