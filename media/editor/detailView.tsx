import React, { useRef } from "react";
import { DmiState, Dirs } from "../../shared/dmi";
import { CommitInput, SpriteImage } from "./components";
import {
    commonDelay,
    formatDelay,
    parseDelay,
    setAllDelays,
    setFrameDelay,
    singleFrameMessage
} from "../../shared/delay";
import { changedMessage, confirmStateChange, notify } from "./host";
import { CellReveal, FrameGrid } from "./frameGrid";

const previewDirections = [
    Dirs.NORTHWEST,
    Dirs.NORTH,
    Dirs.NORTHEAST,
    Dirs.WEST,
    undefined,
    Dirs.EAST,
    Dirs.SOUTHWEST,
    Dirs.SOUTH,
    Dirs.SOUTHEAST
];

export function StateDetailView({
    state,
    readOnly,
    pushUpdate,
    dreamLens = false,
    reveal
}: {
    state: DmiState;
    readOnly: boolean;
    pushUpdate: (state: DmiState, label: string) => void;
    dreamLens?: boolean;
    reveal?: CellReveal;
}) {
    const latest = useRef(state);
    latest.current = state;

    function edit(label: string, change: (next: DmiState) => void) {
        if (readOnly) return;
        const next = state.clone();
        change(next);
        pushUpdate(next, label);
    }

    function editCount(value: string, apply: (count: number) => void) {
        const count = Number(value);
        if (Number.isSafeInteger(count) && count > 0) apply(count);
    }

    async function rename(name: string) {
        if (name === state.name) return;
        const before = state;
        if (!(await confirmStateChange("rename", [state.name], dreamLens))) return;
        if (latest.current !== before) return notify.warn(changedMessage);
        edit("Rename state", next => {
            next.name = name;
        });
    }

    function changeDelay(
        value: string,
        change: (delay: number) => DmiState | undefined,
        label: string
    ) {
        if (readOnly) return;
        const delay = parseDelay(value);
        if (typeof delay === "string") return notify.warn(delay);
        const next = change(delay);
        if (next) pushUpdate(next, label);
    }

    function updateDelay(index: number, value: string) {
        changeDelay(value, delay => setFrameDelay(state, index, delay), "Change frame delay");
    }

    const shared = commonDelay(state);
    const { animated } = state;

    return (
        <section>
            <header className="sectionHeader">
                <h2>{state.name || "(unnamed state)"}</h2>
            </header>
            <div className="stateProperties">
                <label className="field">
                    Name
                    <CommitInput
                        label="State name"
                        value={state.name}
                        readOnly={readOnly}
                        onChange={name => void rename(name)}
                    />
                </label>
                <label className="field">
                    Directions
                    <select
                        disabled={readOnly}
                        value={state.dirs}
                        onChange={event => {
                            const value = Number(event.target.value);
                            edit("Change directions", next => next.setDirs(value));
                        }}
                    >
                        <option value={1}>1</option>
                        <option value={4}>4</option>
                        <option value={8}>8</option>
                    </select>
                </label>
                <label className="field">
                    Frames
                    <CommitInput
                        label="Frames"
                        className="numberInput"
                        inputMode="numeric"
                        readOnly={readOnly}
                        value={String(state.framecount)}
                        onChange={value =>
                            editCount(value, count => {
                                if (count !== state.framecount)
                                    edit("Change frame count", next => next.setFramecount(count));
                            })
                        }
                    />
                </label>
                <label className="field" title={animated ? undefined : singleFrameMessage}>
                    Delay for all frames
                    <CommitInput
                        label="Delay for all frames, in ticks"
                        className="numberInput"
                        inputMode="decimal"
                        readOnly={readOnly}
                        disabled={!animated}
                        placeholder={animated ? "mixed" : "–"}
                        value={animated && shared !== undefined ? formatDelay(shared) : ""}
                        onChange={value =>
                            changeDelay(
                                value,
                                delay => setAllDelays(state, delay),
                                "Change delay of all frames"
                            )
                        }
                    />
                </label>
                <label className="field">
                    Loops
                    <CommitInput
                        label="Loop count"
                        className="numberInput"
                        inputMode="numeric"
                        readOnly={readOnly}
                        disabled={state.loop === 0}
                        value={state.loop === 0 ? "∞" : String(state.loop)}
                        onChange={value =>
                            editCount(value, count => {
                                if (count !== state.loop)
                                    edit("Change loop count", next => {
                                        next.loop = count;
                                    });
                            })
                        }
                    />
                </label>
                <label className="field checkbox">
                    <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={state.loop === 0}
                        onChange={() =>
                            edit("Change loop count", next => {
                                next.loop = next.loop === 0 ? 1 : 0;
                            })
                        }
                    />
                    Infinite
                </label>
                <label className="field checkbox">
                    <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={state.movement}
                        onChange={() =>
                            edit("Change movement flag", next => {
                                next.movement = !next.movement;
                            })
                        }
                    />
                    Movement
                </label>
                <label className="field checkbox">
                    <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={state.rewind}
                        onChange={() =>
                            edit("Change rewind flag", next => {
                                next.rewind = !next.rewind;
                            })
                        }
                    />
                    Rewind
                </label>
            </div>
            <div className="directionalDetailPreview">
                {state.dirs === 1 ? (
                    <SpriteImage state={state} direction={Dirs.SOUTH} />
                ) : (
                    <div className="dirGrid">
                        {previewDirections.map((direction, i) =>
                            direction && (state.dirs === 8 || i % 2 === 1) ? (
                                <SpriteImage key={i} state={state} direction={direction} />
                            ) : (
                                <div key={i} />
                            )
                        )}
                    </div>
                )}
            </div>
            <FrameGrid
                state={state}
                readOnly={readOnly}
                update={pushUpdate}
                updateDelay={updateDelay}
                reveal={reveal}
            />
        </section>
    );
}
