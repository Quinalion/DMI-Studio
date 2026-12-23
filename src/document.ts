import { createHash } from "crypto";
import * as vscode from "vscode";
import { defaultFrameSize, Dmi, DmiSnapshot } from "../shared/dmi";
import { Disposable } from "./dispose";

type DiskState = { hash?: string };
type Version = { snapshot: DmiSnapshot; disk: DiskState };

const missingMetadata = "The file has no valid DMI metadata.";

function hashOf(bytes: Uint8Array) {
    return createHash("sha256").update(bytes).digest("hex");
}

export function fileName(uri: vscode.Uri) {
    return uri.path.split("/").pop() || uri.toString();
}

async function readIfExists(uri: vscode.Uri) {
    try {
        return await vscode.workspace.fs.readFile(uri);
    } catch (error) {
        if ((error as { code?: unknown }).code === "FileNotFound") return undefined;
        throw error;
    }
}

function emptySnapshot(): DmiSnapshot {
    return { document: new Dmi(defaultFrameSize, defaultFrameSize).toData() };
}

export async function readSnapshot(uri: vscode.Uri): Promise<DmiSnapshot> {
    if (uri.scheme === "untitled") return emptySnapshot();
    const bytes = await vscode.workspace.fs.readFile(uri);
    return { file: Uint8Array.from(bytes).buffer };
}

export class DmiDocument extends Disposable implements vscode.CustomDocument {
    static async create(uri: vscode.Uri, backupId?: string, preview = false) {
        if (uri.scheme === "untitled" && !backupId)
            return new DmiDocument(uri, { snapshot: emptySnapshot(), disk: {} }, preview);
        const writable = vscode.workspace.fs.isWritableFileSystem(uri.scheme) !== false;
        let readOnly = preview || !writable;
        if (!readOnly && !backupId) {
            const stat = await vscode.workspace.fs.stat(uri);
            readOnly = Boolean((stat.permissions ?? 0) & vscode.FilePermission.Readonly);
        }
        const backup = backupId ? vscode.Uri.parse(backupId) : undefined;
        const bytes = await vscode.workspace.fs.readFile(backup?.with({ fragment: "" }) ?? uri);
        const { dmi, image } = await Dmi.readImage(bytes);
        if (!dmi && !readOnly) {
            readOnly = true;
            void vscode.window.showWarningMessage(
                fileName(uri) +
                    " has no valid DMI metadata, so its states cannot be read. " +
                    "It opened read-only to keep the file intact."
            );
        }
        const snapshot = { document: (dmi ?? Dmi.fromImage(image)).toData() };
        const hash = backup ? backup.fragment || undefined : hashOf(bytes);
        const document = new DmiDocument(uri, { snapshot, disk: { hash } }, readOnly);
        if (backup) document.saved = undefined;
        if (writable && uri.scheme !== "untitled") document.watch();
        return document;
    }

    private readonly changes = this.track(
        new vscode.EventEmitter<{
            label: string;
            undo(): void;
            redo(): void;
        }>()
    );
    readonly onDidChange = this.changes.event;

    private readonly resets = this.track(new vscode.EventEmitter<DmiSnapshot>());
    readonly onDidReset = this.resets.event;

    private saved?: Version;
    private reportedHash?: string;
    private queue: Promise<unknown> = Promise.resolve();

    private constructor(
        readonly uri: vscode.Uri,
        private current: Version,
        readonly readOnly: boolean
    ) {
        super();
        this.saved = current;
    }

    get snapshot() {
        return this.current.snapshot;
    }

    edit(snapshot: DmiSnapshot, label: string) {
        if (this.readOnly) return;
        const previous = this.current;
        const next = { snapshot, disk: previous.disk };
        this.current = next;
        this.changes.fire({
            label,
            undo: () => {
                this.reset(previous);
                void vscode.window.showInformationMessage("Undid: " + label);
            },
            redo: () => {
                this.reset(next);
                void vscode.window.showInformationMessage("Redid: " + label);
            }
        });
    }

