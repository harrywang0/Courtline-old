export interface ChartMargin {
  top: number;
  right: number;
  left: number;
  bottom: number;
}

export interface MatchedBarTrackLayout {
  requiresHorizontalScroll: boolean;
  minWidthPx: number | null;
  barSize: number;
}

export interface ResponsiveChartLayout {
  defaultGameWindow: 10 | 20;
  requiresHorizontalScroll: boolean;
  minWidthPx: number | null;
  trendChart: {
    yAxisWidth: number;
    axisFontSize: number;
    dotRadius: number;
    margin: ChartMargin;
  };
  formChart: {
    yAxisWidth: number;
    axisFontSize: number;
    xTickFontSize: number;
    subTickFontSize: number;
    xAxisHeight: number;
    maxBarSize: number;
    barSize: number;
    barCategoryGap: string;
    compactVenueLabel: boolean;
    requiresHorizontalScroll: boolean;
    minWidthPx: number | null;
    margin: ChartMargin;
  };
  workloadChart: {
    leftYAxisWidth: number;
    rightYAxisWidth: number;
    axisFontSize: number;
    xTickFontSize: number;
    minTickFontSize: number;
    restTickFontSize: number;
    xAxisHeight: number;
    maxBarSize: number;
    barSize: number;
    barCategoryGap: string;
    dotRadius: number;
    b2bDotRadius: number;
    requiresHorizontalScroll: boolean;
    minWidthPx: number | null;
    margin: ChartMargin;
  };
  compareChart: {
    yAxisWidth: number;
    axisFontSize: number;
    maxBarSize: number;
    barGap: number;
    barCategoryGap: string;
    margin: ChartMargin;
  };
  radarChart: {
    outerRadius: string;
    angleFontSize: number;
  };
}

/**
 * Computes an exact barSize and optional horizontal scroll track width so that
 * viewing >10 games (e.g., Last 20) renders bars at the exact same pixel width
 * as Last 10 on any viewport width.
 */
export function computeMatchedBarTrackLayout(params: {
  isMobile: boolean;
  barCount: number;
  containerWidthPx: number;
  axisOverheadPx: number;
  maxBarSize: number;
  barCategoryGapPct: number;
  minDesktopSlotPx?: number;
}): MatchedBarTrackLayout {
  const {
    isMobile,
    barCount,
    containerWidthPx,
    axisOverheadPx,
    maxBarSize,
    barCategoryGapPct,
    minDesktopSlotPx = 42,
  } = params;

  const safeWidth = Math.max(240, containerWidthPx);
  const gapFactor = Math.max(0.5, 1 - 2 * (barCategoryGapPct / 100));
  const plotWidth10 = Math.max(160, safeWidth - axisOverheadPx);
  const slotWidth10 = plotWidth10 / 10;

  // Lock bar width to Last 10's natural bar width so Last 10 and Last 20 match identically
  const barSize = Math.max(
    12,
    Math.min(maxBarSize, Math.floor(slotWidth10 * gapFactor))
  );

  if (barCount <= 10) {
    return {
      requiresHorizontalScroll: false,
      minWidthPx: null,
      barSize,
    };
  }

  if (isMobile) {
    // Scale plot area proportionally (barCount / 10) so both bar width and spacing match Last 10
    const neededContainerWidth = Math.ceil(slotWidth10 * barCount + axisOverheadPx);
    const requiresHorizontalScroll = neededContainerWidth > safeWidth;
    return {
      requiresHorizontalScroll,
      minWidthPx: requiresHorizontalScroll ? neededContainerWidth : null,
      barSize,
    };
  }

  // On tablet/desktop, keep all 20 bars at full Last-10 barSize; scroll only if container is too narrow
  const minSlotWidth = Math.max(Math.ceil(barSize / gapFactor), minDesktopSlotPx);
  const neededContainerWidth = Math.ceil(minSlotWidth * barCount + axisOverheadPx);
  const requiresHorizontalScroll = neededContainerWidth > safeWidth;

  return {
    requiresHorizontalScroll,
    minWidthPx: requiresHorizontalScroll ? neededContainerWidth : null,
    barSize,
  };
}

