import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { ArrowRight, Menu, X } from "lucide-react";
import { CrowdCanvas } from "./crowd-canvas";

function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export type HeroThemeMode = "auto" | "light" | "dark";

export interface NavItem {
  label: string;
  href?: string;
}

export interface PartnerLogo {
  name: string;
  style: "serif" | "caps" | "mono" | "italic" | "bold" | "geometric";
}

export interface SkylineFreelanceHeroProps {
  brandName?: string;
  headlineLine1?: string;
  headlineLine2?: string;
  subheadline?: string;
  mobileSubheadline?: string;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  primaryHref?: string;
  secondaryHref?: string;
  navItems?: NavItem[];
  showHeader?: boolean;
  disableBezelBlur?: boolean;
  dashboardImageUrl?: string;
  dashboardImageAlt?: string;
  skyImageUrl?: string;
  trustedByText?: string;
  partners?: PartnerLogo[];
  tiltAngle?: number;
  theme?: HeroThemeMode;
  onPrimaryCtaClick?: () => void;
  onSecondaryCtaClick?: () => void;
  className?: string;
  children?: React.ReactNode;
}

const DEFAULT_NAV_ITEMS: NavItem[] = [
  { label: "Route Map", href: "/explore" },
  { label: "Features", href: "#launch-film" },
  { label: "Core Idea", href: "#app-frame" },
  { label: "FAQS", href: "#faq" },
];

const DEFAULT_PARTNERS: PartnerLogo[] = [
  { name: "Overture Maps", style: "bold" },
  { name: "NAMMA METRO", style: "caps" },
  { name: "BMTC GTFS", style: "mono" },
  { name: "OpenStreetMap", style: "serif" },
  { name: "Open-Meteo", style: "italic" },
  { name: "MapLibre GL", style: "geometric" },
];

const SMOOTH_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const SCROLL_SCRUB_DISTANCE = 360;

