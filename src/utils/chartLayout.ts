export interface ChartMargin {
  top: number;
  right: number;
  left: number;
  bottom: number;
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
    barCategoryGap: string;
    compactVenueLabel: boolean;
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
    barCategoryGap: string;
    dotRadius: number;
    b2bDotRadius: number;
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
 * Computes responsive Recharts layout dimensions tuned for portrait mobile
 * screens (< 640px) vs tablet/desktop viewports.
 *
 * Mobile portrait defaults to a 10-game window so every bar and axis label
 * fits natively inside a 375px–430px screen with zero horizontal scroll.
 * Expanding to 20 games on mobile activates an explicit horizontal swipe track.
 */
export function getResponsiveChartLayout(
  isMobile: boolean,
  barCount: number
): ResponsiveChartLayout {
  const requiresHorizontalScroll = isMobile && barCount > 10;
  const minWidthPx = requiresHorizontalScroll ? Math.max(660, barCount * 34) : null;

  if (isMobile) {
    return {
      defaultGameWindow: 10,
      requiresHorizontalScroll,
      minWidthPx,
      trendChart: {
        yAxisWidth: 28,
        axisFontSize: 10,
        dotRadius: 3,
        margin: { top: 6, right: 8, left: -6, bottom: 0 },
      },
      formChart: {
        yAxisWidth: 26,
        axisFontSize: 10,
        xTickFontSize: 10.5,
        subTickFontSize: 9.5,
        xAxisHeight: 38,
        maxBarSize: 28,
        barCategoryGap: '6%',
        compactVenueLabel: true,
        margin: { top: 8, right: 4, left: -6, bottom: 10 },
      },
      workloadChart: {
        leftYAxisWidth: 26,
        rightYAxisWidth: 28,
        axisFontSize: 9.5,
        xTickFontSize: 10.5,
        minTickFontSize: 9.5,
        restTickFontSize: 9,
        xAxisHeight: 54,
        maxBarSize: 28,
        barCategoryGap: '6%',
        dotRadius: 3,
        b2bDotRadius: 4.5,
        margin: { top: 10, right: -2, left: -6, bottom: 16 },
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

  return {
    defaultGameWindow: 20,
    requiresHorizontalScroll: false,
    minWidthPx: null,
    trendChart: {
      yAxisWidth: 32,
      axisFontSize: 10,
      dotRadius: 2.5,
      margin: { top: 4, right: 10, left: -6, bottom: 0 },
    },
    formChart: {
      yAxisWidth: 34,
      axisFontSize: 11,
      xTickFontSize: 11.5,
      subTickFontSize: 9.5,
      xAxisHeight: 44,
      maxBarSize: 34,
      barCategoryGap: '8%',
      compactVenueLabel: false,
      margin: { top: 10, right: 10, left: -4, bottom: 18 },
    },
    workloadChart: {
      leftYAxisWidth: 38,
      rightYAxisWidth: 40,
      axisFontSize: 11,
      xTickFontSize: 11.5,
      minTickFontSize: 10.5,
      restTickFontSize: 9.5,
      xAxisHeight: 60,
      maxBarSize: 34,
      barCategoryGap: '8%',
      dotRadius: 3.5,
      b2bDotRadius: 5.5,
      margin: { top: 12, right: 6, left: -4, bottom: 24 },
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

