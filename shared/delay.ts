import { Dmi, DmiState } from "./dmi";

const precision = 1000;
const maxDelay = 100000;
const delayHint = "Enter a delay in ticks, such as 1 or 0.5.";
const positiveDelay = "The delay must be greater than 0 ticks.";

export const singleFrameMessage =
    "Single-frame states are not animated, so they have no delay. Add frames first.";

export function formatDelay(delay: number) {
    return String(Math.round(delay * precision) / precision);
}

export function parseDelay(text: string): number | string {
    const value = text.trim().replace(",", ".");
    if (!value) return delayHint;
    if (!/^(-\s*\d*\.?\d+|\d*\.?\d+|\d+\.)$/.test(value))
        return '"' + text.trim() + '" is not a number. ' + delayHint;
    const delay = Math.round(Number(value.replace(/\s/g, "")) * precision) / precision;
    if (!(delay > 0)) return positiveDelay;
    if (delay > maxDelay) return "The delay must be at most " + maxDelay + " ticks.";
    return delay;
}

export function commonDelay(state: DmiState) {
    const delays = state.frameDelays();
    return delays.every(delay => delay === delays[0]) ? delays[0] : undefined;
}

function withDelays(state: DmiState, delays: number[]) {
    const next = state.clone();
    next.delays = delays;
    return next;
}

export function setFrameDelay(state: DmiState, index: number, delay: number) {
    if (!state.animated) throw Error(singleFrameMessage);
    const delays = state.frameDelays();
    if (delays[index] === delay) return undefined;
    return withDelays(
        state,
        delays.map((value, i) => (i === index ? delay : value))
    );
}

export function setAllDelays(state: DmiState, delay: number) {
    if (!state.animated) return undefined;
    const delays = state.frameDelays();
    if (state.delays.length === delays.length && delays.every(value => value === delay))
        return undefined;
    return withDelays(
        state,
        delays.map(() => delay)
    );
}

export function setStatesDelay(dmi: Dmi, indices: number[], delay: number) {
    const targets = new Set(indices);
    let changed = 0;
    let skipped = 0;
    const next = new Dmi(dmi.width, dmi.height);
    next.states = dmi.states.map((state, i) => {
        if (!targets.has(i)) return state;
        if (!state.animated) {
            skipped++;
            return state;
        }
        const updated = setAllDelays(state, delay);
        if (updated) changed++;
        return updated ?? state;
    });
    return { dmi: next, changed, skipped };
}
