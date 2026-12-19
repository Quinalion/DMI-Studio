import { useEffect, useRef } from "react";
import {
    DirNames,
    Dmi,
    DmiState,
    frameUrl,
    loadRgba,
    pngPrefix,
    StateMetadata,
    validDirs
} from "../../shared/dmi";
import { FrameCell, FrameImage } from "../../shared/batch";
import { ClipboardResult, MessageType } from "../../shared/messaging";
import {
    ClipboardAction,
    ClipboardUnit,
    decideClipboard,
    isMac,
    shortcutAction,
    ShortcutMatcher
} from "./clipboardLogic";
import { editingText } from "./selection";
import { messageHandler } from "./state";
import { notify } from "./host";

type ClipboardState = StateMetadata & { frames_encoded: string[] };
type Payload =
    | { kind: "states"; states: ClipboardState[] }
    | { kind: "frames"; cells: FrameCell[] };
type Clip = Payload | { kind: "images"; files: Blob[] };
const header = "DMI Studio clipboard/1";
const legacy = "EncodedDmiStateHeaderIHateThis:";
const textType = "text/plain";
const pngType = "image/png";
const readTimeout = 1500;
const writeTimeout = 3000;
const renderTimeout = 500;
const fallbackDelay = 250;
const clipboardActions: ClipboardAction[] = ["copy", "cut", "paste"];

export async function copyState(state: DmiState): Promise<ClipboardState> {
    return { ...state.metadata(), frames_encoded: await Promise.all(state.frames.map(frameUrl)) };
}

export async function pasteState(state: ClipboardState) {
    return DmiState.fromMetadata(state, await Promise.all(state.frames_encoded.map(loadRgba)));
}

export async function copyFrame({ time, dir, image }: FrameImage): Promise<FrameCell> {
    return { time, dir, png: await frameUrl(image) };
}

export async function pastedImages(files: Blob[]) {
    return Promise.all(
        files.map(async blob => {
            const file = await Dmi.readImage(new Uint8Array(await blob.arrayBuffer()));
            return { ...file, name: blob instanceof File ? blob.name : "png" };
        })
    );
}

function isPng(value: unknown) {
    return typeof value === "string" && value.startsWith(pngPrefix);
}

function payloadText(text: string) {
    for (const line of [header + "\r\n", header + "\n"])
        if (text.startsWith(line)) return text.slice(line.length);
    return undefined;
}

function decode(text: string): Payload | undefined {
    const body = payloadText(text);
    let payload;
    if (body !== undefined) payload = JSON.parse(body);
    else if (text.startsWith(legacy))
        payload = { kind: "states", states: [JSON.parse(text.slice(legacy.length))] };
    else return undefined;
    if (
        payload?.kind === "states" &&
        Array.isArray(payload.states) &&
        payload.states.length &&
        payload.states.every(
            (s: ClipboardState) =>
                s &&
                typeof s.name === "string" &&
                validDirs.includes(s.dirs) &&
                Array.isArray(s.frames_encoded) &&
                s.frames_encoded.length > 0 &&
                s.frames_encoded.length % s.dirs === 0 &&
                s.frames_encoded.every(isPng) &&
                Array.isArray(s.delays) &&
                s.delays.every(Number.isFinite) &&
                (s.hotspots === null || Array.isArray(s.hotspots))
        )
    )
        return payload;
    if (
        payload?.kind === "frames" &&
        Array.isArray(payload.cells) &&
        payload.cells.length &&
        payload.cells.every(
            (c: FrameCell) =>
                c &&
                isPng(c.png) &&
                Number.isSafeInteger(c.time) &&
                c.time >= 0 &&
                Number.isInteger(c.dir) &&
                c.dir >= 0 &&
                c.dir < DirNames.length
        )
    )
        return payload;
    throw Error("Invalid DMI clipboard data.");
}

type ClipboardSnapshot = { text: string; files: File[] };

function snapshotOf(event?: ClipboardEvent): ClipboardSnapshot | undefined {
    if (!event?.clipboardData) return undefined;
    return {
        text: event.clipboardData.getData("text/plain"),
        files: Array.from(event.clipboardData.files)
    };
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number) {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Clipboard access timed out.")), milliseconds);
        promise.then(
            value => {
                clearTimeout(timer);
                resolve(value);
            },
            error => {
                clearTimeout(timer);
                reject(error);
            }
        );
    });
}

async function write(payload: Promise<Payload>, preview: () => Promise<Blob>) {
    const text = payload.then(value => header + "\n" + JSON.stringify(value));
    try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
            throw Error("No webview clipboard.");
        await withTimeout(
            navigator.clipboard.write([
                new ClipboardItem({
                    [textType]: text.then(value => new Blob([value], { type: textType })),
                    [pngType]: preview()
                })
            ]),
            writeTimeout
        );
    } catch {
        const reply = await messageHandler.sendRequest<ClipboardResult>({
            type: MessageType.ClipboardWrite,
            text: await text
        });
        if (reply.error) throw Error(reply.error);
    }
}

