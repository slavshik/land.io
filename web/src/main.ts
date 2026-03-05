import * as THREE from "three";
import { Renderer } from "./renderer";
import { FollowCamera } from "./camera";
import { Joystick } from "./input";

const MOVE_SPEED = 10; // units per second
const ROTATE_SPEED = 8; // lerp factor for rotation

async function start() {
  const canvas = document.getElementById("game") as HTMLCanvasElement;

  const renderer = new Renderer(canvas);
  const followCam = new FollowCamera(window.innerWidth / window.innerHeight);
  const joystick = new Joystick();

  const player = renderer.player;
  const timer = new THREE.Timer();

  // Movement direction in world space
  const moveDir = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();
  const upAxis = new THREE.Vector3(0, 1, 0);

  function loop(timestamp: number = 0) {
    requestAnimationFrame(loop);
    timer.update(timestamp);
    const dt = timer.getDelta();

    // Read joystick input
    // joystick.x → world X (right), joystick.y → world Z (screen down = +Z)
    const jx = joystick.direction.x;
    const jy = joystick.direction.y;

    if (jx !== 0 || jy !== 0) {
      moveDir.set(-jx, 0, -jy).normalize();

      // Move player
      player.position.x += moveDir.x * MOVE_SPEED * dt;
      player.position.z += moveDir.z * MOVE_SPEED * dt;

      // Smooth rotation toward movement direction
      const targetAngle = Math.atan2(moveDir.x, moveDir.z);
      targetQuat.setFromAxisAngle(upAxis, targetAngle);
      player.quaternion.slerp(targetQuat, 1 - Math.exp(-ROTATE_SPEED * dt));
    }

    followCam.update(player.position);
    renderer.render(followCam.camera);
  }

  loop();
}

start();
