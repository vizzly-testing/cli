import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { Alert } from '@vizzly-testing/bear-den';
import {
  ImageWithErrorBoundary,
  OnionSkinMode,
  OverlayMode,
  RegionOverlay,
  ToggleMode,
} from '@vizzly-testing/bear-den/review';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildDiffBands, readRegionBounds } from './diff-bands.js';
import { DiffGutter, scrollBandIntoView } from './diff-gutter.jsx';
import { DiffStepper } from './diff-stepper.jsx';
import { withImageVersion } from './image-url.js';
import { useZoomGestures } from './use-zoom-gestures.js';

// Space between the baseline and current panes, in screen pixels. It stays
// the same at every zoom and leaves room for the diff gutter that sits left
// of the current image.
let SIDE_BY_SIDE_GAP = 32;

let EMPTY_DIMENSIONS = {
  width: 0,
  height: 0,
  imageWidth: 0,
  imageHeight: 0,
  baselineWidth: 0,
  baselineHeight: 0,
};

/**
 * All comparison modes share one measured canvas and one zoom calculation.
 *
 * Side by side, the baseline sits left of the current image in the same
 * scroll container, and both panes zoom together. Fitting covers both: their
 * widths add up, the taller image sets the height, and the gap comes off the
 * room. Regions and the diff gutter stay in the current image's pixels.
 */
