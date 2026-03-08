import * as THREE from "three";
import init, { Game } from "paper-io-engine";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { Joystick } from "./input";

const RESPAWN_DELAY = 1.0; // seconds
const NUM_BOTS = 3;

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

  // Spawn bots
  for (let i = 0; i < NUM_BOTS; i++) {
    game.add_bot();
  }

  const stride = game.player_stride();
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
        const angle = Math.atan2(-jy, -jx);
        game.set_target_angle(angle);
      }

      game.tick(dt);
    }

    // Read all players from WASM shared memory
    const pCount = game.player_count();
    const pPtr = game.players_ptr();
    const pLen = game.players_len();

    if (pLen > 0) {
      const pData = new Float32Array(memory.buffer, pPtr, pLen);

      // Ensure visuals exist for all players
      for (let i = 0; i < pCount; i++) {
        const id = pData[i * stride + 4];
        const color = game.player_color(id);
        renderer.ensurePlayer(id, color);
      }

      // Update all cubes
      renderer.updatePlayers(pData, pCount, stride);

      // Update trails and zones per player
      for (let i = 0; i < pCount; i++) {
        const id = pData[i * stride + 4];
        const color = game.player_color(id);

        // Trail
        const tPtr = game.trail_ptr(i);
        const tLen = game.trail_len(i);
        if (tLen >= 4) {
          const tData = new Float32Array(memory.buffer, tPtr, tLen);
          renderer.updateTrail(id, tData, tLen / 2);
        } else {
          renderer.updateTrail(id, null, 0);
        }

        // Zone polygon
        if (game.zone_dirty(i)) {
          const zPtr = game.zone_polygon_ptr(i);
          const zLen = game.zone_polygon_len(i);
          if (zLen >= 6) {
            const zData = new Float32Array(memory.buffer, zPtr, zLen);
            renderer.updateZonePolygon(id, zData, zLen / 2, color);
          }
        }
      }
    }

    // Grid cells
    if (game.grid_dirty()) {
      const gPtr = game.grid_cells_ptr();
      const gLen = game.grid_cells_len();
      const gridData = new Uint8Array(memory.buffer, gPtr, gLen);
      renderer.updateZoneGrid(gridData);
    }

    // Camera follows human player (id=1, first player)
    const humanPos = renderer.getPlayerPosition(1);
    if (humanPos) {
      followCam.update(humanPos);
    }
    renderer.render(followCam.camera);
  }

  loop();
}

start();
