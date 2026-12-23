# DMI Studio

**Edit BYOND `.dmi` icon files in VS Code, many states and frames at a time.**

DMI Studio is a VS Code extension for editing Dream Maker icon files. Most of it is about group work: select a batch of states or frames, then move them, change their delays, or shift their pixels in one go.

It started as a fork of [AnturK/dmiEditor](https://github.com/AnturK/dmiEditor) 1.0.10 (commit `851d505`).

## Download

Grab the latest `.vsix` from the Releases page of this repository. The extension runs in desktop VS Code only.

## Getting Started

1. Install the `.vsix`. Either run `Extensions: Install from VSIX…` from the command palette and pick the file, or run `code --install-extension dmi-studio-<version>.vsix` with your version number.
2. Open a `.dmi` like any other file. If VS Code shows it as binary or opens it in another editor, use `Open With… > DMI Studio`.
3. To start from scratch, right-click a folder in the Explorer and choose `New DMI File Here`, or run `DMI Studio: Create DMI File` and pick a location. You'll be asked for a frame size (32x32 by default), and the empty DMI is written to disk before it opens, so saving works as usual. You don't need an open folder for this.

## Features

### Selection
- Ctrl/Cmd-click toggles a state or frame, Shift-click selects a range.
- Ctrl/Cmd+A selects everything in the current view. With a filter active, that means only the matches.
- Double-click a sprite to open its state. Click a state's name twice to rename it, or use `Rename` in the context menu.

### Reordering states
- Drag states onto the insertion line between cards, across rows too, or use the arrow buttons.
- A selected group moves as one block and keeps its internal order.
- `Sort` (or `DMI Studio: Sort States`) sorts case-insensitively and puts `walk2` before `walk10`.

### Frames and animation
- Click a column number to select every direction in that frame, then drag the column or move it with the arrows. Its delays and hotspots go with it.
- Shift pixels across all selected frames at once. Pixels pushed past the edge are clipped, the empty side turns transparent, and delays and hotspots don't move.
- Delays are in ticks (1/10 s) and can be decimal, written as `0.5` or `1,5`. Double-click a delay in the frame grid to change one frame, use `Delay for all frames` inside a state, or select several states and use `Delay…` (`Set Delay…` in the context menu) to set them together.
- Single-frame states aren't animated, so they have no delay.

### File settings
- Change the DMI dimensions, frame and direction counts, delays, loop count, and the movement and rewind flags.

### Viewing and comparing
- Search, zoom, a checkerboard background, and a choice of preview direction. Duplicate state names are flagged in the list.
- `Open With… > DMI Preview` opens a file read-only.
- `Compare` diffs two DMI files, marking added, removed, changed and reordered states. Click a sprite to see its frames and settings.

Every group edit is a single undo step.

## Copy and Paste

Cut, copy and paste work on groups of states or frames, and between different open DMIs. Right-click a sprite or frame, or use Ctrl+C, Ctrl+X and Ctrl+V (Cmd on macOS) while the editor has focus and you aren't typing in a text field. The shortcuts also work on non-Latin keyboard layouts.

Right-clicking an item that's already selected keeps the selection, so the action covers the whole group. Right-clicking an unselected item selects it first. If an action can't run, say because nothing is selected or the editor is read-only, a notification tells you why.

### In the state list
- Paste inserts after the last selected state, or at the end if nothing is selected.
- Copies keep names, directions, frames, delays, loops, flags and hotspots.
- Copying between DMIs only works when their frame sizes match.

### Inside a state
Each cell is one direction at one moment of the animation. Cut clears the selected cells but leaves the animation length alone. What paste does depends on the selection:

- One cell selected: the whole copied group lands with its original timing and direction rows, and columns are added on the right if needed.
- Several cells selected, one cell copied: every selected cell gets that image.
- Same number of cells selected and copied: they're replaced pair by pair, in on-screen row order.

Pasting into cells only changes pixels. Delays and hotspots belong to columns and stay where they are.

### PNG sheets
A PNG is cut into tiles of the DMI frame size, so both of its dimensions have to be exact multiples of that size.

- In the state list, each tile becomes a new state, in row order.
- In the frame grid, image rows map to directions when they fit. Bigger sheets fill consecutive frames in the target direction.

### Clipboard format
The whole selection goes to the clipboard as `text/plain`: a `DMI Studio clipboard/1` header, a newline, then JSON. That's how group pastes survive between windows. When the webview has image access, Copy also puts the first selected item on the clipboard as `image/png`.

## Works with SS13 DreamLens

[SS13 DreamLens](https://github.com/horizon-dev-team/ss13-dreamlens) handles the DM code side: `icon_state` completion, sprite previews on hover, diagnostics, an object inspector and a DMI asset browser. DMI Studio edits the DMI files. You can run them together, and neither depends on the other.

When DreamLens is installed and enabled, DMI Studio adds two things:

- **Find Usages.** It's in the editor toolbar and title bar, in the Explorer context menu for `.dmi` files, and as `Find Usages in Code` when you right-click a single state. It calls DreamLens's static search (`ss13studio.findUsages`) for the whole file or one state, and DreamLens lists the matches in a quick pick.
- **An optional prompt before renaming or deleting a state.** It offers a `Find Usages` button that opens the search instead. It's off by default; turn it on with the `DMI-Studio.dreamLens.confirmStateChanges` setting.

There's nothing to configure. DMI Studio checks for the `horizon-dev-team.ss13-dreamlens` extension and sets the `dmiStudio.dreamLensAvailable` context key, which also hides these items when DreamLens is missing or disabled.

Some limits come from DreamLens itself:

- Its search command shows results but doesn't return them, so DMI Studio can't count references or warn you with a number. The rename/delete prompt can only offer to run the search.
- It only finds static references, only inside the folder of the `.dme` it indexed, and does nothing while the index is still building.
- DMIs that are untitled or not yet saved to disk can't be searched.

## Building from Source

You'll need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.12+ or 24 LTS.

```sh
npm ci
npm test -- --runInBand
npm run package
```

The `.vsix` appears in the repo root. To debug, open the folder in VS Code and run `Run Extension` (F5).

Two details about the build: the pinned png-codec fork writes BYOND's compressed `Description` chunk right after `IHDR`, and esbuild bundles the Codicon stylesheet and font from the editor's CSS import.

## License

Licensed under **GPL-3.0**. See [LICENSE](./LICENSE) for details.

Originally created by [AnturK](https://github.com/AnturK) at https://github.com/AnturK/dmiEditor.

[vsmp-link]: https://marketplace.visualstudio.com/items?itemName=quinethor.dmi-studio