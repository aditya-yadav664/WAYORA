import { useEffect, useState } from "react";

/**
 * Responsive viewport & orientation hook matching WAYORA's layout breakpoints:
 * - Small phones:    320 - 374px
 * - Standard phones: 375 - 430px
 * - Large phones:    431 - 767px
 * - Tablets:         768 - 1023px
 * - Desktop:         1024px+
 */
function readViewport() {
  if (typeof window === "undefined") {
    return {
      width: 1280,
      height: 800,
      tier: "desktop",
      isMobile: false,
      isSmallPhone: false,
      isStandardPhone: false,
      isLargePhone: false,
      isTablet: false,
      isDesktop: true,
      isLandscape: true,
      isTouch: false,
      keyboardInset: 0,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isSmallPhone = width <= 374;
  const isStandardPhone = width >= 375 && width <= 430;
  const isLargePhone = width >= 431 && width <= 767;
  const isMobile = width <= 767;
  const isTablet = width >= 768 && width <= 1023;
  const isDesktop = width >= 1024;
  const isLandscape = width > height;
  const tier = isSmallPhone
    ? "small-phone"
    : isStandardPhone
      ? "standard-phone"
      : isLargePhone
        ? "large-phone"
        : isTablet
          ? "tablet"
          : "desktop";
  const isTouch =
    "ontouchstart" in window ||
    (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);
  const vv = window.visualViewport;
  const keyboardInset = vv
    ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
    : 0;
  return {
    width,
    height,
    tier,
    isMobile,
    isSmallPhone,
    isStandardPhone,
    isLargePhone,
    isTablet,
    isDesktop,
    isLandscape,
    isTouch,
    keyboardInset,
  };
}

export function useViewport() {
  const [vp, setVp] = useState(readViewport);

  useEffect(() => {
    const update = () => setVp(readViewport());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
    };
  }, []);

  return vp;
}
