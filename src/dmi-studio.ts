import * as vscode from "vscode";
import { defaultFrameSize, Dmi, DmiSnapshot } from "../shared/dmi";
import {
    EditorInput,
    errorMessage,
    ExtensionHostMessageHandler,
    FromWebviewMessage,
    MessageHandler,
    MessageType,
    RevealTarget,
    ToWebviewMessage
} from "../shared/messaging";
import { Disposable } from "./dispose";
import { parseDelay } from "../shared/delay";
import { defaultDmiSize, dmiFileName, freeDmiName, hasDmiExtension, parseDmiSize } from "./newDmi";
import { locationKind, parseOpenStateArgs } from "./openState";
import { getNonce } from "./util";

const extensionNamespace = "DMI-Studio";
const defaultZoom = 2;
const revealTimeout = 30000;
const listedNames = 3;
const dmiFilters = { DMI: ["dmi"] };
const compareError = "Could not compare DMI files. ";

const dreamLensId = "horizon-dev-team.ss13-dreamlens";
const dreamLensContext = "dmiStudio.dreamLensAvailable";
const dreamLensFindUsages = "ss13studio.findUsages";

async function exists(uri: vscode.Uri) {
    try {
        await vscode.workspace.fs.stat(uri);
        return true;
    } catch {
        return false;
    }
}

function asUri(value: unknown) {
    return value instanceof vscode.Uri ? value : undefined;
}

async function reportErrors(prefix: string, action: () => Promise<unknown>) {
    try {
        await action();
    } catch (error) {
        await vscode.window.showErrorMessage(prefix + String(error));
    }
}

async function readSnapshot(uri: vscode.Uri): Promise<DmiSnapshot> {
    if (uri.scheme === "untitled")
        return { document: new Dmi(defaultFrameSize, defaultFrameSize).toData() };
    const bytes = await vscode.workspace.fs.readFile(uri);
    return { file: Uint8Array.from(bytes).buffer };
}

async function readEditorSnapshot(uri: vscode.Uri): Promise<DmiSnapshot> {
    const snapshot = await readSnapshot(uri);
    return "file" in snapshot
        ? { document: (await Dmi.fromSnapshot(snapshot)).toData() }
        : snapshot;
}

