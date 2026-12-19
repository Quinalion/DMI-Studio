import { describe, expect, test } from "@jest/globals";
import { Dmi, DmiState } from "../shared/dmi";
import { defined } from "./defined";
import {
    commonDelay,
    formatDelay,
    parseDelay,
    setAllDelays,
    setFrameDelay,
    setStatesDelay
} from "../shared/delay";

function animated(name: string, frames: number, delays: number[] = []) {
    const state = new DmiState(name);
    state.frames = Array.from({ length: frames }, () => DmiState.emptyFrame(2, 2));
    state.delays = delays;
    return state;
}

async function reopen(dmi: Dmi) {
    return Dmi.parse(await dmi.getFileData());
}

describe("parsing typed delays", () => {
    test("accepts whole and decimal ticks, with a dot or a comma", () => {
        expect(parseDelay("2")).toBe(2);
        expect(parseDelay(" 0.5 ")).toBe(0.5);
        expect(parseDelay("1,5")).toBe(1.5);
        expect(parseDelay("0.25")).toBe(0.25);
    });

    test("rejects empty, zero, negative and non-numeric delays with a message", () => {
        for (const bad of ["", "  ", "0", "-1", "abc", "1..2", "Infinity", "1e400", "0.0001"])
            expect(typeof parseDelay(bad)).toBe("string");
    });

    test("negative and zero delays say what is wrong", () => {
        expect(parseDelay("-2")).toBe("The delay must be greater than 0 ticks.");
        expect(parseDelay("0")).toBe("The delay must be greater than 0 ticks.");
    });

    test("formats delays without floating point noise", () => {
        expect(formatDelay(0.1 + 0.2)).toBe("0.3");
        expect(formatDelay(2)).toBe("2");
    });
});

describe("changing delays", () => {
    test("one frame of an animated state", () => {
        const state = animated("run", 3);
        const next = defined(setFrameDelay(state, 1, 2.5));
        expect(next.delays).toEqual([1, 2.5, 1]);
        expect(state.delays).toEqual([]);
        expect(next.id).toBe(state.id);
        expect(setFrameDelay(next, 1, 2.5)).toBeUndefined();
    });

    test("all frames of a state", () => {
        const state = animated("run", 3, [1, 2, 3]);
        expect(commonDelay(state)).toBeUndefined();
        const next = defined(setAllDelays(state, 4));
        expect(next.delays).toEqual([4, 4, 4]);
        expect(commonDelay(next)).toBe(4);
        expect(setAllDelays(next, 4)).toBeUndefined();
        expect(commonDelay(animated("idle", 2))).toBe(1);
    });

    test("single-frame states have no animation delay to change", () => {
        expect(() => setFrameDelay(animated("still", 1), 0, 3)).toThrow(/single-frame/i);
        expect(setAllDelays(animated("still", 1), 3)).toBeUndefined();
    });

    test("several states at once, skipping single-frame states", () => {
        const dmi = new Dmi(2, 2);
        dmi.states = [animated("a", 2), animated("b", 1), animated("c", 3, [5, 5, 5])];
        const result = setStatesDelay(dmi, [0, 1, 2], 0.5);
        expect(result.changed).toBe(2);
        expect(result.skipped).toBe(1);
        expect(result.dmi.states.map(state => state.delays)).toEqual([
            [0.5, 0.5],
            [],
            [0.5, 0.5, 0.5]
        ]);
        expect(result.dmi.states[1]).toBe(dmi.states[1]);
        expect(dmi.states[0].delays).toEqual([]);
    });
});

describe("saved delays", () => {
    test("frame, state and group delays survive saving and reopening", async () => {
        const dmi = new Dmi(2, 2);
        dmi.states = [animated("one", 3), animated("all", 2), animated("x", 2), animated("y", 4)];
        dmi.states[0] = defined(setFrameDelay(dmi.states[0], 2, 1.5));
        dmi.states[1] = defined(setAllDelays(dmi.states[1], 3));
        const grouped = setStatesDelay(dmi, [2, 3], 0.25).dmi;
        const reopened = await reopen(grouped);
        expect(reopened.states.map(state => state.delays)).toEqual([
            [1, 1, 1.5],
            [3, 3],
            [0.25, 0.25],
            [0.25, 0.25, 0.25, 0.25]
        ]);
    });

    test("a delay list that does not match the frame count is written with one delay per frame", async () => {
        const dmi = new Dmi(2, 2);
        dmi.states = [animated("short", 3, [2]), animated("long", 2, [2, 3, 4])];
        expect(dmi.buildMetadata()).toContain("delay = 2,1,1\n");
        expect(dmi.buildMetadata()).toContain("delay = 2,3\n");
        const reopened = await reopen(dmi);
        expect(reopened.states.map(state => state.delays)).toEqual([
            [2, 1, 1],
            [2, 3]
        ]);
    });
});
