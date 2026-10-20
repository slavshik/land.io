/**
 * Control messages to and from the game server, JSON text frames. The
 * server's side is `crates/server/src/protocol.rs`; game state comes as
 * binary frames (`wire.ts`).
 */

export const PROTOCOL = 1;

export interface Resume {
    room: number;
    seat: number;
    secret: number;
}

export interface Grades {
    xp: number;
    level: number;
    mmr: number;
    league: string;
    season: number;
}

export interface RosterEntry {
    id: number;
    name: string;
    /** `0xRRGGBB`; 0 for a bot, which takes its palette colour. */
    color: number;
    bot: boolean;
}

export type ClientMsg =
    | { t: "hello"; v: number; token?: string; name: string; color: number; resume?: Resume }
    | { t: "in"; a: number }
    | { t: "respawn" }
    | { t: "ping"; c: number };

export type ServerMsg =
    | {
          t: "welcome";
          v: number;
          you: number;
          room: number;
          gridSize: number;
          cellSize: number;
          field: number[];
          tickRate: number;
          resume: Resume;
          grades: Grades;
      }
    | { t: "roster"; players: RosterEntry[] }
    | { t: "died"; by: number }
    | { t: "result"; xpGained: number; grades: Grades }
    | { t: "pong"; c: number }
    | { t: "error"; code: string };