class DmiDocument extends Disposable implements vscode.CustomDocument {
    static async create(uri: vscode.Uri, backupId?: string, readOnly = false) {
        if (!readOnly && uri.scheme !== "untitled") {
            readOnly = vscode.workspace.fs.isWritableFileSystem(uri.scheme) === false;
            if (!readOnly && !backupId) {
                const stat = await vscode.workspace.fs.stat(uri);
                readOnly = Boolean((stat.permissions ?? 0) & vscode.FilePermission.Readonly);
            }
        }
        const snapshot = await readEditorSnapshot(backupId ? vscode.Uri.parse(backupId) : uri);
        return new DmiDocument(uri, snapshot, readOnly);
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

    private constructor(
        readonly uri: vscode.Uri,
        private content: DmiSnapshot,
        readonly readOnly: boolean
    ) {
        super();
    }

    get snapshot() {
        return this.content;
    }

    edit(data: DmiSnapshot, label: string) {
        if (this.readOnly) return;
        const previous = this.content;
        this.content = data;
        this.changes.fire({
            label,
            undo: () => {
                this.reset(previous);
                void vscode.window.showInformationMessage("Undid: " + label);
            },
            redo: () => {
                this.reset(data);
                void vscode.window.showInformationMessage("Redid: " + label);
            }
        });
    }

    private reset(content: DmiSnapshot) {
        this.content = content;
        this.resets.fire(content);
    }

    async saveAs(target: vscode.Uri, cancellation: vscode.CancellationToken) {
        if (this.readOnly) return;
        const dmi = await Dmi.fromSnapshot(this.content);
        const onDisk = await readSnapshot(target)
            .then(snapshot => Dmi.fromSnapshot(snapshot))
            .catch(() => undefined);
        if (onDisk && dmi.isSame(onDisk)) return;
        if (cancellation.isCancellationRequested) return;
        const bytes = await dmi.getFileData();
        if (!cancellation.isCancellationRequested)
            await vscode.workspace.fs.writeFile(target, bytes);
    }

    async revert(cancellation: vscode.CancellationToken) {
        const snapshot = await readEditorSnapshot(this.uri);
        if (!cancellation.isCancellationRequested) this.reset(snapshot);
    }
}

export class DmiEditorProvider
    extends Disposable
    implements vscode.CustomEditorProvider<DmiDocument>
{
    private static readonly editor = extensionNamespace + ".editor";
    private static readonly preview = extensionNamespace + ".preview";

    private readonly changes = this.track(
        new vscode.EventEmitter<vscode.CustomDocumentEditEvent<DmiDocument>>()
    );
    readonly onDidChangeCustomDocument = this.changes.event;

    private readonly editors = new Set<{
        document: DmiDocument;
        panel: vscode.WebviewPanel;
        messaging: ExtensionHostMessageHandler;
    }>();
    private readonly readyPanels = new WeakSet<vscode.WebviewPanel>();
    private readonly pendingReveals = new Map<string, { reveal: RevealTarget; time: number }>();
    private dreamLens = false;

    public static register(context: vscode.ExtensionContext) {
        const provider = new DmiEditorProvider(context);
        provider.track(
            vscode.window.registerCustomEditorProvider(DmiEditorProvider.editor, provider)
        );
        const preview: vscode.CustomReadonlyEditorProvider<DmiDocument> = {
            openCustomDocument: (uri, options) => DmiDocument.create(uri, options.backupId, true),
            resolveCustomEditor: (document, panel) => provider.resolveCustomEditor(document, panel)
        };
        provider.track(
            vscode.window.registerCustomEditorProvider(DmiEditorProvider.preview, preview)
        );
        const newDmi = (resource?: unknown) => provider.newDmi(asUri(resource));
        provider.track(vscode.commands.registerCommand(extensionNamespace + ".new", newDmi));
        provider.track(
            vscode.commands.registerCommand(extensionNamespace + ".newInFolder", newDmi)
        );
        provider.track(
            vscode.commands.registerCommand(extensionNamespace + ".sort", () => {
                const active = provider.activeEditor();
                if (active && !active.document.readOnly)
                    active.messaging.sendEvent({ type: MessageType.SortEvent });
            })
        );
        provider.track(
            vscode.commands.registerCommand(extensionNamespace + ".compare", (uri?: vscode.Uri) =>
                provider.compareCommand(uri)
            )
        );
        provider.track(
            vscode.commands.registerCommand(
                extensionNamespace + ".openState",
                (...args: unknown[]) => provider.openState(args)
            )
        );
        provider.track(
            vscode.commands.registerCommand(
                extensionNamespace + ".findUsages",
                (resource?: unknown, state?: unknown) =>
                    provider.findUsages(
                        asUri(resource),
                        typeof state === "string" ? state : undefined
                    )
            )
        );
        provider.track(vscode.extensions.onDidChange(() => provider.detectDreamLens()));
        provider.detectDreamLens();
        return provider;
    }

    private constructor(private readonly context: vscode.ExtensionContext) {
        super();
    }

    private detectDreamLens() {
        const available = vscode.extensions.getExtension(dreamLensId) !== undefined;
        void vscode.commands.executeCommand("setContext", dreamLensContext, available);
        if (available === this.dreamLens) return;
        this.dreamLens = available;
        for (const entry of this.editors)
            entry.messaging.sendEvent({ type: MessageType.IntegrationEvent, dreamLens: available });
    }

    private async resolveLocation(location: unknown) {
        if (location instanceof vscode.Uri) return location;
        if (typeof location !== "string") return undefined;
        const kind = locationKind(location);
        if (kind === "uri") return vscode.Uri.parse(location, true);
        if (kind === "absolute") return vscode.Uri.file(location);
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            const candidate = vscode.Uri.joinPath(folder.uri, location.replace(/\\/g, "/"));
            if (await exists(candidate)) return candidate;
        }
        return undefined;
    }

