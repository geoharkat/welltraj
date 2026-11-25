import resolve from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const input = 'src/index.js';
const external = ['plotly.js-dist', 'three'];

const banner = `/*!
 * welltraj v${version}
 * Well trajectory design and analysis library
 * (c) Ismail Harkat — MIT License
 */`;

export default [
  // ES Module (tree-shakeable, for bundlers)
  {
    input,
    external,
    output: {
      file: 'dist/welltraj.esm.js',
      format: 'esm',
      sourcemap: true,
      banner
    },
    plugins: [resolve()]
  },
  // CommonJS (for Node.js)
  {
    input,
    external,
    output: {
      file: 'dist/welltraj.cjs',
      format: 'cjs',
      sourcemap: true,
      exports: 'named',
      banner
    },
    plugins: [resolve()]
  },
  // UMD (for browser CDN / <script> tag)
  {
    input,
    external,
    output: {
      file: 'dist/welltraj.umd.js',
      format: 'umd',
      name: 'WellTraj',
      sourcemap: true,
      globals: {
        'plotly.js-dist': 'Plotly',
        'three': 'THREE'
      },
      banner
    },
    plugins: [resolve(), terser()]
  }
];