    private reset(version: Version) {
        this.current = version;
        this.resets.fire(version.snapshot);
    }

    private enqueue<T>(action: () => Promise<T>) {
        const result = this.queue.then(action);
        this.queue = result.catch(() => undefined);
        return result;
    }

    private watch() {
        const folder = vscode.Uri.joinPath(this.uri, "..");
        const watcher = this.track(
            vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, "*"))
        );
        const refresh = (changed: vscode.Uri) => {
            if (changed.toString() === this.uri.toString())
                void this.enqueue(() => this.refresh()).catch(() => undefined);
        };
        this.track(watcher.onDidChange(refresh));
        this.track(watcher.onDidCreate(refresh));
    }

    private async refresh() {
        const bytes = await readIfExists(this.uri);
        if (!bytes) return;
        const hash = hashOf(bytes);
        const version = this.current;
        if (hash === version.disk.hash) return;
        if (version === this.saved) {
            const { dmi } = await Dmi.readImage(bytes);
            if (dmi && this.current === version) {
                this.saved = { snapshot: { document: dmi.toData() }, disk: { hash } };
                this.reset(this.saved);
                return;
            }
        }
        if (this.readOnly || hash === this.reportedHash) return;
        this.reportedHash = hash;
        void vscode.window.showWarningMessage(
            fileName(this.uri) +
                " changed on disk. The editor kept its version and will ask before saving over the file."
        );
    }

    save(cancellation: vscode.CancellationToken) {
        return this.enqueue(async () => {
            if (this.readOnly) return;
            const version = this.current;
            const dmi = await Dmi.fromSnapshot(version.snapshot);
            const onDisk = await readIfExists(this.uri);
            if (onDisk) {
                const hash = hashOf(onDisk);
                const parsed = await Dmi.readImage(onDisk).catch(() => undefined);
                if (parsed?.dmi && dmi.isSame(parsed.dmi)) {
                    version.disk.hash = hash;
                    this.saved = version;
                    return;
                }
                if (hash !== version.disk.hash) await this.confirmOverwrite();
            }
            const bytes = await dmi.getFileData();
            if (cancellation.isCancellationRequested) return;
            await vscode.workspace.fs.writeFile(this.uri, bytes);
            version.disk.hash = hashOf(bytes);
            this.saved = version;
        });
    }

    private async confirmOverwrite() {
        const overwrite = "Overwrite";
        const choice = await vscode.window.showWarningMessage(
            fileName(this.uri) + " changed on disk. Overwrite it?",
            {
                modal: true,
                detail:
                    "Saving replaces the version on disk with the one in the editor. " +
                    "To load the version on disk instead, cancel and run File: Revert File."
            },
            overwrite
        );
        if (choice !== overwrite) throw new vscode.CancellationError();
    }

    async saveAs(target: vscode.Uri, cancellation: vscode.CancellationToken) {
        if (this.readOnly) return;
        const bytes = await (await Dmi.fromSnapshot(this.snapshot)).getFileData();
        if (!cancellation.isCancellationRequested)
            await vscode.workspace.fs.writeFile(target, bytes);
    }

    async backup(destination: vscode.Uri, cancellation: vscode.CancellationToken) {
        const { hash = "" } = this.current.disk;
        await this.saveAs(destination, cancellation);
        return destination.with({ fragment: hash }).toString();
    }

    revert(cancellation: vscode.CancellationToken) {
        return this.enqueue(async () => {
            if (this.uri.scheme === "untitled") {
                this.saved = { snapshot: emptySnapshot(), disk: {} };
                return this.reset(this.saved);
            }
            const bytes = await vscode.workspace.fs.readFile(this.uri);
            const { dmi, image } = await Dmi.readImage(bytes);
            if (!dmi && !this.readOnly) throw Error(missingMetadata);
            if (cancellation.isCancellationRequested) return;
            const snapshot = { document: (dmi ?? Dmi.fromImage(image)).toData() };
            this.saved = { snapshot, disk: { hash: hashOf(bytes) } };
            this.reset(this.saved);
        });
    }
}
