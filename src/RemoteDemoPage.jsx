import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Radio,
  Send,
  ShieldAlert,
  Smartphone,
  Terminal,
  Wifi,
} from "lucide-react";
import {
  connectRemoteDemoChannel,
  DEMO_TRIGGER_CATALOG,
} from "./explore/remoteDemoBridge";

export function RemoteDemoPage({ user, onSignIn }) {
  const [peers, setPeers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [sendingId, setSendingId] = useState("");
  const [customCmd, setCustomCmd] = useState("");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const connRef = useRef(null);
  const labUrl =
    typeof window !== "undefined" ? `${window.location.origin}/lab-remote` : "https://wayora.ai.studio/lab-remote";

  useEffect(() => {
    if (!user?.id) return undefined;
    const conn = connectRemoteDemoChannel(user.id, {
      role: "controller",
      onPresence: (list) => setPeers(list),
      onAck: (ack) => {
        setLogs((prev) => [
          {
            id: `${ack.triggerId}-ack-${Date.now()}`,
            kind: "ack",
            action: ack.action,
            status: ack.status,
            detail: ack.detail,
            device: ack.deviceLabel || "Linked device",
            nativeBridge: ack.nativeBridge,
            time: new Date().toLocaleTimeString(),
          },
          ...prev.slice(0, 39),
        ]);
      },
    });
    connRef.current = conn;
    return () => {
      conn.disconnect?.();
      connRef.current = null;
    };
  }, [user?.id]);

  async function fire(item) {
    if (!connRef.current) return;
    setSendingId(item.id);
    try {
      const payload = await connRef.current.sendTrigger(item.id, {
        label: item.label,
      });
      setLogs((prev) => [
        {
          id: payload.triggerId,
          kind: "sent",
          action: item.id,
          detail: `Sent "${item.label}"`,
          device: "This controller",
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 39),
      ]);
    } finally {
      setTimeout(() => setSendingId(""), 250);
    }
  }

  return (
    <main className="remote-demo-shell" style={styles.shell}>
      <section style={styles.hero}>
        <div>
          <span style={styles.eyebrow}>UNLISTED LAB CONSOLE · /lab-remote</span>
          <h1 style={styles.title}>Remote Feature Trigger Console</h1>
          <p style={styles.sub}>
            Dispatch live demo triggers from your browser directly to any{" "}
            <strong>WAYORA Android App</strong> or web session signed into the{" "}
            same account. Triggered events are marked as{" "}
            <code>demo_trigger</code> so they stay distinct from real field data.
          </p>
        </div>

        {!user ? (
          <div style={styles.authCard}>
            <ShieldAlert size={20} color="#c5fb4b" />
            <div>
              <strong>Sign in required</strong>
              <p style={{ margin: "4px 0 0", opacity: 0.78, fontSize: 13 }}>
                Sign in with the same Google / Email account used on your Android app.
              </p>
            </div>
            <button type="button" className="primary compact" onClick={onSignIn}>
              Log in
            </button>
          </div>
        ) : (
          <div style={styles.statusBar}>
            <div style={styles.statusPill}>
              <Wifi size={14} color="#c5fb4b" />
              <span>
                Account: <strong>{user.email}</strong>
              </span>
            </div>
            <div style={styles.statusPill}>
              <Radio size={14} color={peers.length ? "#c5fb4b" : "#94a3b8"} />
              <span>
                Linked devices online: <strong>{peers.length}</strong>
              </span>
            </div>
            {peers.map((p) => (
              <div key={p.deviceId} style={styles.peerBadge}>
                <Smartphone size={13} color="#c5fb4b" />
                <span>{p.label}</span>
                <small style={{ opacity: 0.7 }}>
                  {p.nativeBridge ? "Native Bridge" : "Web"} · {p.path}
                </small>
              </div>
            ))}
            <button
              type="button"
              className="profile-editor-cancel"
              style={{ marginLeft: "auto", padding: "6px 12px", fontSize: 12 }}
              onClick={() => {
                navigator.clipboard?.writeText(labUrl).catch(() => {});
                setCopiedUrl(true);
                setTimeout(() => setCopiedUrl(false), 1800);
              }}
            >
              {copiedUrl ? "Copied Lab URL ✓" : `Copy Link (${labUrl})`}
            </button>
          </div>
        )}
        {user && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const txt = customCmd.trim();
              if (!txt || !connRef.current) return;
              await connRef.current.sendTrigger("wake_word_simulate", {
                label: `Wavy: ${txt}`,
                command: txt,
              });
              setLogs((prev) => [
                {
                  id: `custom-${Date.now()}`,
                  kind: "sent",
                  action: "wake_word_simulate",
                  detail: `Sent custom Wavy command: "${txt}"`,
                  device: "This controller",
                  time: new Date().toLocaleTimeString(),
                },
                ...prev.slice(0, 39),
              ]);
              setCustomCmd("");
            }}
            style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}
          >
            <input
              type="text"
              value={customCmd}
              onChange={(e) => setCustomCmd(e.target.value)}
              placeholder="Send any custom spoken prompt to Wavy on phone (English / Hindi / Hinglish)..."
              style={{
                flex: "1 1 260px",
                padding: "9px 12px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.14)",
                background: "rgba(5, 11, 14, 0.75)",
                color: "#f1f5f9",
                fontSize: 13,
              }}
            />
            <button type="submit" className="primary compact" disabled={!customCmd.trim()}>
              Send to Wavy
            </button>
          </form>
        )}
      </section>

      {user && (
        <div style={styles.grid}>
          <div style={styles.catalogCol}>
            {DEMO_TRIGGER_CATALOG.map((group) => (
              <section key={group.group} style={styles.groupCard}>
                <header style={styles.groupHead}>
                  <Activity size={15} color="#c5fb4b" />
                  <h2 style={styles.groupTitle}>{group.group}</h2>
                </header>
                <div style={styles.itemGrid}>
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => fire(item)}
                      disabled={sendingId === item.id}
                      style={{
                        ...styles.triggerBtn,
                        borderColor:
                          sendingId === item.id
                            ? "rgba(197,251,75,0.7)"
                            : "rgba(255,255,255,0.1)",
                      }}
                    >
                      <div style={styles.btnTop}>
                        <strong>{item.label}</strong>
                        <span style={styles.badge}>{item.badge}</span>
                      </div>
                      <p style={styles.btnDesc}>{item.desc}</p>
                      <span style={styles.btnFoot}>
                        <Send size={12} />{" "}
                        {sendingId === item.id ? "Dispatching…" : "Trigger on device"}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <aside style={styles.logCol}>
            <div style={styles.logCard}>
              <div style={styles.logHead}>
                <Terminal size={15} color="#c5fb4b" />
                <strong>Live Device Ack Feed</strong>
                {logs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLogs([])}
                    style={styles.clearBtn}
                  >
                    Clear
                  </button>
                )}
              </div>
              {logs.length === 0 ? (
                <p style={{ fontSize: 13, opacity: 0.65, margin: "12px 0 0" }}>
                  Open WAYORA on your phone (signed in as <strong>{user.email}</strong>)
                  and click any trigger on the left. Real execution ACKs from your
                  phone will appear here.
                </p>
              ) : (
                <ul style={styles.logList}>
                  {logs.map((entry) => (
                    <li
                      key={entry.id}
                      style={{
                        ...styles.logItem,
                        borderLeftColor:
                          entry.kind === "ack"
                            ? entry.status === "error"
                              ? "#f87171"
                              : "#c5fb4b"
                            : "#60a5fa",
                      }}
                    >
                      <div style={styles.logMeta}>
                        <span>
                          {entry.kind === "ack" ? (
                            <CheckCircle2
                              size={12}
                              color="#c5fb4b"
                              style={{ verticalAlign: "middle", marginRight: 4 }}
                            />
                          ) : null}
                          <strong>{entry.device}</strong> · {entry.action}
                        </span>
                        <small>{entry.time}</small>
                      </div>
                      <div style={{ fontSize: 12.5, opacity: 0.85, marginTop: 3 }}>
                        {entry.detail}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}

const styles = {
  shell: {
    maxWidth: 1320,
    margin: "0 auto",
    padding: "92px 20px 64px",
    color: "#e6edf3",
  },
  hero: {
    background: "rgba(13, 21, 27, 0.78)",
    backdropFilter: "blur(16px)",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 18,
    padding: "22px 24px",
    marginBottom: 22,
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: "0.14em",
    color: "#c5fb4b",
    fontWeight: 700,
  },
  title: {
    margin: "6px 0 8px",
    fontSize: 28,
    lineHeight: 1.15,
  },
  sub: {
    margin: 0,
    fontSize: 14,
    opacity: 0.82,
    maxWidth: 780,
    lineHeight: 1.5,
  },
  authCard: {
    marginTop: 16,
    display: "flex",
    alignItems: "center",
    gap: 14,
    flexWrap: "wrap",
    padding: "14px 16px",
    borderRadius: 12,
    background: "rgba(197,251,75,0.08)",
    border: "1px solid rgba(197,251,75,0.28)",
  },
  statusBar: {
    marginTop: 16,
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
    alignItems: "center",
  },
  statusPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    padding: "7px 12px",
    borderRadius: 999,
    background: "rgba(255,255,255,0.05)",
    border: "1px solid rgba(255,255,255,0.1)",
    fontSize: 12.5,
  },
  peerBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "7px 12px",
    borderRadius: 999,
    background: "rgba(197,251,75,0.12)",
    border: "1px solid rgba(197,251,75,0.34)",
    fontSize: 12.5,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 310px), 1fr))",
    gap: 18,
    alignItems: "start",
  },
  catalogCol: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  groupCard: {
    background: "rgba(13, 21, 27, 0.74)",
    border: "1px solid rgba(255,255,255,0.09)",
    borderRadius: 16,
    padding: 16,
  },
  groupHead: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  groupTitle: {
    margin: 0,
    fontSize: 15,
    fontWeight: 650,
  },
  itemGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
    gap: 10,
  },
  triggerBtn: {
    textAlign: "left",
    background: "rgba(255,255,255,0.035)",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 12,
    padding: "12px 13px",
    color: "#e6edf3",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  btnTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
    fontSize: 13.5,
  },
  badge: {
    fontSize: 10.5,
    fontWeight: 700,
    padding: "2px 7px",
    borderRadius: 999,
    background: "rgba(197,251,75,0.14)",
    color: "#c5fb4b",
    whiteSpace: "nowrap",
  },
  btnDesc: {
    margin: 0,
    fontSize: 12,
    opacity: 0.72,
    lineHeight: 1.4,
  },
  btnFoot: {
    marginTop: "auto",
    paddingTop: 4,
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: 11.5,
    color: "#c5fb4b",
    fontWeight: 600,
  },
  logCol: {
    position: "sticky",
    top: 84,
  },
  logCard: {
    background: "rgba(13, 21, 27, 0.82)",
    backdropFilter: "blur(16px)",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 16,
    padding: 16,
    maxHeight: "76vh",
    overflowY: "auto",
  },
  logHead: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 14,
  },
  clearBtn: {
    marginLeft: "auto",
    background: "transparent",
    border: "1px solid rgba(255,255,255,0.15)",
    color: "#cbd5e1",
    borderRadius: 8,
    padding: "3px 9px",
    fontSize: 11.5,
    cursor: "pointer",
  },
  logList: {
    listStyle: "none",
    padding: 0,
    margin: "12px 0 0",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  logItem: {
    padding: "9px 11px",
    borderRadius: 10,
    background: "rgba(255,255,255,0.035)",
    borderLeft: "3px solid #c5fb4b",
  },
  logMeta: {
    display: "flex",
    justifyContent: "space-between",
    gap: 8,
    fontSize: 12,
  },
};