    private async openState(args: unknown[]) {
        const request = parseOpenStateArgs(args);
        try {
            if (typeof request === "string") throw Error(request);
            const { location, state, ...position } = request;
            const uri = await this.resolveLocation(location);
            if (!uri) throw Error("No such DMI file in the workspace: " + String(location));
            const reveal: RevealTarget | undefined =
                state === undefined ? undefined : { state, ...position };
            const key = uri.toString();
            const live = [...this.editors].find(
                entry =>
                    entry.document.uri.toString() === key &&
                    !entry.document.readOnly &&
                    entry.panel.visible &&
                    this.readyPanels.has(entry.panel)
            );
            if (reveal && !live) this.pendingReveals.set(key, { reveal, time: Date.now() });
            await this.openInEditor(uri);
            if (reveal && live)
                live.messaging.sendEvent({ type: MessageType.RevealStateEvent, reveal });
            return true;
        } catch (error) {
            void vscode.window.showErrorMessage(
                "DMI Studio could not open the state. " + errorMessage(error)
            );
            return false;
        }
    }

    private takeReveal(uri: vscode.Uri) {
        const key = uri.toString();
        const pending = this.pendingReveals.get(key);
        this.pendingReveals.delete(key);
        return pending && Date.now() - pending.time < revealTimeout ? pending.reveal : undefined;
    }

    private async findUsages(resource?: vscode.Uri, state?: string) {
        const uri = resource ?? this.activeEditor()?.document.uri;
        if (!this.dreamLens) {
            void vscode.window.showInformationMessage(
                "Finding usages in DM code needs the SS13 DreamLens extension."
            );
            return;
        }
        if (!uri || uri.scheme !== "file") {
            void vscode.window.showInformationMessage(
                "Open a saved DMI file to find its usages in DM code."
            );
            return;
        }
        try {
            await vscode.commands.executeCommand(dreamLensFindUsages, uri, state);
        } catch (error) {
            void vscode.window.showErrorMessage(
                "SS13 DreamLens could not search for usages. " + String(error)
            );
        }
    }

    private async confirmStateChange(
        document: DmiDocument | undefined,
        action: "rename" | "delete",
        names: string[]
    ) {
        if (!this.dreamLens || !document || document.uri.scheme !== "file" || !names.length)
            return true;
        const enabled = vscode.workspace
            .getConfiguration(extensionNamespace)
            .get<boolean>("dreamLens.confirmStateChanges", true);
        if (!enabled) return true;
        const shown = names.slice(0, listedNames).map(name => '"' + name + '"');
        const hidden = names.length - shown.length;
        const list = shown.join(", ") + (hidden ? " and " + hidden + " more" : "");
        const verb = action === "rename" ? "Rename" : "Delete";
        const findUsages = "Find Usages";
        const choice = await vscode.window.showWarningMessage(
            verb + " " + list + "?",
            {
                modal: true,
                detail:
                    (names.length === 1
                        ? "DM code that uses this icon state will no longer find it."
                        : "DM code that uses these icon states will no longer find them.") +
                    " Setting: DMI-Studio.dreamLens.confirmStateChanges."
            },
            verb,
            findUsages
        );
        if (choice === findUsages)
            void this.findUsages(document.uri, names.length === 1 ? names[0] : undefined);
        return choice === verb;
    }

    private newDmi(resource?: vscode.Uri) {
        return reportErrors("Could not create the DMI file. ", async () => {
            const folder = resource && (await this.folderOf(resource));
            const sizeText = await vscode.window.showInputBox({
                title: "Create DMI File",
                prompt: "Frame size in pixels: width x height",
                value: defaultDmiSize,
                validateInput: text => {
                    const size = parseDmiSize(text);
                    return typeof size === "string" ? size : undefined;
                }
            });
            if (sizeText === undefined) return;
            const size = parseDmiSize(sizeText);
            if (typeof size === "string") return;
            const target = folder ? await this.askFileName(folder) : await this.askSaveLocation();
            if (!target) return;
            await vscode.workspace.fs.writeFile(
                target,
                await new Dmi(size.width, size.height).getFileData()
            );
            await this.openInEditor(target);
        });
    }

    private openInEditor(uri: vscode.Uri) {
        return vscode.commands.executeCommand("vscode.openWith", uri, DmiEditorProvider.editor);
    }

    private async folderOf(resource: vscode.Uri) {
        const stat = await vscode.workspace.fs.stat(resource);
        return stat.type & vscode.FileType.Directory
            ? resource
            : vscode.Uri.joinPath(resource, "..");
    }

    private async namesIn(folder: vscode.Uri) {
        try {
            return (await vscode.workspace.fs.readDirectory(folder)).map(([name]) => name);
        } catch {
            return [];
        }
    }

