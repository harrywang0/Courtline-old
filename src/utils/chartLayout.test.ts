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

test('mobile layout enables horizontal swipe track when viewing 20 games', () => {
  const layout = getResponsiveChartLayout(true, 20);
  assert.equal(layout.requiresHorizontalScroll, true);
  assert.ok(layout.minWidthPx !== null && layout.minWidthPx >= 660);
});

test('desktop layout defaults to 20 games with full labels and no forced scroll track', () => {
  const layout = getResponsiveChartLayout(false, 20);
  assert.equal(layout.defaultGameWindow, 20);
  assert.equal(layout.requiresHorizontalScroll, false);
  assert.equal(layout.minWidthPx, null);
  assert.equal(layout.formChart.compactVenueLabel, false);
  assert.equal(layout.formChart.barCategoryGap, '8%');
  assert.equal(layout.radarChart.outerRadius, '74%');
});

test('toggleInspectedItem selects, switches, and dismisses tapped chart items cleanly', () => {
  assert.equal(toggleInspectedItem(null, 'game-1'), 'game-1');
  assert.equal(toggleInspectedItem('game-1', 'game-2'), 'game-2');
  assert.equal(toggleInspectedItem('game-2', 'game-2'), null);
  assert.equal(toggleInspectedItem('game-2', null), null);
});
