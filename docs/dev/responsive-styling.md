# Responsive styling

Media queries live at the bottom of _app/css/main.css_, after the base rules. No separate stylesheets, so nothing new to link in _index.html_.

## Breakpoints

Three, matching the screen size ranges in issue #108:

| Query               | Range                  |
| ------------------- | ---------------------- |
| none                | desktop, ~1100px+      |
| `max-width: 1100px` | small desktop / tablet |
| `max-width: 768px`  | large phones           |
| `max-width: 480px`  | small phones           |

## What changes

- **1100px** — `.dashboard-top-row`, `.dashboard-top-row--wide-left`, and `.dashboard-chart-grid` collapse to one column. Sidebar narrows to 210px. Heatmap scrolls horizontally.
- **768px** — `.page-body` goes from row to column so the sidebar stacks above the content. Sidebar full width open and closed. `.dashboard-summary-grid` to one column. Nav bar wraps. Padding reduced.
- **480px** — Padding reduced again, smaller heading and nav items, DataBlock icons 40px to 32px.

Layout is class-driven, so no React changes were needed. The inline `style` props in the chart components are chart internals — Recharts sizes itself with `width="100%"` and shrinks once the grid around it collapses.

## Checking it

1. Start the API with `DATA_SOURCE=json` (see _DataSourceDocumentation.md_) — the dashboards render an error message instead of the layout if the fetch fails.
1. `npm run dev` in _app_
1. Chrome DevTools, Cmd+Shift+M, type widths into the box — 1200, 900, 600, 375

## Tests

_app/src/tests/css/responsive.test.ts_

jsdom doesn't apply CSS or do layout, so vitest can't observe a media query taking effect — that needs a browser runner this project doesn't have. The tests read _main.css_ instead, extract each media query block, and assert the rules inside it. That catches a deleted breakpoint, a renamed class, or a missing rule.

One test asserts the viewport meta tag is in _index.html_. Without it mobile browsers render at a fixed 980px and no media query fires.

## Known limitation

The table in _DataTable.tsx_ is `width: max-content` with `tableLayout: fixed`, so it never shrinks to its container and relies on horizontal scrolling. On very wide screens it can run past its card. Predates this work and reproduces on main without these media queries.
