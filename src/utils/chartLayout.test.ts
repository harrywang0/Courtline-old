import test from 'node:test';
import assert from 'node:assert/strict';
import { getResponsiveChartLayout, toggleInspectedItem } from './chartLayout';

test('mobile layout defaults to 10 games and fits without horizontal scroll for <= 10 bars', () => {
  const layout = getResponsiveChartLayout(true, 10);
  assert.equal(layout.defaultGameWindow, 10);
  assert.equal(layout.requiresHorizontalScroll, false);
  assert.equal(layout.minWidthPx, null);
  assert.equal(layout.formChart.compactVenueLabel, true);
  assert.ok(layout.formChart.xTickFontSize >= 10);
  assert.ok(layout.formChart.subTickFontSize >= 9);
  assert.ok(layout.workloadChart.xTickFontSize >= 10);
  assert.ok(layout.workloadChart.minTickFontSize >= 9);
  assert.ok(layout.workloadChart.restTickFontSize >= 9);
  assert.equal(layout.formChart.barCategoryGap, '6%');
  assert.equal(layout.workloadChart.barCategoryGap, '6%');
  assert.ok(layout.workloadChart.leftYAxisWidth <= 28);
  assert.ok(layout.workloadChart.rightYAxisWidth <= 30);
  assert.equal(layout.radarChart.outerRadius, '62%');
});

test('mobile layout keeps exact same barSize and slot spacing in Last 20 as Last 10 for both Form and Workload charts', () => {
  const layout10 = getResponsiveChartLayout(true, 10, 332, 332);
  const layout20 = getResponsiveChartLayout(true, 20, 332, 332);

  assert.equal(layout10.formChart.requiresHorizontalScroll, false);
  assert.equal(layout10.workloadChart.requiresHorizontalScroll, false);
  assert.equal(layout20.formChart.requiresHorizontalScroll, true);
  assert.equal(layout20.workloadChart.requiresHorizontalScroll, true);

  // Exact bar width match between Last 10 and Last 20
  assert.equal(layout20.formChart.barSize, layout10.formChart.barSize);
  assert.equal(layout20.workloadChart.barSize, layout10.workloadChart.barSize);

  // Proportional plot width scaling so slot spacing also matches Last 10 identically
  const formAxisOverhead =
    layout10.formChart.yAxisWidth + layout10.formChart.margin.left + layout10.formChart.margin.right;
  const formPlot10 = 332 - formAxisOverhead;
  const formPlot20 = (layout20.formChart.minWidthPx ?? 0) - formAxisOverhead;
  assert.equal(formPlot20, formPlot10 * 2);

  const workloadAxisOverhead =
    layout10.workloadChart.leftYAxisWidth +
    layout10.workloadChart.rightYAxisWidth +
    layout10.workloadChart.margin.left +
    layout10.workloadChart.margin.right;
  const workloadPlot10 = 332 - workloadAxisOverhead;
  const workloadPlot20 = (layout20.workloadChart.minWidthPx ?? 0) - workloadAxisOverhead;
  assert.equal(workloadPlot20, workloadPlot10 * 2);
});

test('narrow desktop/tablet enables scroll on Last 20 so bars never shrink below Last 10 barSize', () => {
  const layout10 = getResponsiveChartLayout(false, 10, 640, 640);
  const layout20 = getResponsiveChartLayout(false, 20, 640, 640);
  assert.equal(layout10.formChart.barSize, 34);
  assert.equal(layout20.formChart.barSize, layout10.formChart.barSize);
  assert.equal(layout10.workloadChart.barSize, 34);
  assert.equal(layout20.workloadChart.barSize, layout10.workloadChart.barSize);
  assert.equal(layout20.formChart.requiresHorizontalScroll, true);
  assert.equal(layout20.workloadChart.requiresHorizontalScroll, true);
  assert.ok((layout20.formChart.minWidthPx ?? 0) > 640);
  assert.ok((layout20.workloadChart.minWidthPx ?? 0) > 640);
});

test('wide desktop defaults to 20 games with matching barSize and no forced scroll track', () => {
  const layout10 = getResponsiveChartLayout(false, 10, 1192, 1192);
  const layout20 = getResponsiveChartLayout(false, 20, 1192, 1192);
  assert.equal(layout20.defaultGameWindow, 20);
  assert.equal(layout20.requiresHorizontalScroll, false);
  assert.equal(layout20.minWidthPx, null);
  assert.equal(layout20.formChart.barSize, layout10.formChart.barSize);
  assert.equal(layout20.workloadChart.barSize, layout10.workloadChart.barSize);
  assert.equal(layout20.formChart.compactVenueLabel, false);
  assert.equal(layout20.formChart.barCategoryGap, '8%');
  assert.equal(layout20.radarChart.outerRadius, '74%');
});

test('toggleInspectedItem selects, switches, and dismisses tapped chart items cleanly', () => {
  assert.equal(toggleInspectedItem(null, 'game-1'), 'game-1');
  assert.equal(toggleInspectedItem('game-1', 'game-2'), 'game-2');
  assert.equal(toggleInspectedItem('game-2', 'game-2'), null);
  assert.equal(toggleInspectedItem('game-2', null), null);
});
