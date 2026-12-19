import { defaultFrameSize } from "../shared/dmi";

export const defaultDmiSize = defaultFrameSize + "x" + defaultFrameSize;
const extension = ".dmi";
const maxSide = 1024;

export function parseDmiSize(text: string): { width: number; height: number } | string {
    const value = text.trim() || defaultDmiSize;
    const match = /^(\d+)\s*(?:[x×*]\s*(\d+))?$/i.exec(value);
    if (!match)
        return "Enter a size such as " + defaultDmiSize + ", or one number for square frames.";
    const width = Number(match[1]);
    const height = Number(match[2] ?? match[1]);
    if (width < 1 || height < 1 || width > maxSide || height > maxSide)
        return "Width and height must be whole numbers from 1 to " + maxSide + ".";
    return { width, height };
}

export function freeDmiName(existing: Iterable<string>) {
    const taken = new Set([...existing].map(name => name.toLowerCase()));
    for (let i = 1; ; i++) {
        const name = "new-" + i + extension;
        if (!taken.has(name)) return name;
    }
}

export function dmiFileName(text: string) {
    const name = text.trim();
    if (!name || /[\\/:*?"<>|]/.test(name) || /^\.+$/.test(name)) return undefined;
    return hasDmiExtension(name) ? name : name + extension;
}

export function hasDmiExtension(name: string) {
    return name.toLowerCase().endsWith(extension);
}
