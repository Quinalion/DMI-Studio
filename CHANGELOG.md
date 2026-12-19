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