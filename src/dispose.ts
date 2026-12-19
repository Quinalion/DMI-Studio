import * as vscode from "vscode";

function disposeAll(disposables: vscode.Disposable[]) {
    while (disposables.length) disposables.pop()?.dispose();
}

export abstract class Disposable {
    private isDisposed = false;

    protected disposables: vscode.Disposable[] = [];

    public dispose() {
        if (this.isDisposed) return;
        this.isDisposed = true;
        disposeAll(this.disposables);
    }

    protected track<T extends vscode.Disposable>(value: T): T {
        if (this.isDisposed) value.dispose();
        else this.disposables.push(value);
        return value;
    }
}
