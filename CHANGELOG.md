# DMI Studio 1.0.0

- Added multi-selection, range selection and batch clipboard actions in the state list and frame grid.
- Added state reordering, timeline column moves and pixel shifts across selected frames.
- Forked from AnturK/dmiEditor at 851d505 (DMI Editor 1.0.10).

# DMI Studio 1.0.1

- Added logo and banner.

# DMI Studio 1.0.2

- Resized logo and banner.

# DMI Studio 1.0.3
- Fixed sprite thumbnails flickering on undo and redo. Unchanged animations now keep playing.
- State selection and the open state now follow the same sprites when states are reordered, including states with identical names.
- Added VS Code notifications for copy, cut, paste, undo, and redo. Clipboard notifications show how many states or frame cells were affected. Undo and redo notifications name the edit.

# DMI Studio 1.1.0
- `Find Usages` for a whole DMI or a single state, and a prompt before you rename or delete a state (turn it off with `DMI-Studio.dreamLens.confirmStateChanges`). Without DreamLens everything works as before.
- `DMI-Studio.openState` command, so other extensions can open a DMI at a specific state, direction and frame.
- `Delay for all frames` in the state view, and `Delay…` / `Set Delay…` to set the delay on several selected states at once. Each is a single undo step.
- `New DMI File Here` in the Explorer context menu for folders.

# DMI Studio 1.1.1
- Rename a state by clicking its name twice. The pause between clicks can be as long as you like. `Rename` is also in the context menu.
- The prompt before renaming or deleting a state is off by default now. Turn it back on with `DMI-Studio.dreamLens.confirmStateChanges`.
- State names with non-ASCII characters, such as Cyrillic, got corrupted on save. Names that earlier versions already broke still need to be renamed by hand.
- If a DMI changed on disk, saving now asks before overwriting it. If you have no unsaved edits, the editor just reloads the new version.
- A `.dmi` without valid DMI metadata opens read-only, so saving it can't wipe its states.
- When `Create DMI File` adds the `.dmi` extension to the name and that file already exists, it asks before replacing it.