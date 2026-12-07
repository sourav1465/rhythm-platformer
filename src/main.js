/**
 * Entry point: wire the DOM shell to the application.
 */

import './styles.css';
import { App } from './ui/app.js';

const app = new App({
  canvas: document.getElementById('gl-canvas'),
  overlay: document.getElementById('overlay-canvas'),
  uiRoot: document.getElementById('ui'),
  hudRoot: document.getElementById('hud'),
  toastRoot: document.getElementById('toast'),
});

// Expose for debugging in the console; harmless in production.
window.__rhythm = app;

app.start();
