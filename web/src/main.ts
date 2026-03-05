import init, { ping } from "../../crates/engine/pkg";

async function start() {
  await init();
  console.log(ping());

  const canvas = document.getElementById("game") as HTMLCanvasElement;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#16213e";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#e94560";
  ctx.font = "24px monospace";
  ctx.fillText("🎮 paper-io engine: " + ping(), 40, 60);
}

start();
