import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUpRight, Menu, X } from "lucide-react";
const Explorer = React.lazy(() => import("./explore/Explorer"));
const TrafficDemo = React.lazy(() =>
  import("./TrafficDemo").then((m) => ({ default: m.TrafficDemo })),
);
const CommunityHub = React.lazy(() =>
  import("./CommunityHub").then((m) => ({ default: m.CommunityHub })),
);
import { DemoLanding } from "./DemoLanding";
import { supabase } from "./supabase";
import "./styles.css";
const nav = [
  ["Core idea", "discover"],
  ["Scoring", "formula"],
  ["How it works", "how"],
  ["Honest evidence", "community"],
];
function Brand() {
  return (
    <a className="brand" href="/#top" aria-label="Wayora home">
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <path
          fill="#c5f36a"
          d="M2 6h7l3 15 5-10h6L12 32H7zm19 18L30 5h6L22 32h-6z"
        />
      </svg>
      WAYORA
    </a>
  );
}
function NavLinks() {
  return (
    <>
      {nav.map(([label, id]) => (
        <a key={id} href={"/#" + id}>
          {label}
        </a>
      ))}
      <a href="/community" style={{ whiteSpace: "nowrap" }}>Community</a>
    </>
  );
}
function App() {
  const [open, menu] = useState(false),
    [modal, show] = useState(""),
    [status, message] = useState(""),
    [user, setUser] = useState(null),
    [busy, working] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    const sub = supabase?.auth.onAuthStateChange((_, s) => setUser(s?.user));
    const onScroll = () =>
      document.body.classList.toggle("scrolled", scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll);
    const observer = new IntersectionObserver((entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("seen");
          observer.unobserve(e.target);
        }
      }),
    );
    document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
    return () => {
      sub?.data.subscription.unsubscribe();
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  useEffect(() => {
    if (modal) {
      message("");
      dialog.current.showModal();
    }
  }, [modal]);
  async function signWithGoogle(redirectPath = window.location.pathname) {
    if (!supabase) {
      message("Google sign-in is unavailable on this site.");
      return;
    }
    working(true);
    message("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin + redirectPath,
        },
      });
      if (error) throw error;
    } catch {
      message("Could not start Google sign-in. Please try again.");
    } finally {
      working(false);
    }
  }
  const path = window.location.pathname;
  const isExplore = path === "/explore";
  const isTrafficDemo = path === "/traffic-demo";
  const isCommunity = path === "/community";
  return (
    <>
      <header>
        <div className="bar">
          <Brand />
          <nav className={open ? "opened" : ""} onClick={() => menu(false)}>
            <NavLinks />
          </nav>
          <div className="actions">
            <button className="login" onClick={() => show("Log in")}>
              {user ? "Account" : "Log in"}
            </button>
            <a className="primary compact" href="/explore">
              Explore WAYORA <ArrowUpRight />
            </a>
            <button
              className="hamb"
              aria-label="Toggle navigation"
              aria-expanded={open}
              onClick={() => menu(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {isExplore ? (
        <React.Suspense fallback={<p>Loading route explorer…</p>}>
          <Explorer user={user} login={() => show("Log in")} />
        </React.Suspense>
      ) : isTrafficDemo ? (
        <React.Suspense fallback={<p>Loading traffic sandbox…</p>}>
          <TrafficDemo />
        </React.Suspense>
      ) : isCommunity ? (
        <React.Suspense fallback={<p>Loading community hub…</p>}>
          <CommunityHub
            user={user}
            onSignIn={() => signWithGoogle("/community")}
          />
        </React.Suspense>
      ) : (
        <DemoLanding
          user={user}
          onOpenDialog={(name) => show(name)}
          onCommunityGoogleSignIn={() => signWithGoogle("/community")}
        />
      )}
      <dialog aria-label={modal} ref={dialog} onClose={() => show("")}>
        <button
          aria-label="Close dialog"
          className="close"
          onClick={() => dialog.current.close()}
        >
          <X />
        </button>
        <h3>
          {user && ["Log in", "Join the community"].includes(modal)
            ? "Your account"
            : modal}
        </h3>
        {modal === "Privacy" ? (
          <p>
            Google handles sign-in through Supabase. The route explorer sends
            selected locations to Geoapify. Opening a supported business or
            Google discovery sends the selected business search or route section
            to Google Maps. The explorer requests location on entry or when you
            ask. Live Pulse shares a selected approximate route section and
            activity category. Journey searches are held in memory. Submitted
            street reports go to Supabase for moderation. Verified reports can
            show the chosen point, description and an approved photo.
          </p>
        ) : modal === "Contact" ? (
          <p>A public contact address has not been provided for WAYORA yet.</p>
        ) : user ? (
          <>
            <p>Signed in as {user.email}</p>
            <button
              className="secondary"
              onClick={async () => {
                const { error } = await supabase.auth.signOut();
                message(error?.message || "Signed out.");
              }}
            >
              Sign out
            </button>
          </>
        ) : (
          <button
            className="secondary google-login"
            disabled={busy}
            onClick={signWithGoogle}
          >
            Continue with Google
          </button>
        )}
        <p role="status">{status}</p>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