export function ScreenshotDisplay({
  comparison,
  viewMode = 'overlay',
  showDiffOverlay = true,
  showBaseline = true,
  onToggleBaseline,
  onionSkinPosition = 50,
  onOnionSkinChange,
  onDiffToggle,
  disableLoadingOverlay = false,
  zoom = 'fit-width',
  onZoomChange,
  showRegions = false,
  className = '',
}) {
  let containerRef = useRef(null);
  let imageRef = useRef(null);
  let [selectedBandId, setSelectedBandId] = useState(null);
  let [hoveredBandId, setHoveredBandId] = useState(null);
  let [imageStates, setImageStates] = useState(new Map());
  let [dimensions, setDimensions] = useState(EMPTY_DIMENSIONS);
  // Side by side needs a baseline to sit next to. Without one (a new
  // screenshot) the current image renders on its own.
  let isSideBySide =
    viewMode === 'side-by-side' && Boolean(comparison.baseline);

  useEffect(() => {
    let container = containerRef.current;
    let measure = () => {
      let images = [...imageRef.current.querySelectorAll('img')];
      let image =
        images.find(image => getComputedStyle(image).position !== 'absolute') ||
        images[0];
      if (!image?.naturalWidth) return;
      let baseline = isSideBySide
        ? container.querySelector('[data-side-by-side-pane="baseline"] img')
        : null;
      let next = {
        width: container.clientWidth,
        height: container.clientHeight,
        imageWidth: image.naturalWidth,
        imageHeight: image.naturalHeight,
        baselineWidth: baseline?.naturalWidth || 0,
        baselineHeight: baseline?.naturalHeight || 0,
      };
      setDimensions(previous =>
        Object.keys(next).every(key => previous[key] === next[key])
          ? previous
          : next
      );
    };
    let observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(imageRef.current);
    // Capture loads from images mounted when switching comparison modes.
    container.addEventListener('load', measure, true);
    measure();
    return () => {
      observer.disconnect();
      container.removeEventListener('load', measure, true);
    };
  }, [isSideBySide]);

  let markImage = useCallback((key, state) => {
    setImageStates(previous => {
      if (previous.get(key) === state) return previous;
      return new Map(previous).set(key, state);
    });
  }, []);
  let onImageLoad = useCallback(key => markImage(key, 'loaded'), [markImage]);
  let onImageError = useCallback(key => markImage(key, 'error'), [markImage]);
  let imageErrors = new Set(
    [...imageStates]
      .filter(([, state]) => state === 'error')
      .map(([key]) => key)
  );
  let screenshot = {
    id: comparison.id || comparison.signature || comparison.name,
    name: comparison.originalName || comparison.name,
  };
  let currentKey = `current-${screenshot.id}`;
  let baselineKey = `baseline-${screenshot.id}`;
  let imageUrls = {
    currentImageUrl: withImageVersion(comparison.current, comparison.timestamp),
    baselineImageUrl: withImageVersion(
      comparison.baseline,
      comparison.timestamp
    ),
    diffImageUrl: withImageVersion(comparison.diff, comparison.timestamp),
  };
  let gap = dimensions.baselineWidth ? SIDE_BY_SIDE_GAP : 0;
  let contentWidth = dimensions.imageWidth + dimensions.baselineWidth;
  let contentHeight = Math.max(
    dimensions.imageHeight,
    dimensions.baselineHeight
  );
  let fitWidth = Math.max(
    0.01,
    Math.min((dimensions.width - 40 - gap) / (contentWidth || 1), 1)
  );
  let fitScreen = Math.max(
    0.01,
    Math.min(fitWidth, (dimensions.height - 40) / (contentHeight || 1))
  );
  let scale = { fit: fitScreen, 'fit-width': fitWidth }[zoom] ?? zoom;
  useZoomGestures({
    containerRef,
    contentRef: imageRef,
    zoom,
    scale,
    onZoomChange,
  });
  let modeProps = {
    ...imageUrls,
    screenshot,
    onImageLoad,
    onImageError,
    imageErrors,
  };
  let bands = useMemo(
    () =>
      comparison.diff
        ? buildDiffBands({
            clusters: comparison.diffClusters,
            heightChange: comparison.heightChange,
          })
        : [],
    [comparison.diff, comparison.diffClusters, comparison.heightChange]
  );
  let activeId = hoveredBandId || selectedBandId;
  let regions = (comparison.diffClusters || []).flatMap((cluster, index) => {
    if (!showRegions) return [];
    let box = readRegionBounds(cluster);
    if (!box) return [];
    return [
      {
        id: String(index),
        kind: 'diff',
        x1: box.x,
        y1: box.y,
        x2: box.x + box.width,
        y2: box.y + box.height,
      },
    ];
  });
  let selectBand = band => {
    setSelectedBandId(band.id);
    scrollBandIntoView({
      container: containerRef.current,
      image: imageRef.current,
      band,
      imageHeight: dimensions.imageHeight,
    });
  };

  let viewer;
  if (viewMode === 'toggle' && comparison.baseline) {
    viewer = (
      <ToggleMode
        {...modeProps}
        showBaseline={showBaseline}
        onToggle={onToggleBaseline}
        baselineImageLoaded={imageStates.get(baselineKey) === 'loaded'}
        currentImageLoaded={imageStates.get(currentKey) === 'loaded'}
        baselineImageError={imageErrors.has(baselineKey)}
        currentImageError={imageErrors.has(currentKey)}
        setBaselineImageLoaded={() => onImageLoad(baselineKey)}
        setCurrentImageLoaded={() => onImageLoad(currentKey)}
        setBaselineImageError={() => onImageError(baselineKey)}
        setCurrentImageError={() => onImageError(currentKey)}
      />
    );
  } else if (viewMode === 'onion-skin' && comparison.baseline) {
    viewer = (
      <OnionSkinMode
        {...modeProps}
        sliderPosition={onionSkinPosition}
        onSliderChange={onOnionSkinChange}
      />
    );
  } else {
    viewer = (
      <OverlayMode
        {...modeProps}
        showDiffOverlay={showDiffOverlay}
        onDiffToggle={onDiffToggle}
      />
    );
  }

  return (
    <div className={`relative h-full ${className}`}>
      <div
        ref={containerRef}
        className="review-canvas relative h-full overflow-auto bg-[var(--bd-surface)]"
        data-testid="screenshot-canvas"
        data-view-mode={
          viewMode === 'side-by-side' && !isSideBySide ? 'overlay' : viewMode
        }
      >
        <div
          className="relative flex items-start justify-center p-5"
          style={{
            columnGap: SIDE_BY_SIDE_GAP,
            minWidth: Math.max(
              dimensions.width,
              contentWidth * scale + gap + 40
            ),
            minHeight: Math.max(dimensions.height, contentHeight * scale + 40),
          }}
        >
          {isSideBySide && (
            <div
              className="relative shrink-0"
              data-side-by-side-pane="baseline"
            >
              <div
                className="relative inline-block"
                style={{ zoom: scale }}
                data-zoom-anchor
              >
                <ImageWithErrorBoundary
                  imageKey={baselineKey}
                  url={imageUrls.baselineImageUrl}
                  alt="Baseline"
                  position="relative"
                  loading="eager"
                  onError={onImageError}
                  onLoad={onImageLoad}
                  imageErrors={imageErrors}
                  screenshot={screenshot}
                />
              </div>
              <PaneLabel>Baseline</PaneLabel>
            </div>
          )}
          <div
            className="relative shrink-0"
            data-side-by-side-pane={isSideBySide ? 'current' : undefined}
          >
            <div
              ref={imageRef}
              className="relative inline-block shrink-0"
              style={{ zoom: scale }}
              data-zoom-anchor
            >
              {viewer}
              <RegionOverlay
                imageWidth={dimensions.imageWidth}
                imageHeight={dimensions.imageHeight}
                regions={regions}
                labelMode={showRegions ? 'subtle' : 'none'}
              />
              <DiffGutter
                bands={bands}
                imageWidth={dimensions.imageWidth}
                imageHeight={dimensions.imageHeight}
                scale={scale}
                activeBandId={activeId}
                onHoverBand={setHoveredBandId}
                onSelectBand={selectBand}
              />
            </div>
            {isSideBySide && (
              <PaneLabel>
                {showDiffOverlay && comparison.diff
                  ? 'Current · changes'
                  : 'Current'}
              </PaneLabel>
            )}
          </div>
        </div>
        {!disableLoadingOverlay && !imageStates.has(currentKey) && (
          <div
            className="absolute inset-0 flex items-center justify-center bg-[var(--bd-raised)] text-sm text-[var(--bd-text-tertiary)]"
            role="status"
          >
            Loading screenshot…
          </div>
        )}
        {imageErrors.has(currentKey) && (
          <div
            className="absolute inset-0 flex items-center justify-center bg-[var(--bd-raised)] text-center text-[var(--bd-text-tertiary)]"
            role="alert"
          >
            <div>
              <ExclamationTriangleIcon className="mx-auto mb-2 h-8 w-8" />
              <p className="text-sm">Failed to load image</p>
            </div>
          </div>
        )}
      </div>
      {viewMode !== 'overlay' && imageErrors.has(baselineKey) && (
        <Alert
          variant="warning"
          role="alert"
          className="absolute top-4 left-4 right-4 z-40"
        >
          Baseline image unavailable. Use Overlay to inspect the current
          screenshot.
        </Alert>
      )}
      <DiffStepper
        bands={bands}
        selectedBandId={selectedBandId}
        onSelectBand={selectBand}
      />
    </div>
  );
}

/**
 * Names a side-by-side pane. It sits outside the zoomed image so it reads
 * the same at every zoom, and ignores the pointer so clicks still reach the
 * image beneath it.
 */
function PaneLabel({ children }) {
  return (
    <span
      className="pointer-events-none absolute top-2 left-2 z-20 rounded-[var(--bd-radius-sm)] bg-black/70 px-2 py-1 text-xs font-medium text-white"
      data-testid="side-by-side-label"
    >
      {children}
    </span>
  );
}
