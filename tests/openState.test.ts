import { describe, expect, test } from "@jest/globals";
import { DmiState } from "../shared/dmi";
import { findRevealState, revealCell } from "../shared/reveal";
import { locationKind, parseOpenStateArgs } from "../src/openState";

describe("DMI-Studio.openState arguments", () => {
    test("an object with a URI, state, direction and frame", () => {
        expect(
            parseOpenStateArgs([
                { uri: "file:///c%3A/code/icons/mob.dmi", state: "walk", dir: 4, frame: 2 }
            ])
        ).toEqual({
            location: "file:///c%3A/code/icons/mob.dmi",
            state: "walk",
            dir: 4,
            frame: 2,
            movement: undefined
        });
    });

    test("positional (file, state) arguments, the order DreamLens commands use", () => {
        expect(parseOpenStateArgs(["icons/obj/box.dmi", "box"])).toEqual({
            location: "icons/obj/box.dmi",
            state: "box"
        });
        expect(parseOpenStateArgs(["icons/obj/box.dmi"])).toEqual({
            location: "icons/obj/box.dmi",
            state: undefined
        });
    });

    test("invalid arguments are explained", () => {
        expect(parseOpenStateArgs([])).toMatch(/uri/);
        expect(parseOpenStateArgs([{ state: "a" }])).toMatch(/uri/);
        expect(parseOpenStateArgs([{ uri: "a.dmi", state: 3 }])).toMatch(/state/);
        expect(parseOpenStateArgs([{ uri: "a.dmi", state: "a", dir: 3 }])).toMatch(/dir/);
        expect(parseOpenStateArgs([{ uri: "a.dmi", state: "a", frame: 0 }])).toMatch(/frame/);
        expect(parseOpenStateArgs([{ uri: "a.dmi", state: "a", frame: 1.5 }])).toMatch(/frame/);
    });

    test("URIs, absolute paths and workspace-relative paths are told apart", () => {
        expect(locationKind("file:///home/me/a.dmi")).toBe("uri");
        expect(locationKind("vscode-remote://ssh/a.dmi")).toBe("uri");
        expect(locationKind("C:\\code\\a.dmi")).toBe("absolute");
        expect(locationKind("c:/code/a.dmi")).toBe("absolute");
        expect(locationKind("/home/me/a.dmi")).toBe("absolute");
        expect(locationKind("\\\\server\\share\\a.dmi")).toBe("absolute");
        expect(locationKind("icons/mob/a.dmi")).toBe("relative");
    });
});

describe("revealing a state", () => {
    const state = (name: string, movement = false) => new DmiState(name, 0, false, movement);

    test("finds the state by exact name, preferring the non-movement one", () => {
        const states = [state("walk", true), state("walk"), state("Walk"), state("run", true)];
        expect(findRevealState(states, { state: "walk" })).toBe(1);
        expect(findRevealState(states, { state: "walk", movement: true })).toBe(0);
        expect(findRevealState(states, { state: "run" })).toBe(3);
        expect(findRevealState(states, { state: "missing" })).toBe(-1);
        expect(findRevealState([state("")], { state: "" })).toBe(0);
    });

    test("maps a BYOND direction and 1-based frame to a frame cell", () => {
        const fourDirs = { dirs: 4, framecount: 3 };
        expect(revealCell(fourDirs)).toBeUndefined();
        expect(revealCell(fourDirs, 2)).toBe(0);
        expect(revealCell(fourDirs, 1)).toBe(1);
        expect(revealCell(fourDirs, 8, 3)).toBe(2 * 4 + 3);
        expect(revealCell(fourDirs, undefined, 2)).toBe(4);
        expect(revealCell(fourDirs, 5, 9)).toBe(2 * 4);
        expect(revealCell({ dirs: 8, framecount: 1 }, 9)).toBe(7);
    });
});
