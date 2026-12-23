import { beforeEach, expect, jest, test } from "@jest/globals";
import { encodePng } from "@lunapaint/png-codec";
import { Dmi, DmiState } from "../shared/dmi";

type Listener = (value: unknown) => void;

class FakeUri {
    constructor(
        readonly scheme: string,
        readonly path: string,
        readonly fragment = ""
    ) {}
    static file(path: string) {
        return new FakeUri("file", path);
    }
    static parse(text: string) {
        const [, scheme, path, fragment] = /^(\w+):([^#]*)#?(.*)$/.exec(text) ?? [];
        return new FakeUri(scheme, path, fragment);
    }
    static joinPath(base: FakeUri, name: string) {
        const path = name === ".." ? base.path.replace(/\/[^/]*$/, "") : base.path + "/" + name;
        return new FakeUri(base.scheme, path);
    }
    with(change: { path?: string; fragment?: string }) {
        return new FakeUri(this.scheme, change.path ?? this.path, change.fragment ?? this.fragment);
    }
    toString() {
        return this.scheme + ":" + this.path + (this.fragment && "#" + this.fragment);
    }
}

class FakeEmitter {
    private readonly listeners = new Set<Listener>();
    readonly event = (listener: Listener) => {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    };
    fire(value: unknown) {
        for (const listener of this.listeners) listener(value);
    }
    dispose() {
        this.listeners.clear();
    }
}

const files = new Map<string, Uint8Array>();
const commands = new Map<string, (...args: unknown[]) => Promise<unknown>>();
const watchers = new FakeEmitter();
const warnings: string[] = [];
const errors: string[] = [];
let answer: string | undefined;
let saveTarget: FakeUri | undefined;
let editor: any; // eslint-disable-line @typescript-eslint/no-explicit-any

function readFile(uri: FakeUri) {
    const bytes = files.get(uri.path);
    return bytes
        ? Promise.resolve(bytes)
        : Promise.reject(Object.assign(Error("missing"), { code: "FileNotFound" }));
}

jest.mock(
    "vscode",
    () => ({
        Uri: FakeUri,
        EventEmitter: FakeEmitter,
        CancellationError: class extends Error {},
        RelativePattern: class {},
        FilePermission: { Readonly: 1 },
        FileType: { Directory: 2 },
        extensions: {
            getExtension: () => undefined,
            onDidChange: () => ({ dispose: () => undefined })
        },
        commands: {
            executeCommand: () => Promise.resolve(),
            registerCommand: (name: string, run: () => Promise<unknown>) => {
                commands.set(name, run);
                return { dispose: () => undefined };
            }
        },
        window: {
            registerCustomEditorProvider: (name: string, provider: unknown) => {
                if (name === "DMI-Studio.editor") editor = provider;
                return { dispose: () => undefined };
            },
            showInformationMessage: () => Promise.resolve(),
            showErrorMessage: (text: string) => Promise.resolve(void errors.push(text)),
            showWarningMessage: (text: string) => {
                warnings.push(text);
                return Promise.resolve(answer);
            },
            showInputBox: () => Promise.resolve("32x32"),
            showSaveDialog: () => Promise.resolve(saveTarget)
        },
        workspace: {
            createFileSystemWatcher: () => ({
                onDidChange: watchers.event,
                onDidCreate: watchers.event,
                dispose: () => undefined
            }),
            fs: {
                isWritableFileSystem: () => true,
                stat: async (uri: FakeUri) => (await readFile(uri), { permissions: 0 }),
                readFile,
                writeFile: async (uri: FakeUri, bytes: Uint8Array) =>
                    void files.set(uri.path, bytes),
                delete: async (uri: FakeUri) => void files.delete(uri.path)
            }
        }
    }),
    { virtual: true }
);

import { DmiEditorProvider } from "../src/dmi-studio";

const uri = FakeUri.file("/icons/a.dmi");
const token = { isCancellationRequested: false };

function named(name: string) {
    const dmi = new Dmi(1, 1);
    const state = new DmiState(name);
    state.frames = [DmiState.emptyFrame(1, 1)];
    dmi.states = [state];
    return dmi;
}

async function put(name: string, path = uri.path) {
    files.set(path, await named(name).getFileData());
}

async function namesOnDisk(path = uri.path) {
    return (await Dmi.parse(files.get(path) ?? new Uint8Array())).states.map(s => s.name);
}

async function shown(document: { snapshot: Parameters<typeof Dmi.fromSnapshot>[0] }) {
    return (await Dmi.fromSnapshot(document.snapshot)).states.map(s => s.name);
}

async function changeOutside(name: string) {
    await put(name);
    watchers.fire(uri);
    await new Promise(resolve => setTimeout(resolve, 50));
}

function openDocument(backupId?: string) {
    return editor.openCustomDocument(uri, { backupId });
}

beforeEach(async () => {
    files.clear();
    warnings.length = errors.length = 0;
    answer = undefined;
    saveTarget = undefined;
    DmiEditorProvider.register({} as Parameters<typeof DmiEditorProvider.register>[0]);
    await put("original");
});

test("saving asks before it replaces a file that changed on disk", async () => {
    const document = await openDocument();
    document.edit({ document: named("mine").toData() }, "Rename state");
    await put("theirs");
    await expect(editor.saveCustomDocument(document, token)).rejects.toThrow();
    expect(await namesOnDisk()).toEqual(["theirs"]);
    answer = "Overwrite";
    await editor.saveCustomDocument(document, token);
    expect(await namesOnDisk()).toEqual(["mine"]);
});

test("ordinary saves, undo and repeated saves never ask", async () => {
    const document = await openDocument();
    const edits: { undo(): void }[] = [];
    document.onDidChange((edit: { undo(): void }) => edits.push(edit));
    document.edit({ document: named("one").toData() }, "Rename state");
    await editor.saveCustomDocument(document, token);
    watchers.fire(uri);
    document.edit({ document: named("two").toData() }, "Rename state");
    await editor.saveCustomDocument(document, token);
    edits[1].undo();
    edits[0].undo();
    await editor.saveCustomDocument(document, token);
    expect(await namesOnDisk()).toEqual(["original"]);
    expect(warnings).toEqual([]);
});

test("an editor without unsaved edits follows changes on disk", async () => {
    const document = await openDocument();
    await changeOutside("theirs");
    expect(await shown(document)).toEqual(["theirs"]);
});

test("unsaved edits survive a change on disk", async () => {
    const document = await openDocument();
    document.edit({ document: named("mine").toData() }, "Rename state");
    await changeOutside("theirs");
    expect(await shown(document)).toEqual(["mine"]);
    expect(warnings).toHaveLength(1);
});

test("undoing past a reload asks before saving the older version", async () => {
    const document = await openDocument();
    let undo = () => undefined as void;
    document.onDidChange((edit: { undo(): void }) => (undo = edit.undo));
    document.edit({ document: named("mine").toData() }, "Rename state");
    await editor.saveCustomDocument(document, token);
    await changeOutside("theirs");
    undo();
    await expect(editor.saveCustomDocument(document, token)).rejects.toThrow();
    expect(await namesOnDisk()).toEqual(["theirs"]);
});

test("a restored backup still notices changes made while the editor was closed", async () => {
    const document = await openDocument();
    document.edit({ document: named("mine").toData() }, "Rename state");
    const destination = FakeUri.file("/backup/1");
    const backup = await editor.backupCustomDocument(document, { destination }, token);
    const unchanged = await openDocument(backup.id);
    expect(await shown(unchanged)).toEqual(["mine"]);
    await put("theirs");
    await expect(editor.saveCustomDocument(await openDocument(backup.id), token)).rejects.toThrow();
    await put("original");
    await editor.saveCustomDocument(unchanged, token);
    expect(await namesOnDisk()).toEqual(["mine"]);
});

test("a DMI that lost its metadata opens read-only and is never overwritten", async () => {
    const { data } = await encodePng({ data: new Uint8Array(16), width: 2, height: 2 });
    files.set(uri.path, data);
    const document = await openDocument();
    expect(document.readOnly).toBe(true);
    expect(warnings).toHaveLength(1);
    document.edit({ document: named("mine").toData() }, "Rename state");
    await editor.saveCustomDocument(document, token);
    expect(files.get(uri.path)).toBe(data);
});

test("an open DMI is not replaced by a copy that lost its metadata", async () => {
    const document = await openDocument();
    files.set(uri.path, (await encodePng({ data: new Uint8Array(16), width: 2, height: 2 })).data);
    watchers.fire(uri);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(await shown(document)).toEqual(["original"]);
    await expect(editor.revertCustomDocument(document, token)).rejects.toThrow();
});

test("creating a DMI asks before replacing a file found after adding the extension", async () => {
    saveTarget = FakeUri.file("/icons/a");
    const create = commands.get("DMI-Studio.new");
    await create?.();
    expect(await namesOnDisk()).toEqual(["original"]);
    answer = "Replace";
    await create?.();
    expect(await namesOnDisk()).toEqual([]);
    saveTarget = FakeUri.file("/icons/fresh");
    await create?.();
    expect(await namesOnDisk("/icons/fresh.dmi")).toEqual([]);
    expect(warnings).toHaveLength(2);
    expect(errors).toEqual([]);
});