/**
 * Computes responsive Recharts layout dimensions tuned for portrait mobile
 * screens (< 640px) vs tablet/desktop viewports.
 *
 * Mobile portrait defaults to a 10-game window so every bar and axis label
 * fits natively inside a 375px–430px screen with zero horizontal scroll.
 * Expanding to 20 games scales the track so bar sizes in Last 20 match Last 10.
 */
export function getResponsiveChartLayout(
  isMobile: boolean,
  barCount: number,
  formContainerWidthPx?: number,
  workloadContainerWidthPx?: number
): ResponsiveChartLayout {
  if (isMobile) {
    const fallbackWidth = 332;
    const formMargin = { top: 8, right: 4, left: -6, bottom: 10 };
    const formYAxisWidth = 26;
    const formAxisOverhead = formYAxisWidth + formMargin.left + formMargin.right;
    const formTrack = computeMatchedBarTrackLayout({
      isMobile: true,
      barCount,
      containerWidthPx: formContainerWidthPx && formContainerWidthPx > 0 ? formContainerWidthPx : fallbackWidth,
      axisOverheadPx: formAxisOverhead,
      maxBarSize: 28,
      barCategoryGapPct: 6,
    });

    const workloadMargin = { top: 10, right: -2, left: -6, bottom: 16 };
    const workloadLeftYAxisWidth = 26;
    const workloadRightYAxisWidth = 28;
    const workloadAxisOverhead =
      workloadLeftYAxisWidth + workloadRightYAxisWidth + workloadMargin.left + workloadMargin.right;
    const workloadTrack = computeMatchedBarTrackLayout({
      isMobile: true,
      barCount,
      containerWidthPx:
        workloadContainerWidthPx && workloadContainerWidthPx > 0
          ? workloadContainerWidthPx
          : fallbackWidth,
      axisOverheadPx: workloadAxisOverhead,
      maxBarSize: 28,
      barCategoryGapPct: 6,
    });

    return {
      defaultGameWindow: 10,
      requiresHorizontalScroll: formTrack.requiresHorizontalScroll || workloadTrack.requiresHorizontalScroll,
      minWidthPx: formTrack.minWidthPx ?? workloadTrack.minWidthPx,
      trendChart: {
        yAxisWidth: 28,
        axisFontSize: 10,
        dotRadius: 3,
        margin: { top: 6, right: 8, left: -6, bottom: 0 },
      },
      formChart: {
        yAxisWidth: formYAxisWidth,
        axisFontSize: 10,
        xTickFontSize: 10.5,
        subTickFontSize: 9.5,
        xAxisHeight: 38,
        maxBarSize: 28,
        barSize: formTrack.barSize,
        barCategoryGap: '6%',
        compactVenueLabel: true,
        requiresHorizontalScroll: formTrack.requiresHorizontalScroll,
        minWidthPx: formTrack.minWidthPx,
        margin: formMargin,
      },
      workloadChart: {
        leftYAxisWidth: workloadLeftYAxisWidth,
        rightYAxisWidth: workloadRightYAxisWidth,
        axisFontSize: 9.5,
        xTickFontSize: 10.5,
        minTickFontSize: 9.5,
        restTickFontSize: 9,
        xAxisHeight: 54,
        maxBarSize: 28,
        barSize: workloadTrack.barSize,
        barCategoryGap: '6%',
        dotRadius: 3,
        b2bDotRadius: 4.5,
        requiresHorizontalScroll: workloadTrack.requiresHorizontalScroll,
        minWidthPx: workloadTrack.minWidthPx,
        margin: workloadMargin,
      },
      compareChart: {
        yAxisWidth: 28,
        axisFontSize: 10.5,
        maxBarSize: 30,
        barGap: 2,
        barCategoryGap: '12%',
        margin: { top: 8, right: 8, left: -10, bottom: 4 },
      },
      radarChart: {
        outerRadius: '62%',
        angleFontSize: 10,
      },
    };
  }

  const fallbackDesktopWidth = 1150;
  const formMargin = { top: 10, right: 10, left: -4, bottom: 18 };
  const formYAxisWidth = 34;
  const formAxisOverhead = formYAxisWidth + formMargin.left + formMargin.right;
  const formTrack = computeMatchedBarTrackLayout({
    isMobile: false,
    barCount,
    containerWidthPx:
      formContainerWidthPx && formContainerWidthPx > 0 ? formContainerWidthPx : fallbackDesktopWidth,
    axisOverheadPx: formAxisOverhead,
    maxBarSize: 34,
    barCategoryGapPct: 8,
  });

  const workloadMargin = { top: 12, right: 6, left: -4, bottom: 24 };
  const workloadLeftYAxisWidth = 38;
  const workloadRightYAxisWidth = 40;
  const workloadAxisOverhead =
    workloadLeftYAxisWidth + workloadRightYAxisWidth + workloadMargin.left + workloadMargin.right;
  const workloadTrack = computeMatchedBarTrackLayout({
    isMobile: false,
    barCount,
    containerWidthPx:
      workloadContainerWidthPx && workloadContainerWidthPx > 0
        ? workloadContainerWidthPx
        : fallbackDesktopWidth,
    axisOverheadPx: workloadAxisOverhead,
    maxBarSize: 34,
    barCategoryGapPct: 8,
  });

  return {
    defaultGameWindow: 20,
    requiresHorizontalScroll: formTrack.requiresHorizontalScroll || workloadTrack.requiresHorizontalScroll,
    minWidthPx: formTrack.minWidthPx ?? workloadTrack.minWidthPx,
    trendChart: {
      yAxisWidth: 32,
      axisFontSize: 10,
      dotRadius: 2.5,
      margin: { top: 4, right: 10, left: -6, bottom: 0 },
    },
    formChart: {
      yAxisWidth: formYAxisWidth,
      axisFontSize: 11,
      xTickFontSize: 11.5,
      subTickFontSize: 9.5,
      xAxisHeight: 44,
      maxBarSize: 34,
      barSize: formTrack.barSize,
      barCategoryGap: '8%',
      compactVenueLabel: false,
      requiresHorizontalScroll: formTrack.requiresHorizontalScroll,
      minWidthPx: formTrack.minWidthPx,
      margin: formMargin,
    },
    workloadChart: {
      leftYAxisWidth: workloadLeftYAxisWidth,
      rightYAxisWidth: workloadRightYAxisWidth,
      axisFontSize: 11,
      xTickFontSize: 11.5,
      minTickFontSize: 10.5,
      restTickFontSize: 9.5,
      xAxisHeight: 60,
      maxBarSize: 34,
      barSize: workloadTrack.barSize,
      barCategoryGap: '8%',
      dotRadius: 3.5,
      b2bDotRadius: 5.5,
      requiresHorizontalScroll: workloadTrack.requiresHorizontalScroll,
      minWidthPx: workloadTrack.minWidthPx,
      margin: workloadMargin,
    },
    compareChart: {
      yAxisWidth: 36,
      axisFontSize: 12,
      maxBarSize: 44,
      barGap: 3,
      barCategoryGap: '14%',
      margin: { top: 10, right: 16, left: -12, bottom: 4 },
    },
    radarChart: {
      outerRadius: '74%',
      angleFontSize: 11,
    },
  };
}

/**
 * Toggles a tap-to-inspect chart item: tapping an unselected bar/point selects it,
 * and tapping the currently selected item dismisses the inspector.
 */
export function toggleInspectedItem<T extends string>(
  current: T | null,
  next: T | null | undefined
): T | null {
  if (!next) return null;
  return current === next ? null : next;
}

