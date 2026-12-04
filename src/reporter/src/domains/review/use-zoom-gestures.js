import { useEffect, useLayoutEffect, useRef } from 'react';
import { MAX_REVIEW_ZOOM, MIN_REVIEW_ZOOM } from './review.js';

let FIT_MODES = new Set(['fit', 'fit-width']);

// One wheel step is clamped so a mouse wheel notch (~100px) and a trackpad
// pinch (a few px per event) both feel proportional instead of jumpy.
let WHEEL_ZOOM_SPEED = 0.01;
let MAX_WHEEL_DELTA = 50;
let LINE_HEIGHT = 16;
let PAGE_HEIGHT = 800;

// Below this fitted scale, double-click jumps to actual size. Fitted views
// that are already close to it jump to 2x so the zoom is worth the click.
let ACTUAL_SIZE_THRESHOLD = 0.75;

// Double-clicks on controls keep their own meaning.
let INTERACTIVE_TARGET =
  'button, a, select, textarea, input:not([type="range"]), [contenteditable]:not([contenteditable="false"]), [role="dialog"]';

// Elements that zoom with the screenshot. A gesture over one of them anchors
// to it, so the baseline pane holds still under the pointer side by side.
let ZOOM_ANCHOR = '[data-zoom-anchor]';

let clampZoom = value =>
  Math.min(MAX_REVIEW_ZOOM, Math.max(MIN_REVIEW_ZOOM, value));

function wheelDelta(event) {
  let unit =
    event.deltaMode === 1
      ? LINE_HEIGHT
      : event.deltaMode === 2
        ? PAGE_HEIGHT
        : 1;
  return Math.max(
    -MAX_WHEEL_DELTA,
    Math.min(MAX_WHEEL_DELTA, event.deltaY * unit)
  );
}

function measureAnchor(element, point) {
  let rect = element?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  return {
    element,
    x: point.x,
    y: point.y,
    fx: (point.x - rect.left) / rect.width,
    fy: (point.y - rect.top) / rect.height,
  };
}

/**
 * Pointer zoom for the screenshot canvas.
 *
 * - Double-click toggles between the fitted view and actual size (or 2x when
 *   the fitted view is already close to actual size), and back.
 * - Pinch, or ⌘/Ctrl + scroll, zooms around the pointer. Plain scrolling still
 *   pans, so long full-page screenshots stay easy to read.
 *
 * Every gesture keeps the point under the pointer in place: the anchor is
 * recorded as a fraction of the zoomed element before the zoom changes, and
 * the scroll position is corrected once the new scale has been laid out.
 */
export function useZoomGestures({
  containerRef,
  contentRef,
  zoom,
  scale,
  onZoomChange,
  disabled = false,
}) {
  let liveScaleRef = useRef(scale);
  let anchorRef = useRef(null);
  let lastFitRef = useRef(FIT_MODES.has(zoom) ? zoom : 'fit-width');
  let gestureStartRef = useRef(null);
  let latest = useRef({ zoom, onZoomChange, enabled: false });

  useLayoutEffect(() => {
    latest.current = {
      zoom,
      onZoomChange,
      enabled: Boolean(onZoomChange) && !disabled,
    };
    if (FIT_MODES.has(zoom)) lastFitRef.current = zoom;
  }, [zoom, onZoomChange, disabled]);

  useLayoutEffect(() => {
    liveScaleRef.current = scale;
    let anchor = anchorRef.current;
    anchorRef.current = null;
    let container = containerRef.current;
    if (!anchor?.element.isConnected || !container) return;

    let rect = anchor.element.getBoundingClientRect();
    container.scrollLeft += rect.left + anchor.fx * rect.width - anchor.x;
    container.scrollTop += rect.top + anchor.fy * rect.height - anchor.y;
  }, [scale, containerRef]);

  useEffect(() => {
    let container = containerRef.current;
    if (!container) return;

    // Wheel events can arrive faster than renders. Until React commits, the
    // DOM still shows the previous scale, so measuring the anchor again lands
    // on the same content point.
    let zoomAround = (nextZoom, point, target) => {
      let element = target?.closest?.(ZOOM_ANCHOR) ?? contentRef.current;
      anchorRef.current = measureAnchor(element, point);
      latest.current.onZoomChange(nextZoom);
    };
    let zoomBy = (nextScale, point, target) => {
      let next = clampZoom(nextScale);
      if (next === liveScaleRef.current) return;
      liveScaleRef.current = next;
      zoomAround(next, point, target);
    };
    let pointOf = event => ({ x: event.clientX, y: event.clientY });

    let onWheel = event => {
      if (!latest.current.enabled || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      let factor = Math.exp(-wheelDelta(event) * WHEEL_ZOOM_SPEED);
      zoomBy(liveScaleRef.current * factor, pointOf(event), event.target);
    };

    // Safari reports trackpad pinches as gesture events instead of
    // ctrl + wheel.
    let onGestureStart = event => {
      if (!latest.current.enabled) return;
      event.preventDefault();
      gestureStartRef.current = liveScaleRef.current;
    };
    let onGestureChange = event => {
      if (!latest.current.enabled || gestureStartRef.current == null) return;
      event.preventDefault();
      zoomBy(
        gestureStartRef.current * event.scale,
        pointOf(event),
        event.target
      );
    };
    let onGestureEnd = () => {
      gestureStartRef.current = null;
    };

    let onDoubleClick = event => {
      if (!latest.current.enabled || event.target.closest?.(INTERACTIVE_TARGET))
        return;
      event.preventDefault();
      if (FIT_MODES.has(latest.current.zoom)) {
        let next = liveScaleRef.current < ACTUAL_SIZE_THRESHOLD ? 1 : 2;
        zoomBy(next, pointOf(event), event.target);
      } else {
        zoomAround(lastFitRef.current, pointOf(event), event.target);
      }
    };

    // The second press of a double-click would select the image. Cancel just
    // that press so text in the viewer stays selectable.
    let onMouseDown = event => {
      if (
        !latest.current.enabled ||
        event.detail < 2 ||
        event.target.closest?.(INTERACTIVE_TARGET)
      )
        return;
      event.preventDefault();
    };

    // React attaches wheel listeners as passive, which can't cancel the
    // browser's own page zoom, so these are native listeners.
    let options = { passive: false };
    container.addEventListener('wheel', onWheel, options);
    container.addEventListener('gesturestart', onGestureStart, options);
    container.addEventListener('gesturechange', onGestureChange, options);
    container.addEventListener('gestureend', onGestureEnd);
    container.addEventListener('dblclick', onDoubleClick);
    container.addEventListener('mousedown', onMouseDown);
    return () => {
      container.removeEventListener('wheel', onWheel, options);
      container.removeEventListener('gesturestart', onGestureStart, options);
      container.removeEventListener('gesturechange', onGestureChange, options);
      container.removeEventListener('gestureend', onGestureEnd);
      container.removeEventListener('dblclick', onDoubleClick);
      container.removeEventListener('mousedown', onMouseDown);
    };
  }, [containerRef, contentRef]);
}
