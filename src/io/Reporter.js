/**
 * @module Reporter
 * @description Generate human-readable reports from survey data.
 * Output formats: plain text, Markdown table, CSV, JSON summary.
 */

/**
 * Generate a formatted survey table as a plain-text string.
 * @param {import('../core/Survey.js').Survey} survey
 * @param {Object} [options]
 * @param {number}   [options.decimals=2]   - Decimal places for numeric columns
 * @param {string[]} [options.columns]      - Subset of columns to include
 * @param {string}   [options.units='m']    - Depth units label for header
 * @returns {string}
 */
export function surveyTable(survey, options = {}) {
  const { decimals = 2, units = 'm', columns } = options;
  const results = survey.getAll();
  if (results.length === 0) return '(no data)';

  const allCols = [
    { key: 'md',         label: `MD (${units})` },
    { key: 'inc',        label: 'INC (°)' },
    { key: 'azi',        label: 'AZI (°)' },
    { key: 'tvd',        label: `TVD (${units})` },
    { key: 'north',      label: `NORTH (${units})` },
    { key: 'east',       label: `EAST (${units})` },
    { key: 'vs',         label: `VS (${units})` },
    { key: 'dls',        label: 'DLS (°/30m)' },
    { key: 'closure',    label: `CLOSURE (${units})` },
    { key: 'closureAzi', label: 'CLOS AZI (°)' }
  ];

  const activeCols = columns
    ? allCols.filter(c => columns.includes(c.key))
    : allCols;

  const colWidth = 12;
  const header = activeCols.map(c => c.label.padStart(colWidth)).join('  ');
  const sep    = activeCols.map(() => '-'.repeat(colWidth)).join('  ');
  const rows   = results.map(r =>
    activeCols.map(c => _fmt(r[c.key], decimals).padStart(colWidth)).join('  ')
  );

  return [
    `Survey: ${survey.name}`,
    header, sep,
    ...rows
  ].join('\n');
}

/**
 * Generate a Markdown-formatted survey table.
 * @param {import('../core/Survey.js').Survey} survey
 * @param {Object} [options]
 * @param {number} [options.decimals=2]
 * @param {string} [options.units='m']
 * @returns {string}
 */
export function surveyMarkdown(survey, options = {}) {
  const { decimals = 2, units = 'm' } = options;
  const results = survey.getAll();
  if (results.length === 0) return '*(no data)*';

  const cols = [
    ['md', `MD (${units})`], ['inc', 'INC (°)'], ['azi', 'AZI (°)'],
    ['tvd', `TVD (${units})`], ['north', `N (${units})`], ['east', `E (${units})`],
    ['vs', `VS (${units})`], ['dls', 'DLS']
  ];

  const header = `| ${cols.map(c => c[1]).join(' | ')} |`;
  const align  = `| ${cols.map(() => '---:').join(' | ')} |`;
  const rows   = results.map(r =>
    `| ${cols.map(c => _fmt(r[c[0]], decimals)).join(' | ')} |`
  );

  return [`## ${survey.name}`, '', header, align, ...rows].join('\n');
}

/**
 * Generate a trajectory statistics summary as a plain-text block.
 * @param {import('../core/Survey.js').Survey} survey
 * @returns {string}
 */
export function statsSummary(survey) {
  const s = survey.stats();
  if (!s) return '(insufficient data for statistics)';

  const lines = [
    `Well: ${survey.name}`,
    '─'.repeat(40),
    `MD range:      ${_fmt(s.startMD)} – ${_fmt(s.endMD)} m  (total ${_fmt(s.totalMD)} m)`,
    `TVD range:     ${_fmt(s.startTVD)} – ${_fmt(s.endTVD)} m`,
    `Max inclination: ${_fmt(s.maxInc)}° at MD ${_fmt(s.maxIncMD)}`,
    `Max DLS:       ${_fmt(s.maxDLS)}°/30m at MD ${_fmt(s.maxDLSMD)}`,
    `Avg DLS:       ${_fmt(s.avgDLS)}°/30m`,
    `Total tortuosity: ${_fmt(s.totalTortuosity)}°`,
  ];

  if (s.kopMD !== null)     lines.push(`KOP:           MD ${_fmt(s.kopMD)}, TVD ${_fmt(s.kopTVD)}`);
  if (s.landingMD !== null) lines.push(`Landing:       MD ${_fmt(s.landingMD)}, TVD ${_fmt(s.landingTVD)}`);

  lines.push(
    `End N/E:       ${_fmt(s.endNorth)} / ${_fmt(s.endEast)}`,
    `End VS:        ${_fmt(s.endVS)}`,
    `End closure:   ${_fmt(s.endClosure)} @ ${_fmt(s.endClosureAzi)}°`
  );

  return lines.join('\n');
}

/**
 * Format comparison results as a plain-text table.
 * @param {import('../analysis/Comparison.js').ComparisonResult[]} comparisons
 * @param {Object} [options]
 * @param {number} [options.decimals=2]
 * @returns {string}
 */
export function comparisonTable(comparisons, options = {}) {
  const { decimals = 2 } = options;
  const w = 10;
  const header = ['MD', 'TVD', 'L/R', 'A/B', 'Ahead', 'CTC'].map(h => h.padStart(w)).join('  ');
  const sep    = Array(6).fill('-'.repeat(w)).join('  ');
  const rows   = comparisons.map(r => [
    r.md, r.tvd, r.leftRight, r.aboveBelow, r.aheadBehind, r.ctc
  ].map(v => _fmt(v, decimals).padStart(w)).join('  '));

  return ['Plan vs Actual Comparison', header, sep, ...rows].join('\n');
}

/**
 * Export the full survey + stats as a structured JSON report object.
 * @param {import('../core/Survey.js').Survey} survey
 * @returns {Object}
 */
export function jsonReport(survey) {
  return {
    name:      survey.name,
    vsAzimuth: survey.vsAzimuth,
    origin:    survey.origin,
    stats:     survey.stats(),
    stations:  survey.getStations(),
    results:   survey.getAll()
  };
}

function _fmt(v, dp = 2) {
  if (v == null || isNaN(v)) return '-';
  return typeof v === 'number' ? v.toFixed(dp) : String(v);
}
