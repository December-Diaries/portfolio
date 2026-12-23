import { Game } from './game.js?v=20261222z';

const canvas = document.getElementById('game-canvas');

try {
  const game = new Game(canvas);
  window.__bearhold = game; // handy for debugging from the console
  game.start();
} catch (err) {
  console.error(err);
  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position:fixed;inset:0;z-index:99;display:grid;place-items:center;padding:32px;
    background:#071014;color:#f3ecdd;font-family:system-ui,sans-serif;text-align:center;
  `;
  overlay.innerHTML = `
    <div>
      <h2 style="font-size:22px;margin:0 0 10px">Bearhold could not start WebGL</h2>
      <p style="max-width:520px;line-height:1.5;color:#c9c1b1">
        Your browser blocked or does not support WebGL, or an error occurred while initialising the scene.
        Try a recent Chrome, Firefox, or Edge with hardware acceleration enabled.
      </p>
      <pre style="margin-top:16px;font-size:11px;color:#e6a27a;white-space:pre-wrap">${String(err && err.message ? err.message : err)}</pre>
    </div>
  `;
  document.body.appendChild(overlay);
}