async function read(snapshot?: ClipboardSnapshot): Promise<Clip> {
    if (snapshot) {
        const payload = decode(snapshot.text);
        if (payload) return payload;
        const files = snapshot.files.filter(
            file => file.type === pngType || /\.(png|dmi)$/i.test(file.name)
        );
        if (files.length) return { kind: "images", files };
    }

    const items: ClipboardItems = navigator.clipboard?.read
        ? await withTimeout(navigator.clipboard.read(), readTimeout).catch(() => [])
        : [];
    for (const item of items) {
        if (!item.types.includes(textType)) continue;
        const payload = decode(await (await item.getType(textType)).text());
        if (payload) return payload;
    }
    const files = await Promise.all(
        items.filter(item => item.types.includes(pngType)).map(item => item.getType(pngType))
    );
    if (files.length) return { kind: "images", files };
    const reply = await messageHandler.sendRequest<ClipboardResult>({
        type: MessageType.ClipboardRead
    });
    if (reply.error) throw Error(reply.error);
    const payload = decode(reply.text);
    if (payload) return payload;
    throw Error("Copy DMI states, frames, or a PNG first.");
}

export function quantity(count: number, unit: ClipboardUnit) {
    return count + " " + unit + (count === 1 ? "" : "s");
}

const mac = isMac(navigator.platform || navigator.userAgent);
const doneVerbs = { copy: "Copied", cut: "Cut", paste: "Pasted" };

type Options = {
    readOnly: boolean;
    canPaste: boolean;
    unit: ClipboardUnit;
    payload: () => Promise<Payload>;
    preview: () => Promise<Blob>;
    remove: () => void;
    preparePaste: (clip: Clip) => Promise<{ apply: () => void; count: number }>;
};

export function useBatchClipboard(document: object, selected: number[], options: Options) {
    const selection = selected.join(",");
    const version = useRef({ document, selection });
    if (version.current.document !== document || version.current.selection !== selection)
        version.current = { document, selection };
    const latest = useRef({ selected, options });
    latest.current = { selected, options };

    const mounted = useRef(false);
    const rendered = useRef<(() => void) | undefined>();
    useEffect(() => {
        rendered.current?.();
        rendered.current = undefined;
    });
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    function nextRender() {
        return new Promise<void>(resolve => {
            const timer = setTimeout(resolve, renderTimeout);
            rendered.current = () => {
                clearTimeout(timer);
                resolve();
            };
        });
    }

    const queue = useRef(Promise.resolve());
    const matcher = useRef(new ShortcutMatcher());
    const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

    function decide(action: ClipboardAction, target?: Event) {
        const { selected, options } = latest.current;
        const text = window.getSelection();
        return decideClipboard({
            action,
            selectedCount: selected.length,
            canPaste: options.canPaste,
            readOnly: options.readOnly,
            editingText: !!target && editingText(target, true),
            textSelected: !!text && !text.isCollapsed && !!text.toString().trim(),
            unit: options.unit
        });
    }

    function enqueue(action: ClipboardAction, snapshot?: ClipboardSnapshot) {
        queue.current = queue.current.then(() => run(action, snapshot));
    }

    async function run(action: ClipboardAction, snapshot?: ClipboardSnapshot) {
        if (!mounted.current) return;
        const decision = decide(action);
        if (decision.kind === "notify") return notify.warn(decision.message);
        if (decision.kind === "native") return;
        const { selected, options } = latest.current;
        const origin = version.current;
        try {
            let commit: (() => void) | undefined;
            let count = selected.length;
            if (action === "paste") {
                const paste = await options.preparePaste(await read(snapshot));
                commit = paste.apply;
                count = paste.count;
            } else {
                await write(options.payload(), options.preview);
                if (action === "cut") commit = options.remove;
            }
            if (commit) {
                if (!mounted.current || origin !== version.current)
                    throw Error(
                        action === "cut"
                            ? "The selection changed before Cut finished. It was copied but not removed."
                            : "The selection changed before Paste finished. Paste again."
                    );
                const rendering = nextRender();
                commit();
                await rendering;
            }
            const into = action === "paste" && options.unit === "cell" ? " into" : "";
            notify.info(doneVerbs[action] + into + " " + quantity(count, options.unit));
        } catch (error) {
            notify.failure(error);
        }
    }

    function onClipboardEvent(action: ClipboardAction, event: ClipboardEvent) {
        if (decide(action, event).kind === "native") return;
        event.preventDefault();
        const match = matcher.current.event(action, performance.now());
        if (match.cancel !== undefined) {
            clearTimeout(timers.current.get(match.cancel));
            timers.current.delete(match.cancel);
        }
        if (match.run) enqueue(action, snapshotOf(event));
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.repeat) return;
        const action = shortcutAction(event, mac);
        if (!action || decide(action, event).kind === "native") return;
        const id = matcher.current.keydown(action);
        timers.current.set(
            id,
            setTimeout(() => {
                timers.current.delete(id);
                if (matcher.current.fallback(id, performance.now())) enqueue(action);
            }, fallbackDelay)
        );
    }

    useEffect(() => {
        const listeners = clipboardActions.map(action => {
            const listener = (event: ClipboardEvent) => onClipboardEvent(action, event);
            window.addEventListener(action, listener);
            return () => window.removeEventListener(action, listener);
        });
        window.addEventListener("keydown", onKeyDown);
        return () => {
            for (const remove of listeners) remove();
            window.removeEventListener("keydown", onKeyDown);
            for (const timer of timers.current.values()) clearTimeout(timer);
            timers.current.clear();
        };
    }, []);

    return {
        copy: () => enqueue("copy"),
        cut: () => enqueue("cut"),
        paste: () => enqueue("paste"),
        canPaste: options.canPaste && !options.readOnly
    };
}
