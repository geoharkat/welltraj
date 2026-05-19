/**
 * @module ThreeRenderer
 * @description 3D well trajectory rendering using Three.js.
 * Requires `three` as a peer dependency.
 *
 * @example
 * import * as THREE from 'three';
 * import { ThreeRenderer } from 'welltraj';
 * const renderer = new ThreeRenderer(THREE, document.getElementById('canvas'));
 * renderer.addSurvey(survey, { color: 0x1f77b4 });
 * renderer.render();
 */

export class ThreeRenderer {
  /**
   * @param {Object} THREE             - The Three.js library namespace
   * @param {HTMLCanvasElement|HTMLElement} container  - Canvas or container element
   * @param {Object} [options]
   * @param {number} [options.width]   - Renderer width (default: container clientWidth)
   * @param {number} [options.height]  - Renderer height (default: container clientHeight)
   * @param {number} [options.background=0x1a1a2e] - Scene background color
   */
  constructor(THREE, container, options = {}) {
    if (!THREE) throw new Error('ThreeRenderer: THREE instance is required');
    this.THREE     = THREE;
    this.container = container;
    this._surveys  = [];

    const w = options.width  ?? container.clientWidth  ?? 800;
    const h = options.height ?? container.clientHeight ?? 600;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options.background ?? 0x1a1a2e);

    // Camera
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100000);
    this.camera.position.set(500, -500, 500);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(0, 0, -500);

    // Renderer
    const isCanvas = container instanceof THREE.WebGLRenderer ? false :
      (container.tagName === 'CANVAS');
    this.renderer = new THREE.WebGLRenderer({
      canvas:     isCanvas ? container : undefined,
      antialias:  true,
      alpha:      false
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(window.devicePixelRatio ?? 1);

    if (!isCanvas) container.appendChild(this.renderer.domElement);

    // Lights
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(1000, -1000, 1000);
    this.scene.add(dir);

    // Grid helper at Z=0
    const grid = new THREE.GridHelper(2000, 20, 0x444466, 0x333355);
    grid.rotation.x = Math.PI / 2;
    this.scene.add(grid);

    this._colorIndex = 0;
  }

  // ──────────────── API ────────────────

  /**
   * Add a survey trajectory to the scene.
   * @param {import('../core/Survey.js').Survey} survey
   * @param {Object} [options]
   * @param {number}  [options.color]          - Line color (hex int, e.g. 0x1f77b4)
   * @param {number}  [options.lineWidth=2]    - Line width
   * @param {boolean} [options.showDots=false] - Show station dots
   * @param {number}  [options.dotRadius=3]    - Dot sphere radius
   * @returns {ThreeRenderer} this
   */
  addSurvey(survey, options = {}) {
    const THREE = this.THREE;
    const color = options.color ?? PALETTE[this._colorIndex++ % PALETTE.length];
    const results = survey.getAll();
    if (results.length < 2) return this;

    const points = results.map(r => new THREE.Vector3(r.east, r.north, -r.tvd));

    // Line
    const geo    = new THREE.BufferGeometry().setFromPoints(points);
    const mat    = new THREE.LineBasicMaterial({ color, linewidth: options.lineWidth ?? 2 });
    const line   = new THREE.Line(geo, mat);
    line.name    = survey.name;
    this.scene.add(line);

    // Optional dots
    if (options.showDots) {
      const dotGeo = new THREE.SphereGeometry(options.dotRadius ?? 3, 8, 8);
      const dotMat = new THREE.MeshBasicMaterial({ color });
      for (const p of points) {
        const mesh = new THREE.Mesh(dotGeo, dotMat);
        mesh.position.copy(p);
        this.scene.add(mesh);
      }
    }

    this._surveys.push({ survey, color });
    this._fitCamera();
    return this;
  }

  /**
   * Clear all trajectory lines from the scene.
   * @returns {ThreeRenderer}
   */
  clearSurveys() {
    this.scene.children = this.scene.children.filter(c => !c.name || c.type === 'AmbientLight' || c.type === 'DirectionalLight' || c.type === 'GridHelper');
    this._surveys = [];
    this._colorIndex = 0;
    return this;
  }

  /**
   * Render one frame.
   * @returns {ThreeRenderer}
   */
  render() {
    this.renderer.render(this.scene, this.camera);
    return this;
  }

  /**
   * Start a continuous animation loop (requestAnimationFrame).
   * @returns {ThreeRenderer}
   */
  startAnimation() {
    const loop = () => {
      this._animId = requestAnimationFrame(loop);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
    return this;
  }

  /** Stop the animation loop. */
  stopAnimation() {
    if (this._animId) cancelAnimationFrame(this._animId);
    return this;
  }

  /**
   * Resize the renderer and update camera aspect ratio.
   * @param {number} width
   * @param {number} height
   */
  resize(width, height) {
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    return this;
  }

  /**
   * Dispose and free WebGL resources.
   */
  dispose() {
    this.stopAnimation();
    this.renderer.dispose();
  }

  // ──────────────── Internal ────────────────

  _fitCamera() {
    if (this._surveys.length === 0) return;
    const THREE = this.THREE;
    const allPoints = this._surveys.flatMap(s =>
      s.survey.getAll().map(r => new THREE.Vector3(r.east, r.north, -r.tvd))
    );
    const box = new THREE.Box3().setFromPoints(allPoints);
    const center = box.getCenter(new THREE.Vector3());
    const size   = box.getSize(new THREE.Vector3()).length();

    this.camera.position.set(
      center.x + size * 0.6,
      center.y - size * 0.6,
      center.z + size * 0.4
    );
    this.camera.lookAt(center);
    this.camera.far = size * 10;
    this.camera.updateProjectionMatrix();
  }
}

const PALETTE = [0x1f77b4, 0xff7f0e, 0x2ca02c, 0xd62728, 0x9467bd, 0x8c564b, 0xe377c2];