    private async askFileName(folder: vscode.Uri) {
        const names = await this.namesIn(folder);
        const taken = new Set(names.map(name => name.toLowerCase()));
        const value = freeDmiName(names);
        const typed = await vscode.window.showInputBox({
            title: "New DMI File",
            prompt: "File name in " + (vscode.workspace.asRelativePath(folder) || folder.fsPath),
            value,
            valueSelection: [0, value.lastIndexOf(".")],
            validateInput: text => {
                const name = dmiFileName(text);
                if (!name) return "Enter a file name without slashes or reserved characters.";
                if (taken.has(name.toLowerCase())) return name + " already exists.";
                return undefined;
            }
        });
        const name = typed === undefined ? undefined : dmiFileName(typed);
        if (!name) return undefined;
        const target = vscode.Uri.joinPath(folder, name);
        if (await exists(target)) throw Error(name + " already exists.");
        return target;
    }

    private defaultFolder() {
        const active =
            this.activeEditor()?.document.uri ?? vscode.window.activeTextEditor?.document.uri;
        if (active?.scheme === "file") return vscode.Uri.joinPath(active, "..");
        return vscode.workspace.workspaceFolders?.[0]?.uri;
    }

    private async askSaveLocation() {
        const folder = this.defaultFolder();
        const target = await vscode.window.showSaveDialog({
            title: "Create DMI File",
            saveLabel: "Create",
            filters: dmiFilters,
            defaultUri:
                folder && vscode.Uri.joinPath(folder, freeDmiName(await this.namesIn(folder)))
        });
        if (!target || hasDmiExtension(target.path)) return target;
        return target.with({ path: target.path + ".dmi" });
    }

    private activeEditor() {
        return [...this.editors].find(entry => entry.panel.active);
    }

    async openCustomDocument(uri: vscode.Uri, options: vscode.CustomDocumentOpenContext) {
        const document = await DmiDocument.create(uri, options.backupId);
        document.onDidChange(event => this.changes.fire({ document, ...event }));
        return document;
    }

    async resolveCustomEditor(document: DmiDocument, panel: vscode.WebviewPanel) {
        const messaging = this.setup(
            panel,
            () => ({
                mode: "editor",
                snapshot: document.snapshot,
                readOnly: document.readOnly
            }),
            document
        );
        const entry = { document, panel, messaging };
        this.editors.add(entry);
        const visibility = panel.onDidChangeViewState(() => {
            if (!panel.visible) this.readyPanels.delete(panel);
        });
        const subscription = document.onDidReset(snapshot =>
            messaging.sendEvent({ type: MessageType.DocumentChangedEvent, snapshot })
        );
        panel.onDidDispose(() => {
            subscription.dispose();
            visibility.dispose();
            this.editors.delete(entry);
        });
    }

    private async pickFile(label: string) {
        const files = await vscode.window.showOpenDialog({
            openLabel: label,
            filters: dmiFilters
        });
        return files?.[0];
    }

    private compareCommand(resource?: vscode.Uri) {
        return reportErrors(compareError, async () => {
            const active = this.activeEditor()?.document;
            const original = resource ?? active?.uri ?? (await this.pickFile("Select original"));
            if (!original) return;
            await this.compare(
                original,
                active?.uri.toString() === original.toString() ? active : undefined
            );
        });
    }

    private async compare(original: vscode.Uri, document?: DmiDocument) {
        const modified = await this.pickFile("Compare");
        if (!modified) return;
        const [left, right] = await Promise.all([
            document?.snapshot ?? readSnapshot(original),
            readSnapshot(modified)
        ]);
        const name = (uri: vscode.Uri) => uri.path.split("/").pop() || uri.toString();
        const panel = vscode.window.createWebviewPanel(
            extensionNamespace + ".comparison",
            name(original) + " ↔ " + name(modified),
            vscode.ViewColumn.Active
        );
        this.setup(panel, () => ({
            mode: "comparison",
            original: { name: name(original), snapshot: left },
            modified: { name: name(modified), snapshot: right }
        }));
    }

