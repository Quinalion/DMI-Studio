import { DmiState } from "./dmi";
import type { RevealTarget } from "./messaging";

export function findRevealState(
    states: Pick<DmiState, "name" | "movement">[],
    target: Pick<RevealTarget, "state" | "movement">
) {
    const named = states.flatMap((state, i) => (state.name === target.state ? [i] : []));
    const wanted = target.movement ?? false;
    return named.find(i => states[i].movement === wanted) ?? named[0] ?? -1;
}

export function revealCell(
    state: Pick<DmiState, "dirs" | "framecount">,
    dir?: number,
    frame?: number
) {
    if (dir === undefined && frame === undefined) return undefined;
    const row = dir === undefined ? -1 : DmiState.DIR_ORDER.indexOf(dir);
    const direction = row >= 0 && row < state.dirs ? row : 0;
    const time = Math.min(Math.max((frame ?? 1) - 1, 0), state.framecount - 1);
    return time * state.dirs + direction;
}
