/**
 * Zone ownership per grid cell, the same buffer the renderer's grid draws
 * from, for presentation-only questions such as "whose zone is under this
 * point". Replaced whenever the worker sends a dirty grid.
 */
let cells: Uint8Array | null = null;
let size = 0;
let cellSize = 1;

export function setOwnerGrid(grid: Uint8Array, gridSize: number, cell: number) {
    cells = grid;
    size = gridSize;
    cellSize = cell;
}

/** The id owning the cell under world point `x, y`, or 0 for open ground. */
export function ownerAt(x: number, y: number): number {
    if (!cells) return 0;
    const half = size * cellSize * 0.5;
    const col = Math.floor((x + half) / cellSize);
    const row = Math.floor((y + half) / cellSize);
    if (col < 0 || row < 0 || col >= size || row >= size) return 0;
    return cells[row * size + col];
}