    private setup(panel: vscode.WebviewPanel, input: () => EditorInput, document?: DmiDocument) {
        const webview = panel.webview;
        const messaging: ExtensionHostMessageHandler = new MessageHandler(
            message => this.onMessage(input, message, document, panel),
            message => webview.postMessage(message)
        );
        webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist")]
        };
        webview.onDidReceiveMessage(message => messaging.handleMessage(message));
        webview.html = this.getHtml(webview);
        return messaging;
    }

    private async onMessage(
        input: () => EditorInput,
        message: FromWebviewMessage,
        document: DmiDocument | undefined,
        panel: vscode.WebviewPanel
    ): Promise<ToWebviewMessage | undefined> {
        switch (message.type) {
            case MessageType.ReadyRequest:
                this.readyPanels.add(panel);
                return {
                    type: MessageType.ReadyResponse,
                    input: input(),
                    dreamLens: this.dreamLens,
                    reveal:
                        document && !document.readOnly ? this.takeReveal(document.uri) : undefined,
                    defaultZoom:
                        vscode.workspace
                            .getConfiguration(extensionNamespace)
                            .get<number>("defaultZoom") || defaultZoom
                };
            case MessageType.EditEvent:
                document?.edit({ document: message.data }, message.label);
                break;
            case MessageType.CompareRequest:
                if (document)
                    await reportErrors(compareError, () => this.compare(document.uri, document));
                break;
            case MessageType.ClipboardRead:
            case MessageType.ClipboardWrite:
                try {
                    if (message.type === MessageType.ClipboardWrite) {
                        await vscode.env.clipboard.writeText(message.text);
                        return { type: MessageType.ClipboardResult, text: "" };
                    }
                    return {
                        type: MessageType.ClipboardResult,
                        text: await vscode.env.clipboard.readText()
                    };
                } catch (error) {
                    return { type: MessageType.ClipboardResult, text: "", error: String(error) };
                }
            case MessageType.Alert:
                await vscode.window.showErrorMessage(message.text);
                break;
            case MessageType.DelayPrompt: {
                const text = await vscode.window.showInputBox({
                    title: "Set Delay",
                    prompt:
                        "Delay in ticks (1/10 s) for every frame of " +
                        message.count +
                        (message.count === 1 ? " state" : " states"),
                    value: message.value,
                    placeHolder: "1",
                    validateInput: value => {
                        const delay = parseDelay(value);
                        return typeof delay === "string" ? delay : undefined;
                    }
                });
                const delay = text === undefined ? undefined : parseDelay(text);
                return {
                    type: MessageType.DelayPromptResult,
                    delay: typeof delay === "number" ? delay : undefined
                };
            }
            case MessageType.FindUsagesRequest:
                await this.findUsages(document?.uri, message.state);
                break;
            case MessageType.ConfirmStateChange:
                return {
                    type: MessageType.ConfirmResult,
                    proceed: await this.confirmStateChange(document, message.action, message.names)
                };
            case MessageType.Warning:
                void vscode.window.showWarningMessage(message.text);
                break;
            case MessageType.Info:
                void vscode.window.showInformationMessage(message.text);
                break;
        }
    }

    saveCustomDocument(document: DmiDocument, cancellation: vscode.CancellationToken) {
        return document.saveAs(document.uri, cancellation);
    }

    saveCustomDocumentAs(
        document: DmiDocument,
        destination: vscode.Uri,
        cancellation: vscode.CancellationToken
    ) {
        return document.saveAs(destination, cancellation);
    }

    revertCustomDocument(document: DmiDocument, cancellation: vscode.CancellationToken) {
        return document.revert(cancellation);
    }

    async backupCustomDocument(
        document: DmiDocument,
        context: vscode.CustomDocumentBackupContext,
        cancellation: vscode.CancellationToken
    ) {
        await document.saveAs(context.destination, cancellation);
        return {
            id: context.destination.toString(),
            delete: () =>
                Promise.resolve(vscode.workspace.fs.delete(context.destination)).catch(
                    () => undefined
                )
        };
    }

    private getHtml(webview: vscode.Webview) {
        const asset = (file: string) =>
            webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", file));
        const nonce = getNonce();
        return `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src ${
        webview.cspSource
    }; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="${asset("editor.css")}">
    <script nonce="${nonce}" src="${asset("editor.js")}" defer></script>
    <title>DMI Studio</title>
</head>
<body></body>
</html>`;
    }
}
