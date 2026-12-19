export type ClipboardAction = "copy" | "cut" | "paste";
export type ClipboardUnit = "cell" | "state";

type KeyInfo = {
    code: string;
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
};

export function isMac(platform: string) {
    return /mac|iphone|ipad/i.test(platform);
}

export function shortcutLetter(event: Pick<KeyInfo, "code" | "key">) {
    if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase();
    return /^Key([A-Z])$/.exec(event.code)?.[1].toLowerCase();
}

export function shortcutAction(event: KeyInfo, mac: boolean): ClipboardAction | undefined {
    if (event.altKey || event.shiftKey) return undefined;
    const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!primary) return undefined;
    const letter = shortcutLetter(event);
    return letter === "c" ? "copy" : letter === "x" ? "cut" : letter === "v" ? "paste" : undefined;
}

type TextEntryInfo = {
    tagName: string;
    type?: string;
    isContentEditable?: boolean;
    role?: string | null;
};

const textInputTypes = new Set(["", "text", "search", "number", "email", "url", "password", "tel"]);

export function isTextEntry(node: TextEntryInfo) {
    if (node.isContentEditable || node.role === "textbox") return true;
    const tag = node.tagName.toUpperCase();
    if (tag === "TEXTAREA") return true;
    return tag === "INPUT" && textInputTypes.has((node.type ?? "").toLowerCase());
}

export type ClipboardContext = {
    action: ClipboardAction;
    selectedCount: number;
    canPaste: boolean;
    readOnly: boolean;
    editingText: boolean;
    textSelected: boolean;
    unit: ClipboardUnit;
};

type ClipboardDecision = { kind: "native" } | { kind: "run" } | { kind: "notify"; message: string };

export function decideClipboard(context: ClipboardContext): ClipboardDecision {
    const { action } = context;
    if (context.editingText) return { kind: "native" };
    if (action !== "copy" && context.readOnly)
        return { kind: "notify", message: "This DMI is open read-only." };
    if (action === "paste")
        return context.canPaste
            ? { kind: "run" }
            : {
                  kind: "notify",
                  message:
                      context.unit === "cell"
                          ? "Select a destination cell, then paste."
                          : "Paste is not available here."
              };
    if (context.selectedCount) return { kind: "run" };
    if (context.textSelected) return { kind: "native" };
    return {
        kind: "notify",
        message:
            "Select " +
            (context.unit === "cell" ? "frame cells" : "states") +
            " to " +
            action +
            " first."
    };
}

const lateEventWindow = 2000;

export class ShortcutMatcher {
    private nextId = 0;
    private readonly waiting: { id: number; action: ClipboardAction }[] = [];
    private readonly ranAlone: { action: ClipboardAction; time: number }[] = [];

    constructor(private readonly window = lateEventWindow) {}

    keydown(action: ClipboardAction) {
        const id = this.nextId++;
        this.waiting.push({ id, action });
        return id;
    }

    fallback(id: number, now: number) {
        const index = this.waiting.findIndex(entry => entry.id === id);
        if (index < 0) return false;
        const [{ action }] = this.waiting.splice(index, 1);
        this.ranAlone.push({ action, time: now });
        return true;
    }

    event(action: ClipboardAction, now: number): { run: boolean; cancel?: number } {
        const index = this.waiting.findIndex(entry => entry.action === action);
        if (index >= 0) {
            const [{ id }] = this.waiting.splice(index, 1);
            return { run: true, cancel: id };
        }
        this.prune(now);
        const late = this.ranAlone.findIndex(entry => entry.action === action);
        if (late >= 0) {
            this.ranAlone.splice(late, 1);
            return { run: false };
        }
        return { run: true };
    }

    private prune(now: number) {
        while (this.ranAlone.length && now - this.ranAlone[0].time >= this.window)
            this.ranAlone.shift();
    }
}
