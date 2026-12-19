const byondDirs = [1, 2, 4, 8, 5, 6, 9, 10];
const stateError = "state must be a string.";

type OpenStateRequest = {
    location: unknown;
    state?: string;
    dir?: number;
    frame?: number;
    movement?: boolean;
};

const isLocation = (value: unknown) =>
    typeof value === "string" || (typeof value === "object" && value !== null && "scheme" in value);
const isString = (value: unknown): value is string => typeof value === "string";
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const isDir = (value: unknown): value is number =>
    typeof value === "number" && byondDirs.includes(value);
const isFrame = (value: unknown): value is number =>
    Number.isSafeInteger(value) && Number(value) >= 1;

function optional<T>(
    value: unknown,
    guard: (value: unknown) => value is T
): value is T | undefined {
    return value === undefined || guard(value);
}

export function parseOpenStateArgs(args: unknown[]): OpenStateRequest | string {
    const [first, second] = args;
    if (isLocation(first))
        return optional(second, isString) ? { location: first, state: second } : stateError;
    if (typeof first !== "object" || first === null) return "Pass { uri, state?, dir?, frame? }.";
    const { uri, state, dir, frame, movement } = first as Record<string, unknown>;
    if (!isLocation(uri)) return "uri must be a URI, or a path to a .dmi file.";
    if (!optional(state, isString)) return stateError;
    if (!optional(dir, isDir))
        return "dir must be a BYOND direction: " + byondDirs.join(", ") + ".";
    if (!optional(frame, isFrame)) return "frame must be a whole number from 1.";
    if (!optional(movement, isBoolean)) return "movement must be true or false.";
    return { location: uri, state, dir, frame, movement };
}

export function locationKind(text: string): "uri" | "absolute" | "relative" {
    if (/^[a-z]:[\\/]/i.test(text) || /^[\\/]/.test(text)) return "absolute";
    if (/^[a-z][\w+.-]+:/i.test(text)) return "uri";
    return "relative";
}
