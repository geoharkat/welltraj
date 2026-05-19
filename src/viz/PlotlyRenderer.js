/**
 * @module PlotlyRenderer
 * @description 2D and 3D trajectory visualization using Plotly.js.
 * Requires `plotly.js-dist` as a peer dependency.
 *
 * @example
 * import Plotly from 'plotly.js-dist';
 * import { PlotlyRenderer } from 'welltraj';
 * const r = new PlotlyRenderer(Plotly);
 * r.plot3D('my-div', [survey1, survey2]);
 */

export class PlotlyRenderer {
  /**
   * @param {Object} Plotly - The Plotly library instance (passed in to avoid bundling it)
   */
  constructor(Plotly) {
    if (!Plotly) throw new Error('PlotlyRenderer: Plotly instance is required');
    this.Plotly = Plotly;
  }

  // ──────────────── 3D Trajectory ────────────────

  /**
   * Render a 3D trajectory plot.
   * @param {string|HTMLElement} container - DOM element or element ID
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @param {string} [options.title]
   * @param {boolean} [options.showMarkers=true]
   * @param {Object} [options.layout] - Plotly layout overrides
   * @returns {Promise}
   */
  plot3D(container, surveys, options = {}) {
    const { title = '3D Well Trajectory', showMarkers = true } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter3d',
        mode: showMarkers ? 'lines+markers' : 'lines',
        name: s.name,
        x: results.map(r => r.east),
        y: results.map(r => r.north),
        z: results.map(r => -r.tvd),  // negate TVD so depth goes down
        marker: { size: 3, color: _color(i) },
        line:   { width: 4, color: _color(i) },
        hovertemplate: 'MD: %{customdata[0]:.1f}<br>TVD: %{customdata[1]:.1f}<br>INC: %{customdata[2]:.1f}°',
        customdata: results.map(r => [r.md, r.tvd, r.inc])
      };
    });

    const layout = {
      title,
      scene: {
        xaxis: { title: 'Easting' },
        yaxis: { title: 'Northing' },
        zaxis: { title: 'TVD (–)' },
        aspectmode: 'manual',
        aspectratio: { x: 1, y: 1, z: 1.5 }
      },
      margin: { l: 0, r: 0, b: 0, t: 40 },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Plan View (horizontal) ────────────────

  /**
   * Render a 2D plan view (horizontal projection: East vs North).
   * @param {string|HTMLElement} container
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @returns {Promise}
   */
  plotPlanView(container, surveys, options = {}) {
    const { title = 'Plan View (Horizontal)' } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter',
        mode: 'lines+markers',
        name: s.name,
        x: results.map(r => r.east),
        y: results.map(r => r.north),
        marker: { size: 5, color: _color(i) },
        line:   { width: 2, color: _color(i) },
        hovertemplate: 'E: %{x:.1f}<br>N: %{y:.1f}<br>MD: %{customdata:.1f}',
        customdata: results.map(r => r.md)
      };
    });

    const layout = {
      title,
      xaxis: { title: 'Easting', scaleanchor: 'y' },
      yaxis: { title: 'Northing' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Vertical Section ────────────────

  /**
   * Render a vertical section plot (VS vs TVD).
   * @param {string|HTMLElement} container
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @returns {Promise}
   */
  plotVerticalSection(container, surveys, options = {}) {
    const { title = 'Vertical Section' } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter',
        mode: 'lines+markers',
        name: s.name,
        x: results.map(r => r.vs),
        y: results.map(r => r.tvd),
        marker: { size: 5, color: _color(i) },
        line:   { width: 2, color: _color(i) },
        hovertemplate: 'VS: %{x:.1f}<br>TVD: %{y:.1f}<br>MD: %{customdata:.1f}',
        customdata: results.map(r => r.md)
      };
    });

    const layout = {
      title,
      xaxis: { title: 'Vertical Section' },
      yaxis: { title: 'TVD', autorange: 'reversed' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── DLS Profile ────────────────

  /**
   * Render a DLS vs MD profile chart.
   * @param {string|HTMLElement} container
   * @param {import('../core/Survey.js').Survey[]} surveys
   * @param {Object} [options]
   * @param {number} [options.warnDLS]   - Warning threshold line
   * @param {number} [options.maxDLS]    - Error threshold line
   * @returns {Promise}
   */
  plotDLS(container, surveys, options = {}) {
    const { title = 'Dogleg Severity Profile', warnDLS, maxDLS } = options;

    const traces = surveys.map((s, i) => {
      const results = s.getAll();
      return {
        type: 'scatter',
        mode: 'lines',
        name: s.name,
        x: results.map(r => r.md),
        y: results.map(r => r.dls),
        line: { width: 2, color: _color(i) }
      };
    });

    if (warnDLS !== undefined) {
      const mdRange = _mdRange(surveys);
      traces.push({ type: 'scatter', mode: 'lines', name: 'Warn', showlegend: false,
        x: mdRange, y: [warnDLS, warnDLS], line: { color: 'orange', dash: 'dash', width: 1 } });
    }
    if (maxDLS !== undefined) {
      const mdRange = _mdRange(surveys);
      traces.push({ type: 'scatter', mode: 'lines', name: 'Max', showlegend: false,
        x: mdRange, y: [maxDLS, maxDLS], line: { color: 'red', dash: 'dash', width: 1 } });
    }

    const layout = {
      title,
      xaxis: { title: 'MD' },
      yaxis: { title: 'DLS (°/30m)' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Anti-collision Spider ────────────────

  /**
   * Render anti-collision distance profile (MD vs closest distance to each offset).
   * @param {string|HTMLElement} container
   * @param {Array<{md:number, distances:Object}>} distanceProfile
   * @param {Object} [options]
   * @param {number} [options.sfLimit=1.5] - SF limit to render as a horizontal line
   * @returns {Promise}
   */
  plotAntiCollision(container, distanceProfile, options = {}) {
    const { title = 'Anti-Collision Distance Profile' } = options;
    const mds = distanceProfile.map(p => p.md);
    const wellNames = Object.keys(distanceProfile[0]?.distances ?? {});

    const traces = wellNames.map((name, i) => ({
      type: 'scatter', mode: 'lines', name,
      x: mds,
      y: distanceProfile.map(p => p.distances[name] ?? null),
      line: { width: 2, color: _color(i) }
    }));

    const layout = {
      title,
      xaxis: { title: 'MD' },
      yaxis: { title: 'Distance (m)' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }

  // ──────────────── Pareto Front ────────────────

  /**
   * Render a 2D Pareto front scatter: MD vs Tortuosity, colored by collision risk.
   * Highlights the knee-point.
   * @param {string|HTMLElement} container
   * @param {import('../design/Optimizer.js').DesignCandidate[]} allCandidates
   * @param {import('../design/Optimizer.js').DesignCandidate[]} frontCandidates
   * @param {import('../design/Optimizer.js').DesignCandidate} knee
   * @param {Object} [options]
   * @returns {Promise}
   */
  plotParetoFront(container, allCandidates, frontCandidates, knee, options = {}) {
    const traces = [
      {
        type: 'scatter', mode: 'markers', name: 'All candidates',
        x: allCandidates.map(c => c.md),
        y: allCandidates.map(c => c.tortuosity),
        marker: { size: 5, color: 'rgba(150,150,150,0.4)' }
      },
      {
        type: 'scatter', mode: 'lines+markers', name: 'Pareto front',
        x: frontCandidates.map(c => c.md),
        y: frontCandidates.map(c => c.tortuosity),
        marker: { size: 8, color: 'steelblue' },
        line: { width: 2, color: 'steelblue' }
      },
      {
        type: 'scatter', mode: 'markers', name: 'Knee point',
        x: [knee.md], y: [knee.tortuosity],
        marker: { size: 14, color: 'crimson', symbol: 'star' }
      }
    ];

    const layout = {
      title: options.title ?? 'Pareto Front: MD vs Tortuosity',
      xaxis: { title: 'Total MD' },
      yaxis: { title: 'Tortuosity (°)' },
      ...options.layout
    };

    return this.Plotly.newPlot(_el(container), traces, layout);
  }
}

// ─────────────── helpers ───────────────

const PALETTE = ['#1f77b4','#ff7f0e','#2ca02c','#d62728','#9467bd','#8c564b','#e377c2'];
function _color(i) { return PALETTE[i % PALETTE.length]; }
function _el(c)    { return typeof c === 'string' ? document.getElementById(c) : c; }
function _mdRange(surveys) {
  const all = surveys.flatMap(s => s.getAll().map(r => r.md));
  return [Math.min(...all), Math.max(...all)];
}
