import { describe, expect, test } from "@jest/globals";
import {
    ClipboardContext,
    decideClipboard,
    isTextEntry,
    shortcutAction,
    shortcutLetter,
    ShortcutMatcher
} from "../media/editor/clipboardLogic";

const key = (code: string, key: string, modifiers: Partial<Record<string, boolean>> = {}) => ({
    code,
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers
});

describe("keyboard shortcuts", () => {
    test("Ctrl on Windows and Linux, Cmd on macOS", () => {
        expect(shortcutAction(key("KeyC", "c", { ctrlKey: true }), false)).toBe("copy");
        expect(shortcutAction(key("KeyX", "x", { ctrlKey: true }), false)).toBe("cut");
        expect(shortcutAction(key("KeyV", "v", { ctrlKey: true }), false)).toBe("paste");
        expect(shortcutAction(key("KeyC", "c", { metaKey: true }), true)).toBe("copy");
        expect(shortcutAction(key("KeyC", "c", { metaKey: true }), false)).toBeUndefined();
        expect(shortcutAction(key("KeyC", "c", { ctrlKey: true }), true)).toBeUndefined();
    });

    test("other modifiers and keys are not clipboard shortcuts", () => {
        expect(
            shortcutAction(key("KeyV", "V", { ctrlKey: true, shiftKey: true }), false)
        ).toBeUndefined();
        expect(
            shortcutAction(key("KeyC", "c", { ctrlKey: true, altKey: true }), false)
        ).toBeUndefined();
        expect(shortcutAction(key("KeyC", "c"), false)).toBeUndefined();
        expect(shortcutAction(key("KeyZ", "z", { ctrlKey: true }), false)).toBeUndefined();
    });

    test("non-Latin layouts fall back to the physical key", () => {
        expect(shortcutAction(key("KeyC", "с", { ctrlKey: true }), false)).toBe("copy");
        expect(shortcutAction(key("KeyV", "м", { ctrlKey: true }), false)).toBe("paste");
        expect(shortcutLetter(key("KeyA", "ф", { ctrlKey: true }))).toBe("a");
        expect(shortcutAction(key("KeyI", "c", { ctrlKey: true }), false)).toBe("copy");
    });
});

describe("what a clipboard shortcut does", () => {
    const base: ClipboardContext = {
        action: "copy",
        selectedCount: 2,
        canPaste: true,
        readOnly: false,
        editingText: false,
        textSelected: false,
        unit: "state"
    };

    test("text fields keep native clipboard behavior", () => {
        for (const action of ["copy", "cut", "paste"] as const)
            expect(decideClipboard({ ...base, action, editingText: true })).toEqual({
                kind: "native"
            });
    });

    test("selected items are copied, cut and pasted", () => {
        for (const action of ["copy", "cut", "paste"] as const)
            expect(decideClipboard({ ...base, action })).toEqual({ kind: "run" });
    });

    test("an empty selection explains itself unless page text is selected", () => {
        const empty = { ...base, selectedCount: 0 };
        expect(decideClipboard(empty)).toEqual({
            kind: "notify",
            message: "Select states to copy first."
        });
        expect(decideClipboard({ ...empty, action: "cut", unit: "cell" })).toEqual({
            kind: "notify",
            message: "Select frame cells to cut first."
        });
        expect(decideClipboard({ ...empty, textSelected: true })).toEqual({ kind: "native" });
    });

    test("paste without a destination and edits in read-only files are reported", () => {
        expect(
            decideClipboard({ ...base, action: "paste", canPaste: false, unit: "cell" })
        ).toEqual({ kind: "notify", message: "Select a destination cell, then paste." });
        expect(decideClipboard({ ...base, action: "paste", readOnly: true })).toEqual({
            kind: "notify",
            message: "This DMI is open read-only."
        });
        expect(decideClipboard({ ...base, action: "cut", readOnly: true })).toEqual({
            kind: "notify",
            message: "This DMI is open read-only."
        });
        expect(decideClipboard({ ...base, readOnly: true })).toEqual({ kind: "run" });
    });
});

test("only text-entry controls count as editing text", () => {
    expect(isTextEntry({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTextEntry({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(isTextEntry({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTextEntry({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTextEntry({ tagName: "DIV", role: "textbox" })).toBe(true);
    expect(isTextEntry({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTextEntry({ tagName: "SELECT" })).toBe(false);
    expect(isTextEntry({ tagName: "BUTTON" })).toBe(false);
});

describe("matching key presses with clipboard events", () => {
    test("an event that arrives in time replaces the keydown fallback", () => {
        const matcher = new ShortcutMatcher();
        const id = matcher.keydown("copy");
        expect(matcher.event("copy", 50)).toEqual({ run: true, cancel: id });
        expect(matcher.fallback(id, 250)).toBe(false);
    });

    test("a late event after the fallback ran is ignored", () => {
        const matcher = new ShortcutMatcher(2000);
        const id = matcher.keydown("paste");
        expect(matcher.fallback(id, 250)).toBe(true);
        expect(matcher.event("paste", 600)).toEqual({ run: false });
        expect(matcher.event("paste", 700)).toEqual({ run: true });
    });

    test("two quick presses without events run twice", () => {
        const matcher = new ShortcutMatcher();
        const first = matcher.keydown("paste");
        const second = matcher.keydown("paste");
        expect(matcher.fallback(first, 250)).toBe(true);
        expect(matcher.fallback(second, 260)).toBe(true);
    });

    test("two quick presses with events run twice, each once", () => {
        const matcher = new ShortcutMatcher();
        const first = matcher.keydown("paste");
        const second = matcher.keydown("paste");
        expect(matcher.event("paste", 40)).toEqual({ run: true, cancel: first });
        expect(matcher.event("paste", 60)).toEqual({ run: true, cancel: second });
        expect(matcher.fallback(first, 250)).toBe(false);
        expect(matcher.fallback(second, 260)).toBe(false);
    });

    test("events pair with key presses of the same action only, and expire", () => {
        const matcher = new ShortcutMatcher(2000);
        const copy = matcher.keydown("copy");
        expect(matcher.event("cut", 10)).toEqual({ run: true });
        expect(matcher.fallback(copy, 250)).toBe(true);
        expect(matcher.event("copy", 2300)).toEqual({ run: true });
    });
});
