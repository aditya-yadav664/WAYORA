import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, X } from "lucide-react";
import { useViewport } from "./useViewport";
import "./mobile-ui.css";

const SNAP_ORDER = ["peek", "half", "full"];

/**
 * Reusable mobile bottom sheet with drag handle, collapsed/expanded states,
 * safe-area awareness, back/close actions, and keyboard avoidance.
 */
export function MobileBottomSheet({
  open = true,
  snap = "half",
  onSnapChange,
  onClose,
  onBack,
  title = "",
  subtitle = "",
  headerExtra = null,
  peekContent = null,
  children,
  className = "",
  aboveBottomNav = true,
  noBackdrop = false,
  canClose = true,
  zIndex,
  ariaLabel,
}) {
  const { keyboardInset, isLandscape } = useViewport();
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartYRef = useRef(0);
  const sheetRef = useRef(null);
  const bodyRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setDragDeltaY(0);
    setDragging(false);
  }, [open, snap]);

  if (!open) return null;

  const effectiveSnap = SNAP_ORDER.includes(snap) ? snap : "half";
  const keyboardOpen = keyboardInset > 90;

  function cycleSnap() {
    if (!onSnapChange) return;
    if (effectiveSnap === "peek") onSnapChange("half");
    else if (effectiveSnap === "half") onSnapChange("full");
    else onSnapChange("half");
  }

  function stepDown() {
    if (!onSnapChange) {
      if (canClose) onClose?.();
      return;
    }
    if (effectiveSnap === "full") onSnapChange("half");
    else if (effectiveSnap === "half" && peekContent) onSnapChange("peek");
    else if (canClose) onClose?.();
  }

  function handlePointerDown(e) {
    if (e.target.closest("button, a, input, select, textarea")) return;
    dragStartYRef.current = e.clientY;
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e) {
    if (!dragging) return;
    const raw = e.clientY - dragStartYRef.current;
    // Allow upward drag slightly for resistance and downward drag smoothly
    const clamped = Math.max(-140, Math.min(260, raw));
    setDragDeltaY(clamped);
  }

  function handlePointerUp(e) {
    if (!dragging) return;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const dy = dragDeltaY;
    setDragDeltaY(0);

    if (dy <= -48) {
      if (effectiveSnap === "peek") onSnapChange?.("half");
      else if (effectiveSnap === "half") onSnapChange?.("full");
    } else if (dy >= 56) {
      if (effectiveSnap === "full") onSnapChange?.("half");
      else if (effectiveSnap === "half" && peekContent) onSnapChange?.("peek");
      else if (canClose) onClose?.();
    }
  }

  // Auto-scroll focused inputs slightly inside sheet when keyboard is up
  function handleBodyFocusCapture(e) {
    const target = e.target;
    if (!target || !/INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
    if (effectiveSnap !== "full" && onSnapChange) {
      onSnapChange("full");
    }
    requestAnimationFrame(() => {
      try {
        target.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch {
        /* ignore */
      }
    });
  }

  const translateStyle = dragging && dragDeltaY !== 0
    ? { transform: `translateY(${Math.max(-32, dragDeltaY)}px)` }
    : undefined;

  const bottomOffsetStyle = {
    ...(keyboardOpen ? { bottom: `${Math.max(8, keyboardInset - 2)}px`, maxHeight: `calc(100dvh - ${keyboardInset + 18}px)` } : {}),
    ...(zIndex ? { zIndex } : {}),
    ...translateStyle,
  };

  return (
    <>
      {!noBackdrop && effectiveSnap !== "peek" && canClose && (
        <div
          className="mbs-backdrop"
          style={zIndex ? { zIndex: zIndex - 1 } : undefined}
          onClick={() => (effectiveSnap === "full" && onSnapChange ? onSnapChange(peekContent ? "peek" : "half") : onClose?.())}
          aria-hidden="true"
        />
      )}
      <section
        ref={sheetRef}
        className={`mbs-sheet snap-${effectiveSnap} ${aboveBottomNav && !keyboardOpen ? "above-nav" : ""} ${isLandscape ? "landscape" : ""} ${keyboardOpen ? "kb-open" : ""} ${dragging ? "dragging" : ""} ${className}`}
        style={bottomOffsetStyle}
        role="region"
        aria-label={ariaLabel || title || "Mobile panel"}
      >
        <div
          className="mbs-handle-zone"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <button
            type="button"
            className="mbs-drag-pill"
            aria-label={effectiveSnap === "full" ? "Collapse sheet" : "Expand sheet"}
            onClick={cycleSnap}
          >
            <span aria-hidden="true" />
          </button>

          {(title || onBack || (canClose && onClose) || headerExtra || onSnapChange) && (
            <div className="mbs-head">
              <div className="mbs-head-left">
                {onBack && (
                  <button
                    type="button"
                    className="mbs-icon-btn"
                    onClick={onBack}
                    aria-label="Back"
                  >
                    <ArrowLeft size={17} />
                  </button>
                )}
                <div className="mbs-title-wrap">
                  {title && <strong className="mbs-title">{title}</strong>}
                  {subtitle && <small className="mbs-subtitle">{subtitle}</small>}
                </div>
              </div>
              <div className="mbs-head-actions">
                {headerExtra}
                {onSnapChange && (
                  <button
                    type="button"
                    className="mbs-icon-btn"
                    onClick={effectiveSnap === "full" ? stepDown : cycleSnap}
                    aria-label={effectiveSnap === "full" ? "Minimize sheet" : "Expand sheet"}
                  >
                    {effectiveSnap === "full" ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
                  </button>
                )}
                {canClose && onClose && (
                  <button
                    type="button"
                    className="mbs-icon-btn"
                    onClick={onClose}
                    aria-label="Close panel"
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
            </div>
          )}

          {peekContent && <div className="mbs-peek-slot">{peekContent}</div>}
        </div>

        <div
          ref={bodyRef}
          className="mbs-body"
          hidden={effectiveSnap === "peek" && Boolean(peekContent)}
          onFocusCapture={handleBodyFocusCapture}
        >
          {children}
        </div>
      </section>
    </>
  );
}