function VolumetricCloudBank({
  side,
  fillClass,
  highlightClass,
  shadeClass,
  uid,
}: {
  side: "left" | "right";
  fillClass: string;
  highlightClass: string;
  shadeClass: string;
  uid: string;
}) {
  const blurId = `cloud-blur-${side}-${uid}`;
  const isRight = side === "right";

  return (
    <svg
      viewBox="0 0 560 320"
      fill="none"
      aria-hidden="true"
      className={cn("h-full w-full select-none", isRight && "-scale-x-100")}
    >
      <defs>
        <filter id={blurId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="24" />
        </filter>
      </defs>
      <g filter={`url(#${blurId})`} className={shadeClass}>
        <ellipse cx="165" cy="236" rx="185" ry="42" />
        <ellipse cx="320" cy="244" rx="165" ry="34" />
      </g>
      <g filter={`url(#${blurId})`} className={fillClass}>
        <ellipse cx="85" cy="182" rx="125" ry="58" />
        <ellipse cx="190" cy="158" rx="140" ry="64" />
        <ellipse cx="305" cy="186" rx="130" ry="52" />
        <ellipse cx="410" cy="214" rx="115" ry="40" />
        <ellipse cx="230" cy="212" rx="235" ry="46" />
      </g>
      <g filter={`url(#${blurId})`} className={highlightClass}>
        <ellipse cx="178" cy="134" rx="92" ry="38" />
        <ellipse cx="282" cy="162" rx="84" ry="32" />
        <ellipse cx="90" cy="158" rx="78" ry="32" />
      </g>
    </svg>
  );
}

function PartnerWordmark({
  partner,
  monoBadgeTextClass,
}: {
  partner: PartnerLogo;
  monoBadgeTextClass: string;
}) {
  switch (partner.style) {
    case "caps":
      return (
        <span className="inline-flex items-center text-[15px] font-bold tracking-[0.06em] uppercase sm:text-[16px]">
          {partner.name}
        </span>
      );
    case "mono":
      return (
        <span className="inline-flex items-center gap-2 font-mono text-[13.5px] font-medium tracking-[0.08em] uppercase sm:text-[14.5px]">
          <span className="inline-flex h-[20px] w-[20px] items-center justify-center rounded-[5px] bg-current text-[11px] font-bold leading-none">
            <span className={monoBadgeTextClass}>B</span>
          </span>
          {partner.name}
        </span>
      );
    case "serif":
      return (
        <span className="inline-flex items-center gap-2 text-[16px] font-semibold tracking-[-0.02em] sm:text-[17px]">
          {partner.name}
        </span>
      );
    case "italic":
      return (
        <span className="inline-flex items-center text-[16px] font-medium italic tracking-[-0.015em] sm:text-[17px]">
          {partner.name}
        </span>
      );
    case "geometric":
      return (
        <span className="inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em] sm:text-[16px]">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <rect
              x="10"
              y="1.5"
              width="12"
              height="12"
              rx="2.5"
              transform="rotate(45 10 1.5)"
              fill="currentColor"
            />
            <circle cx="10" cy="10" r="2.5" className={cn("fill-current", monoBadgeTextClass)} />
          </svg>
          {partner.name}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-2 text-[16px] font-semibold tracking-[-0.02em] sm:text-[17px]">
          {partner.name}
        </span>
      );
  }
}

export const SkylineFreelanceHero = React.forwardRef<
  HTMLElement,
  SkylineFreelanceHeroProps
>(function SkylineFreelanceHero(
  {
    brandName = "WAYORA",
    headlineLine1 = "Read the street",
    headlineLine2 = "before your first step",
    subheadline = "Check open storefronts, lighting, and real movement for the exact minute you pass through—then pick between high-activity corridors and faster alternatives without digging through menus.",
    mobileSubheadline,
    primaryCtaLabel = "Compare routes now",
    secondaryCtaLabel = "Preview Android app",
    primaryHref = "/explore",
    secondaryHref = "#launch-film",
    navItems = DEFAULT_NAV_ITEMS,
    showHeader = false,
    disableBezelBlur = true,
    dashboardImageUrl = "",
    dashboardImageAlt = "Interactive 3D street corridor diorama",
    skyImageUrl = "",
    trustedByText = "Live passing-time street intelligence built on open mobility signals",
    partners = DEFAULT_PARTNERS,
    tiltAngle = 20,
    theme = "dark",
    onPrimaryCtaClick,
    onSecondaryCtaClick,
    className,
    children,
  },
  ref
) {
  const reducedMotion = Boolean(useReducedMotion());
  const uid = useId().replace(/:/g, "");
  const navPillLayoutId = `nav-pill-${uid}`;
  const dashboardRef = useRef<HTMLDivElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);

  const [isScrolled, setIsScrolled] = useState(false);
  const [activeNav, setActiveNav] = useState<string>("");
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [isMobileHero, setIsMobileHero] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 639px)").matches : false
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobileHero(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const clampedTilt = Math.max(
    0,
    Math.min(35, Number.isFinite(tiltAngle) ? tiltAngle : 20)
  );
  const rawScrollProgress = useMotionValue(0);
  const smoothScrollProgress = useSpring(rawScrollProgress, {
    stiffness: 180,
    damping: 28,
    mass: 0.45,
  });

  const dashboardRotateX = useTransform(
    smoothScrollProgress,
    [0, 1],
    reducedMotion ? [0, 0] : [clampedTilt, 0]
  );
  const dashboardScale = useTransform(
    smoothScrollProgress,
    [0, 1],
    reducedMotion ? [1, 1] : [0.92, 1]
  );
  const dashboardTranslateY = useTransform(
    smoothScrollProgress,
    [0, 1],
    reducedMotion ? [0, 0] : [18, 0]
  );
  const mobileCopyY = useTransform(
    smoothScrollProgress,
    [0, 1],
    isMobileHero && !reducedMotion ? [64, -20] : [0, 0]
  );
  const bezelSheenOpacity = useTransform(
    smoothScrollProgress,
    [0, 1],
    reducedMotion ? [0.18, 0.18] : [0.75, 0.2]
  );
  const cloudFarY = useTransform(
    smoothScrollProgress,
    [0, 1],
    reducedMotion ? [0, 0] : [0, -26]
  );
  const cloudNearY = useTransform(
    smoothScrollProgress,
    [0, 1],
    reducedMotion ? [0, 0] : [0, -54]
  );

  const isLight = theme === "light";

  useEffect(() => {
    setImgError(false);
  }, [dashboardImageUrl]);

  useEffect(() => {
    const updateScrollState = () => {
      const windowY = typeof window !== "undefined" ? window.scrollY : 0;
      let ancestorY = 0;
      let parent = sectionRef.current?.parentElement ?? null;
      while (parent) {
        if (parent.scrollTop > 0) {
          ancestorY = Math.max(ancestorY, parent.scrollTop);
        }
        parent = parent.parentElement;
      }

      const activeScrollY = Math.max(windowY, ancestorY);
      setIsScrolled(activeScrollY > 40);

      const progress = Math.max(
        0,
        Math.min(1, activeScrollY / SCROLL_SCRUB_DISTANCE)
      );
      rawScrollProgress.set(progress);
    };

    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState, { passive: true });
    document.addEventListener("scroll", updateScrollState, {
      passive: true,
      capture: true,
    });
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
      document.removeEventListener("scroll", updateScrollState, {
        capture: true,
      });
    };
  }, [rawScrollProgress]);

  const setMergedRef = (node: HTMLElement | null) => {
    sectionRef.current = node;
    if (typeof ref === "function") {
      ref(node);
    } else if (ref) {
      ref.current = node;
    }
  };

  const handleSecondaryClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onSecondaryCtaClick?.();
    if (secondaryHref && secondaryHref.startsWith("#")) {
      const target = document.getElementById(secondaryHref.slice(1));
      if (target) {
        e.preventDefault();
        target.scrollIntoView({
          behavior: reducedMotion ? "auto" : "smooth",
          block: "start",
        });
      }
    }
  };

  const tokens = useMemo(() => {
    if (isLight) {
      return {
        root: "bg-[#f9f8f8] text-[#171617]",
        skyLayer:
          "bg-[linear-gradient(180deg,#98bce1_0%,#a8c6e4_28%,#bdd3e6_54%,#d8dce0_78%,#e9e2da_100%)]",
        skyImgOpacity: "opacity-40 mix-blend-screen",
        cloudFarFill: "fill-white/70",
        cloudFarHighlight: "fill-white/85",
        cloudFarShade: "fill-[#c9daec]/65",
        cloudNearFill: "fill-white/92",
        cloudNearHighlight: "fill-white",
        cloudNearShade: "fill-[#bfd4ea]/60",
        navPillScrolled:
          "bg-white/85 border-white/90 ring-1 ring-black/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_12px_36px_-10px_rgba(15,23,42,0.14)]",
        navLink: "text-[#242326]/85 hover:text-[#111011]",
        navLinkActive: "text-[#111011]",
        navHoverPill:
          "bg-white/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]",
        brandText: "text-[#161516]",
        headline: "text-[#141314]",
        subheadline: "text-[#353940]",
        primaryBtn:
          "bg-gradient-to-b from-[#312d2f] via-[#1d1a1b] to-[#110f10] text-white border border-[#3a3638]/70 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.28),0_12px_28px_-8px_rgba(18,16,17,0.52)] hover:from-[#3a3538] hover:via-[#242022] hover:to-[#161314]",
        primarySheen:
          "bg-gradient-to-r from-transparent via-white/25 to-transparent",
        secondaryBtn:
          "bg-white/65 text-[#181617] border border-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_8px_24px_-10px_rgba(15,23,42,0.14)] hover:bg-white/90",
        frameBezel:
          "bg-white/55 border-white/85 ring-1 ring-black/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_-8px_36px_-18px_rgba(15,23,42,0.16)]",
        frameInner: "bg-white border-zinc-200/85",
        trustedSection: "bg-[#f9f8f8]",
        trustedCaption: "text-[#6b6b70]",
        partnerText: "text-[#68686d]",
        monoBadgeText: "text-[#f9f8f8]",
        marqueeFadeLeft:
          "bg-gradient-to-r from-[#f9f8f8] via-[#f9f8f8]/85 to-transparent",
        marqueeFadeRight:
          "bg-gradient-to-l from-[#f9f8f8] via-[#f9f8f8]/85 to-transparent",
        drawer: "bg-white/95 border-zinc-200/90",
      };
    }

    return {
      root: "bg-[#090c0a] text-[#f4f6f1]",
      skyLayer:
        "bg-[radial-gradient(ellipse_78%_54%_at_50%_0%,rgba(44,78,62,0.34)_0%,rgba(19,33,26,0.22)_46%,transparent_78%),linear-gradient(180deg,#0a110e_0%,#0d1712_38%,#0e1813_64%,#090c0a_100%)]",
      skyImgOpacity: "opacity-15 mix-blend-luminosity",
      cloudFarFill: "fill-emerald-100/[0.045]",
      cloudFarHighlight: "fill-lime-100/[0.065]",
      cloudFarShade: "fill-black/45",
      cloudNearFill: "fill-emerald-50/[0.055]",
      cloudNearHighlight: "fill-white/[0.075]",
      cloudNearShade: "fill-black/50",
      navPillScrolled:
        "bg-zinc-900/85 border-zinc-700/70 ring-1 ring-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_14px_40px_-10px_rgba(0,0,0,0.65)]",
      navLink: "text-zinc-300 hover:text-white",
      navLinkActive: "text-white",
      navHoverPill: "bg-white/[0.09]",
      brandText: "text-zinc-50",
      headline: "text-[#f6f8f4]",
      subheadline: "text-[#d0dbd4]",
      primaryBtn:
        "bg-gradient-to-b from-[#d9f99d] via-[#c5f36a] to-[#a6dd42] text-[#0c120d] border border-[#e3fc9d]/75 font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_14px_32px_-8px_rgba(197,243,106,0.32)] hover:from-[#e4fba9] hover:to-[#b5ea4f]",
      primarySheen:
        "bg-gradient-to-r from-transparent via-white/45 to-transparent",
      secondaryBtn:
        "bg-white/[0.07] text-[#f4f6f1] border border-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_8px_24px_-10px_rgba(0,0,0,0.5)] hover:bg-white/[0.13]",
      frameBezel:
        "bg-[#101815]/95 border-white/[0.14] ring-1 ring-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_-16px_54px_-18px_rgba(0,0,0,0.82)]",
      frameInner: "bg-[#090d0b] border-white/[0.1]",
      trustedSection: "bg-[#090c0a] border-t border-white/[0.06]",
      trustedCaption: "text-[#929d96]",
      partnerText: "text-[#8e9a92]",
      monoBadgeText: "text-[#090c0a]",
      marqueeFadeLeft:
        "bg-gradient-to-r from-[#090c0a] via-[#090c0a]/85 to-transparent",
      marqueeFadeRight:
        "bg-gradient-to-l from-[#090c0a] via-[#090c0a]/85 to-transparent",
      drawer: "bg-zinc-900/95 border-zinc-800",
    };
  }, [isLight]);

  const repeatedPartners = useMemo(
    () => [...partners, ...partners],
    [partners]
  );

  const headlineLine1Words = useMemo(
    () => headlineLine1.trim().split(/\s+/).filter(Boolean),
    [headlineLine1]
  );
  const headlineLine2Words = useMemo(
    () => headlineLine2.trim().split(/\s+/).filter(Boolean),
    [headlineLine2]
  );
  const activeSubheadline =
    isMobileHero && mobileSubheadline ? mobileSubheadline : subheadline;
  const subheadlineWords = useMemo(
    () => activeSubheadline.trim().split(/\s+/).filter(Boolean),
    [activeSubheadline]
  );

  const highlightedNav = hoveredNav ?? activeNav;

  return (
    <section
      ref={setMergedRef}
      aria-label={`${brandName} hero`}
      className={cn(
        "skyline-hero relative w-full overflow-x-clip antialiased",
        tokens.root,
        className
      )}
    >
      <style>{`
        @keyframes skyline-marquee-${uid} {
          0% { transform: translate3d(0, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        .skyline-marquee-track-${uid} {
          animation: skyline-marquee-${uid} 30s linear infinite;
        }
        .skyline-marquee-track-${uid}:hover {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .skyline-marquee-track-${uid} {
            animation: none;
          }
        }
      `}</style>

      {showHeader ? (
        <div className="sticky top-0 z-40 h-0 w-full overflow-visible">
          <div className="w-full px-4 pt-3 sm:px-6 sm:pt-4">
            <motion.header
              layout={!reducedMotion}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className={cn(
                "mx-auto flex items-center justify-between border backdrop-blur-md",
                isScrolled
                  ? cn(
                      "max-w-[780px] rounded-full px-3.5 py-2 sm:px-5",
                      tokens.navPillScrolled
                    )
                  : "max-w-[1160px] rounded-full border-transparent bg-transparent px-2 py-2.5 backdrop-blur-none"
              )}
            >
              <a
                href="#top"
                className={cn(
                  "inline-flex items-center gap-2 rounded-full px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400",
                  tokens.brandText
                )}
              >
                <span className="text-[17px] font-bold tracking-[-0.03em]">
                  {brandName}
                </span>
              </a>

              <nav
                aria-label="Primary navigation"
                onMouseLeave={() => setHoveredNav(null)}
                className="hidden items-center gap-0.5 md:flex"
              >
                {navItems.map((item) => {
                  const isHighlighted = highlightedNav === item.label;
                  return (
                    <a
                      key={item.label}
                      href={item.href || "#top"}
                      onMouseEnter={() => setHoveredNav(item.label)}
                      onFocus={() => setHoveredNav(item.label)}
                      onBlur={() => setHoveredNav(null)}
                      onClick={() => setActiveNav(item.label)}
                      className={cn(
                        "relative rounded-full px-3.5 py-1.5 text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400",
                        isHighlighted ? tokens.navLinkActive : tokens.navLink
                      )}
                    >
                      {isHighlighted && (
                        <motion.span
                          layoutId={reducedMotion ? undefined : navPillLayoutId}
                          transition={{
                            type: "spring",
                            stiffness: 420,
                            damping: 34,
                          }}
                          aria-hidden="true"
                          className={cn(
                            "pointer-events-none absolute inset-0 rounded-full",
                            tokens.navHoverPill
                          )}
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </a>
                  );
                })}
              </nav>

              <div className="flex items-center gap-2">
                <a
                  href={primaryHref}
                  onClick={onPrimaryCtaClick}
                  className={cn(
                    "skyline-cta-primary group relative hidden overflow-hidden rounded-full px-5 py-2 text-[13.5px] font-medium transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.985] md:inline-flex",
                    tokens.primaryBtn
                  )}
                >
                  <span className="relative z-10">{primaryCtaLabel}</span>
                </a>

                <button
                  type="button"
                  aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className={cn(
                    "inline-flex h-9 w-9 items-center justify-center rounded-full md:hidden",
                    tokens.secondaryBtn
                  )}
                >
                  {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </button>
              </div>
            </motion.header>

            <AnimatePresence>
              {mobileMenuOpen && (
                <motion.div
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                  className={cn(
                    "mx-auto mt-2 max-w-[780px] rounded-2xl border p-3 shadow-lg md:hidden",
                    tokens.drawer
                  )}
                >
                  <div className="flex flex-col gap-1">
                    {navItems.map((item) => (
                      <a
                        key={item.label}
                        href={item.href || "#top"}
                        onClick={() => {
                          setActiveNav(item.label);
                          setMobileMenuOpen(false);
                        }}
                        className={cn(
                          "w-full rounded-xl px-3.5 py-2 text-left text-[14px] font-medium",
                          activeNav === item.label ? tokens.navLinkActive : tokens.navLink
                        )}
                      >
                        {item.label}
                      </a>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      ) : null}

      {/* Atmospheric Multi-Layer Backdrop */}
      <div
        className={cn(
          "relative w-full overflow-hidden",
          showHeader ? "pt-[76px]" : "pt-[68px] sm:pt-[92px]",
          tokens.skyLayer
        )}
      >
        {skyImageUrl ? (
          <img
            src={skyImageUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            style={{
              maskImage:
                "linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.65) 65%, rgba(0,0,0,0) 100%)",
              WebkitMaskImage:
                "linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.65) 65%, rgba(0,0,0,0) 100%)",
            }}
            className={cn(
              "pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-center",
              tokens.skyImgOpacity
            )}
          />
        ) : null}

        {/* Subtle Architectural Spotlight & Corridor Grid Atmosphere */}
        <div
          aria-hidden="true"
          className="skyline-hero__gridbg pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[540px] bg-[radial-gradient(ellipse_62%_48%_at_50%_18%,rgba(197,243,106,0.085),rgba(52,211,153,0.04)_48%,transparent_78%)]"
        />

        {/* Far Volumetric Cloud Mist */}
        <motion.div
          aria-hidden="true"
          style={{ y: cloudFarY }}
          className="pointer-events-none absolute inset-x-0 top-12 z-[1] mx-auto max-w-[1680px]"
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0.75 } : { opacity: 0, x: -36 }}
            animate={{ opacity: 0.75, x: 0 }}
            transition={{ duration: 0.95, delay: 0.04, ease: SMOOTH_EASE }}
            className="absolute -left-36 top-4 h-[260px] w-[480px] sm:-left-16 sm:h-[320px] sm:w-[590px]"
          >
            <VolumetricCloudBank
              side="left"
              fillClass={tokens.cloudFarFill}
              highlightClass={tokens.cloudFarHighlight}
              shadeClass={tokens.cloudFarShade}
              uid={`far-${uid}`}
            />
          </motion.div>
          <motion.div
            initial={reducedMotion ? { opacity: 0.75 } : { opacity: 0, x: 36 }}
            animate={{ opacity: 0.75, x: 0 }}
            transition={{ duration: 0.95, delay: 0.08, ease: SMOOTH_EASE }}
            className="absolute -right-36 top-0 h-[270px] w-[500px] sm:-right-16 sm:h-[330px] sm:w-[600px]"
          >
            <VolumetricCloudBank
              side="right"
              fillClass={tokens.cloudFarFill}
              highlightClass={tokens.cloudFarHighlight}
              shadeClass={tokens.cloudFarShade}
              uid={`far-${uid}`}
            />
          </motion.div>
        </motion.div>

        {/* Near Cumulus Mist Plane */}
        <motion.div
          aria-hidden="true"
          style={{ y: cloudNearY }}
          className="pointer-events-none absolute inset-x-0 top-36 z-[2] mx-auto max-w-[1680px]"
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0.85 } : { opacity: 0, x: -48 }}
            animate={{ opacity: 0.85, x: 0 }}
            transition={{ duration: 1.05, delay: 0.1, ease: SMOOTH_EASE }}
            className="absolute -left-44 top-10 h-[280px] w-[520px] sm:-left-24 sm:h-[360px] sm:w-[650px]"
          >
            <VolumetricCloudBank
              side="left"
              fillClass={tokens.cloudNearFill}
              highlightClass={tokens.cloudNearHighlight}
              shadeClass={tokens.cloudNearShade}
              uid={`near-${uid}`}
            />
          </motion.div>
          <motion.div
            initial={reducedMotion ? { opacity: 0.85 } : { opacity: 0, x: 48 }}
            animate={{ opacity: 0.85, x: 0 }}
            transition={{ duration: 1.05, delay: 0.14, ease: SMOOTH_EASE }}
            className="absolute -right-44 top-6 h-[290px] w-[540px] sm:-right-24 sm:h-[370px] sm:w-[660px]"
          >
            <VolumetricCloudBank
              side="right"
              fillClass={tokens.cloudNearFill}
              highlightClass={tokens.cloudNearHighlight}
              shadeClass={tokens.cloudNearShade}
              uid={`near-${uid}`}
            />
          </motion.div>
        </motion.div>

        {/* Subtle Optical Grain */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[3] h-full w-full opacity-[0.024]"
        >
          <filter id={`sky-grain-${uid}`}>
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.8"
              numOctaves="3"
              stitchTiles="stitch"
            />
          </filter>
          <rect width="100%" height="100%" filter={`url(#sky-grain-${uid})`} />
        </svg>

        {/* Walking Street Crowd Backdrop (Calibrated to Dark & Light Wayora Palettes) */}
        <div
          aria-hidden="true"
          style={{
            maskImage:
              "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 28%, rgba(0,0,0,0.92) 56%, rgba(0,0,0,0.96) 86%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 28%, rgba(0,0,0,0.92) 56%, rgba(0,0,0,0.96) 86%, transparent 100%)",
          }}
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 z-[4] h-[470px] overflow-hidden sm:h-[590px] lg:h-[640px]",
            isLight ? "opacity-[0.58]" : "opacity-[0.5]"
          )}
        >
          <CrowdCanvas
            theme={isLight ? "light" : "dark"}
            reducedMotion={Boolean(reducedMotion)}
            className="h-full w-full"
          />
        </div>

        {/* Contrast Halo Scrim Behind Hero Copy for Crisp WCAG AA Readability */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-10 z-[5] mx-auto h-[380px] max-w-[940px] sm:h-[430px]",
            isLight
              ? "bg-[radial-gradient(ellipse_62%_58%_at_50%_44%,rgba(220,232,243,0.78)_0%,rgba(220,232,243,0.42)_58%,transparent_100%)]"
              : "bg-[radial-gradient(ellipse_62%_58%_at_50%_44%,rgba(9,12,10,0.82)_0%,rgba(9,12,10,0.46)_58%,transparent_100%)]"
          )}
        />

        {/* Hero Center Copy & Two Primary Actions */}
        <div className="skyline-hero__copy relative z-10 mx-auto max-w-[1220px] px-3.5 pb-0 pt-5 text-center sm:px-6 sm:pt-10 md:pt-12">
          <motion.div
            style={{ y: mobileCopyY }}
            className="skyline-hero__intro flex w-full flex-col items-center will-change-transform"
          >
          <h1
            className={cn(
              "skyline-hero__title mx-auto max-w-[920px] text-balance text-center font-bold",
              tokens.headline
            )}
          >
            <span className="block">
              {headlineLine1Words.map((word, idx) => (
                <React.Fragment key={`h1-l1-${idx}`}>
                  <motion.span
                    initial={
                      reducedMotion
                        ? { opacity: 1 }
                        : { opacity: 0, y: 14, filter: "blur(12px)" }
                    }
                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    transition={{
                      duration: 0.56,
                      delay: 0.1 + idx * 0.06,
                      ease: SMOOTH_EASE,
                    }}
                    className="inline-block will-change-[transform,opacity,filter]"
                  >
                    {word}
                  </motion.span>
                  {idx < headlineLine1Words.length - 1 ? " " : null}
                </React.Fragment>
              ))}
            </span>
            <span className="block">
              {headlineLine2Words.map((word, idx) => {
                const globalIdx = headlineLine1Words.length + idx;
                return (
                  <React.Fragment key={`h1-l2-${idx}`}>
                    <motion.span
                      initial={
                        reducedMotion
                          ? { opacity: 1 }
                          : { opacity: 0, y: 14, filter: "blur(12px)" }
                      }
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      transition={{
                        duration: 0.56,
                        delay: 0.1 + globalIdx * 0.06,
                        ease: SMOOTH_EASE,
                      }}
                      className="inline-block will-change-[transform,opacity,filter]"
                    >
                      {word}
                    </motion.span>
                    {idx < headlineLine2Words.length - 1 ? " " : null}
                  </React.Fragment>
                );
              })}
            </span>
          </h1>

          <p
            className={cn(
              "skyline-hero__sub mx-auto text-pretty text-center font-normal",
              tokens.subheadline
            )}
          >
            {subheadlineWords.map((word, idx) => (
              <React.Fragment key={`sub-${idx}`}>
                <motion.span
                  initial={
                    reducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: 7, filter: "blur(8px)" }
                  }
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  transition={{
                    duration: 0.42,
                    delay: 0.34 + idx * 0.02,
                    ease: SMOOTH_EASE,
                  }}
                  className="inline-block will-change-[transform,opacity,filter]"
                >
                  {word}
                </motion.span>
                {idx < subheadlineWords.length - 1 ? " " : null}
              </React.Fragment>
            ))}
          </p>

          <div className="skyline-cta-row">
            <motion.div
              initial={
                reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0, y: 12, scale: 0.96, filter: "blur(6px)" }
              }
              animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
              transition={{ duration: 0.5, delay: 0.5, ease: SMOOTH_EASE }}
            >
              <a
                href={primaryHref}
                onClick={onPrimaryCtaClick}
                className={cn(
                  "skyline-cta-primary group relative overflow-hidden transition-transform duration-200 hover:-translate-y-[1.5px] active:translate-y-0 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400",
                  tokens.primaryBtn
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-y-0 -left-full w-1/2 -skew-x-12 transition-transform duration-700 ease-out group-hover:translate-x-[340%]",
                    tokens.primarySheen
                  )}
                />
                <span className="relative z-10">{primaryCtaLabel}</span>
                <ArrowRight className="relative z-10 h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
              </a>
            </motion.div>

            <motion.div
              initial={
                reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0, y: 12, scale: 0.96, filter: "blur(6px)" }
              }
              animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
              transition={{ duration: 0.5, delay: 0.58, ease: SMOOTH_EASE }}
            >
              <a
                href={secondaryHref}
                onClick={handleSecondaryClick}
                className={cn(
                  "skyline-cta-secondary group backdrop-blur-xl transition-transform duration-200 hover:-translate-y-[1.5px] active:translate-y-0 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400",
                  tokens.secondaryBtn
                )}
              >
                <span>{secondaryCtaLabel}</span>
              </a>
            </motion.div>
          </div>
          </motion.div>

          {/* Scroll-Scrubbed 3D Perspective Showcase (Flush-Clipped into Horizon Shelf) */}
          <div
            ref={dashboardRef}
            style={{ perspective: "1200px" }}
            className="skyline-bezel-wrap mx-auto -mb-[2px] max-w-[1140px]"
          >
            <motion.div
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.65, delay: 0.22, ease: SMOOTH_EASE }}
              style={{
                rotateX: dashboardRotateX,
                scale: dashboardScale,
                y: dashboardTranslateY,
                transformOrigin: "50% 100%",
                transformStyle: "preserve-3d",
                willChange: "transform",
              }}
              className={cn(
                "relative rounded-t-[24px] rounded-b-none border border-b-0 p-2.5 pb-0 sm:rounded-t-[28px] sm:p-3 sm:pb-0",
                !disableBezelBlur && "backdrop-blur-md",
                tokens.frameBezel
              )}
            >
              <motion.div
                aria-hidden="true"
                style={{ opacity: bezelSheenOpacity }}
                className="pointer-events-none absolute inset-x-4 top-0 h-[1px] bg-gradient-to-r from-transparent via-[#c5f36a]/70 to-transparent"
              />

              <div
                className={cn(
                  "relative min-h-0 w-full overflow-hidden rounded-t-[17px] rounded-b-none border border-b-0 sm:min-h-[580px] sm:rounded-t-[19px]",
                  tokens.frameInner
                )}
              >
                {children ? (
                  children
                ) : dashboardImageUrl && !imgError ? (
                  <img
                    src={dashboardImageUrl}
                    alt={dashboardImageAlt}
                    loading="eager"
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full min-h-[480px] items-center justify-center p-8 text-sm text-zinc-400">
                    {dashboardImageAlt}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        </div>
      </div>

      {/* Crisp Horizon Shelf & Partner / Signal Strip */}
      <div
        className={cn(
          "relative z-20 w-full py-8 sm:py-14",
          tokens.trustedSection
        )}
      >
        <div className="mx-auto max-w-[820px] px-4 text-center sm:px-6">
          <p
            className={cn(
              "text-[13px] sm:text-[13.5px] font-medium tracking-[-0.01em] tabular-nums",
              tokens.trustedCaption
            )}
          >
            {trustedByText}
          </p>

          <div className="relative mt-4 sm:mt-5 overflow-hidden">
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-y-0 left-0 z-10 w-10 sm:w-32",
                tokens.marqueeFadeLeft
              )}
            />
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-y-0 right-0 z-10 w-10 sm:w-32",
                tokens.marqueeFadeRight
              )}
            />

            <div
              className={cn(
                "flex w-max items-center gap-10 sm:gap-12",
                `skyline-marquee-track-${uid}`,
                tokens.partnerText
              )}
            >
              {repeatedPartners.map((partner, idx) => (
                <div
                  key={`${partner.name}-${idx}`}
                  className="flex shrink-0 items-center select-none opacity-85 transition-opacity duration-200 hover:opacity-100"
                >
                  <PartnerWordmark
                    partner={partner}
                    monoBadgeTextClass={tokens.monoBadgeText}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});

SkylineFreelanceHero.displayName = "SkylineFreelanceHero";

export { SkylineFreelanceHero as component, SkylineFreelanceHero as Component };
export default SkylineFreelanceHero;
