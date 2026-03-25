/// A* pathfinding on a 2D grid with 8-directional movement and octile heuristic.

use std::cmp::Ordering;
use std::collections::BinaryHeap;

const ASTAR_MAX_ITERATIONS: u32 = 5000;

#[derive(Clone, Eq, PartialEq)]
struct AstarNode {
    f: u32,
    g: u32,
    col: u32,
    row: u32,
}

impl Ord for AstarNode {
    fn cmp(&self, other: &Self) -> Ordering {
        other.f.cmp(&self.f).then_with(|| other.g.cmp(&self.g))
    }
}

impl PartialOrd for AstarNode {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn octile_heuristic(a: (u32, u32), b: (u32, u32)) -> u32 {
    let dx = (a.0 as i32 - b.0 as i32).unsigned_abs();
    let dy = (a.1 as i32 - b.1 as i32).unsigned_abs();
    let (min, max) = if dx < dy { (dx, dy) } else { (dy, dx) };
    10 * max + 4 * min
}

pub fn astar_path(
    grid_size: u32,
    start: (u32, u32),
    goal: (u32, u32),
    is_blocked: impl Fn(u32, u32) -> bool,
) -> Option<Vec<(u32, u32)>> {
    if start == goal {
        return Some(vec![start]);
    }

    let n = grid_size as usize;
    let total = n * n;
    let key = |col: u32, row: u32| (row as usize) * n + (col as usize);

    let mut g_score = vec![u32::MAX; total];
    let mut came_from: Vec<u32> = vec![u32::MAX; total];
    let mut closed = vec![false; total];

    let start_key = key(start.0, start.1);
    g_score[start_key] = 0;

    let mut open = BinaryHeap::new();
    open.push(AstarNode {
        f: octile_heuristic(start, goal),
        g: 0,
        col: start.0,
        row: start.1,
    });

    const DIRS: [(i32, i32, u32); 8] = [
        (-1, 0, 10),
        (1, 0, 10),
        (0, -1, 10),
        (0, 1, 10),
        (-1, -1, 14),
        (-1, 1, 14),
        (1, -1, 14),
        (1, 1, 14),
    ];

    let mut iterations = 0u32;

    while let Some(current) = open.pop() {
        iterations += 1;
        if iterations > ASTAR_MAX_ITERATIONS {
            return None;
        }

        let ck = key(current.col, current.row);
        if closed[ck] {
            continue;
        }
        closed[ck] = true;

        if current.col == goal.0 && current.row == goal.1 {
            let mut path = Vec::new();
            let mut cur = key(goal.0, goal.1);
            loop {
                let row = (cur / n) as u32;
                let col = (cur % n) as u32;
                path.push((col, row));
                let parent = came_from[cur];
                if parent == u32::MAX || cur == start_key {
                    break;
                }
                cur = parent as usize;
            }
            path.reverse();
            return Some(path);
        }

        for &(dc, dr, cost) in &DIRS {
            let nc = current.col as i32 + dc;
            let nr = current.row as i32 + dr;
            if nc < 0 || nc >= grid_size as i32 || nr < 0 || nr >= grid_size as i32 {
                continue;
            }
            let (nc, nr) = (nc as u32, nr as u32);
            let nk = key(nc, nr);

            if closed[nk] || is_blocked(nc, nr) {
                continue;
            }

            // Prevent diagonal corner-cutting: both adjacent cardinal
            // cells must be passable to allow a diagonal move.
            if dc != 0 && dr != 0 {
                let card_col = (current.col as i32 + dc) as u32;
                let card_row = (current.row as i32 + dr) as u32;
                if is_blocked(card_col, current.row) || is_blocked(current.col, card_row) {
                    continue;
                }
            }

            let new_g = current.g + cost;
            if new_g < g_score[nk] {
                g_score[nk] = new_g;
                came_from[nk] = ck as u32;
                let h = octile_heuristic((nc, nr), goal);
                open.push(AstarNode {
                    f: new_g + h,
                    g: new_g,
                    col: nc,
                    row: nr,
                });
            }
        }
    }

    None
}
