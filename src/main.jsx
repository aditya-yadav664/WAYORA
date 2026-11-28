import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  Menu,
  X,
  MapPin,
  Route,
  Lightbulb,
  Users,
  Navigation,
  Eye,
  Signpost,
  Footprints,
  MessageCircle,
} from "lucide-react";
import { GoogleMap } from "./GoogleMap";
import { MapPanel } from "./Map";
import { supabase } from "./supabase";
import "./styles.css";
const nav = [
  ["Discover", "discover"],
  ["How it works", "how"],
  ["Our approach", "approach"],
  ["Community", "community"],
];
function Brand() {
  return (
    <a className="brand" href="#top" aria-label="Wayora home">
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
  return nav.map(([label, id]) => (
    <a key={id} href={"#" + id}>
      {label}
    </a>
  ));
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
  async function signWithGoogle() {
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
          redirectTo: window.location.origin + window.location.pathname,
        },
      });
      if (error) throw error;
    } catch {
      message("Could not start Google sign-in. Please try again.");
    } finally {
      working(false);
    }
  }
  async function sign(e) {
    e.preventDefault();
    if (!supabase) {
      message(
        "Account access is unavailable. The preview is open to everyone.",
      );
      return;
    }
    working(true);
    try {
      const form = new FormData(e.currentTarget);
      const { error } =
        modal === "Join the community"
          ? await supabase.auth.signUp({
              email: form.get("email"),
              password: form.get("password"),
            })
          : await supabase.auth.signInWithPassword({
              email: form.get("email"),
              password: form.get("password"),
            });
      message(
        error
          ? error.message
          : modal === "Join the community"
            ? "Check your email for any confirmation instructions."
            : "You’re logged in.",
      );
    } catch {
      message("Could not reach the account service. Please try again.");
    } finally {
      working(false);
    }
  }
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
            <a className="primary compact" href="#explorer">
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
      <main id="top">
        <section className="hero">
          <div className="wrap heroGrid">
            <div className="copy">
              <div className="eyebrow">
                <i /> A NEW PERSPECTIVE ON EVERY JOURNEY
              </div>
              <h1>
                Know more
                <br />
                than <em>the way.</em>
              </h1>
              <p>
                Every route tells a different story. Explore the streets ahead
                with community insights, location awareness, and a clearer
                understanding of the journey.
              </p>
              <div className="cta">
                <a className="primary" href="#explorer">
                  Explore the map <ArrowRight />
                </a>
                <a className="secondary" href="#how">
                  Discover how it works <ChevronDown />
                </a>
              </div>
              <small className="reassure">
                <Users size={15} /> Built around awareness. Powered by
                community.
              </small>
            </div>
            <MapPanel />
          </div>
        </section>
        <section id="discover" className="wrap section reveal">
          <div className="kicker">Discover</div>
          <h2>A route is more than a line on a map.</h2>
          <p>
            Distance and travel time are only part of the picture. WAYORA aims
            to make additional street-level information easier to understand.
          </p>
          <div className="features">
            {[
              [
                Lightbulb,
                "Street Visibility",
                "Understand available information about street lighting and visibility along the journey.",
              ],
              [
                MapPin,
                "Community Intelligence",
                "Explore location-based observations and reports contributed by the community.",
              ],
              [
                Route,
                "Informed Routes",
                "Compare route options using the information available, rather than looking at distance alone.",
              ],
            ].map(([Icon, title, desc], i) => (
              <article key={title}>
                <div className={"art art" + i}>
                  <Icon size={36} />
                  {i === 0 ? (
                    <div className="beam" />
                  ) : i === 1 ? (
                    <>
                      <MapPin />
                      <MapPin />
                    </>
                  ) : (
                    <svg viewBox="0 0 210 60">
                      <path
                        d="M0 51h50l36-39h124M0 51h80l24-21h106"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      />
                    </svg>
                  )}
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="explorer" className="band">
          <div className="wrap section reveal">
            <div className="kicker">Route explorer</div>
            <h2>See the journey differently.</h2>
            <p>
              Compare available street-level information and explore what you
              might encounter along the way.
            </p>
            <MapPanel large />
            <GoogleMap />
          </div>
        </section>
        <section id="how" className="wrap section reveal">
          <div className="kicker">How it works</div>
          <h2>Clarity at every step.</h2>
          <div className="steps">
            {[
              [
                Navigation,
                "Choose your destination",
                "Enter where you're heading and explore available route options.",
              ],
              [
                Eye,
                "Explore the information",
                "Review available street conditions, lighting information, and community reports.",
              ],
              [
                Signpost,
                "Make an informed choice",
                "Compare what is known, understand what is missing, and decide which route works for you.",
              ],
            ].map(([Icon, t, d], i) => (
              <div key={t}>
                <small>
                  0{i + 1} <Icon size={18} />
                </small>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </section>
        <section id="community" className="band">
          <div className="wrap section split reveal">
            <div className="reports">
              <small>ILLUSTRATIVE COMMUNITY REPORTS</small>
              {[
                [Lightbulb, "Streetlight outage"],
                [Route, "Road conditions"],
                [Footprints, "Blocked pathway"],
                [MessageCircle, "Other street-level concern"],
              ].map(([Icon, t]) => (
                <div key={t}>
                  <Icon />
                  <span>
                    {t}
                    <small>Community observation · Unverified</small>
                  </span>
                </div>
              ))}
            </div>
            <div>
              <div className="kicker">Community</div>
              <h2>Better street awareness starts with people.</h2>
              <p>
                Local observations can help make overlooked street conditions
                more visible. WAYORA aims to give people a place to report
                relevant issues and help build a more informed picture of their
                surroundings.
              </p>
              <button
                className="secondary"
                onClick={() => show("Join the community")}
              >
                Be part of the community <ArrowRight />
              </button>
            </div>
          </div>
        </section>
        <section id="approach" className="wrap section split reveal">
          <div>
            <div className="kicker">Our approach</div>
            <h2>
              More information.
              <br />
              Better awareness.
              <br />
              <em>No false promises.</em>
            </h2>
          </div>
          <div>
            {[
              [
                "Transparent information",
                "See what information is available and where it comes from.",
              ],
              [
                "Community with verification",
                "Community observations and verified reports should be clearly distinguishable.",
              ],
              [
                "Honest about uncertainty",
                "Missing information should never automatically be interpreted as a safe condition.",
              ],
            ].map(([t, d]) => (
              <div className="principle" key={t}>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </section>
        <section className="last">
          <div className="wrap">
            <h2>Your next journey deserves a clearer perspective.</h2>
            <p>Explore a new way to think about the streets you travel.</p>
            <a className="primary" href="#explorer">
              Explore WAYORA <ArrowRight />
            </a>
          </div>
        </section>
      </main>
      <footer className="wrap">
        <Brand />
        <p>Know more than the way.</p>
        <div className="footnav">
          <NavLinks />
          <button onClick={() => show("Privacy")}>Privacy</button>
          <button onClick={() => show("Contact")}>Contact</button>
        </div>
        <small>
          WAYORA provides location-based information and community observations
          to support informed travel decisions. It does not guarantee personal
          safety. Information may be incomplete, outdated, or unavailable.
        </small>
      </footer>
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
            The illustrative explorer works without your location. Account forms
            send your email and password to WAYORA’s Supabase authentication
            service. Google sign-in opens Google Accounts. Loading the real map
            connects your browser to Google Maps. Signing in stores a session in
            this browser.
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
          <form onSubmit={sign}>
            <button
              className="secondary google-login"
              type="button"
              disabled={busy}
              onClick={signWithGoogle}
            >
              Continue with Google
            </button>
            <span className="email-divider">or use email</span>
            <label>
              Email
              <input type="email" name="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                minLength={modal === "Join the community" ? 6 : 1}
                autoComplete={
                  modal === "Join the community"
                    ? "new-password"
                    : "current-password"
                }
                required
              />
            </label>
            <button disabled={busy} className="primary">
              {busy
                ? "Please wait…"
                : modal === "Join the community"
                  ? "Create account"
                  : "Log in"}
            </button>
          </form>
        )}
        <p role="status">{status}</p>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
