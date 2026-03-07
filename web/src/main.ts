import * as THREE from "three";
import init, { Game } from "paper-io-engine";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { Joystick } from "./input";

const RESPAWN_DELAY = 1.0; // seconds

// Prevent pull-to-refresh / pull-to-close in Telegram WebView
document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("gesturechange", (e) => e.preventDefault());

async function start() {
  const wasm = await init();
  const memory = wasm.memory;
  const game = new Game();

  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const renderer = new Renderer(canvas, game.grid_size(), game.cell_size());
  const followCam = new FollowCamera(window.innerWidth / window.innerHeight);
  const joystick = new Joystick();

  const timer = new THREE.Timer();
  let respawnTimer = -1;

  function loop(timestamp: number = 0) {
    requestAnimationFrame(loop);
    timer.update(timestamp);
    const dt = timer.getDelta();

    const alive = game.is_alive();

    if (!alive) {
      if (respawnTimer < 0) {
        respawnTimer = RESPAWN_DELAY;
      }
      respawnTimer -= dt;
      if (respawnTimer <= 0) {
        game.respawn();
        respawnTimer = -1;
      }
    } else {
      // Send joystick angle to WASM
      const jx = joystick.direction.x;
      const jy = joystick.direction.y;
      if (jx !== 0 || jy !== 0) {
        // Joystick: x=screen right, y=screen down
        // Camera looks along +Z, so screen-up = +Z = Rust +Y
        // Negate jy so screen-down → Rust -Y → Three.js -Z → visually down
        const angle = Math.atan2(-jy, -jx);
        game.set_target_angle(angle);
      }

      game.tick(dt);
    }

    // Read player data from WASM shared memory: [x, y, angle, alive]
    const pPtr = game.player_ptr();
    const pLen = game.player_len();
    if (pLen >= 4) {
      const pData = new Float32Array(memory.buffer, pPtr, pLen);
      const px = pData[0];
      const py = pData[1];
      const angle = pData[2];
      const isAlive = pData[3] > 0;

      // Rust 2D (x, y) → Three.js (x, 0.5, y)
      renderer.player.position.set(px, 0.5, py);
      renderer.player.visible = isAlive;

      // Rust forward: (cos(angle), sin(angle)) in Rust XY
      // Mapped to Three.js: X = cos(angle), Z = sin(angle)
      // But movement is negated (-jx, -jy), so actual screen direction is (-cos, -sin)
      // Three.js rotation.y: 0 = facing +Z, rotates clockwise
      renderer.player.rotation.y = Math.atan2(-Math.cos(angle), -Math.sin(angle));
    }

    // Read trail data from WASM shared memory
    const tPtr = game.trail_ptr();
    const tLen = game.trail_len();
    if (tLen >= 4) {
      const tData = new Float32Array(memory.buffer, tPtr, tLen);
      renderer.updateTrail(tData, tLen / 2);
    } else {
      renderer.updateTrail(null, 0);
    }

    // TODO: smooth polygon edges (disabled — debug grid cells first)
    // if (game.zone_dirty()) {
    //   const zPtr = game.zone_polygon_ptr();
    //   const zLen = game.zone_polygon_len();
    //   if (zLen >= 6) {
    //     const zData = new Float32Array(memory.buffer, zPtr, zLen);
    //     renderer.updateZonePolygon(zData, zLen / 2);
    //   }
    // }

    // Grid cells only
    if (game.grid_dirty()) {
      const gPtr = game.grid_cells_ptr();
      const gLen = game.grid_cells_len();
      const gridData = new Uint8Array(memory.buffer, gPtr, gLen);
      renderer.updateZoneGrid(gridData);
    }

    followCam.update(renderer.player.position);
    renderer.render(followCam.camera);
  }

  loop();
}

start();
