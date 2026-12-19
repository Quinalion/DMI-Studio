import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./dmi-studio.css";
import { Dirs, Dmi, DmiState } from "../../shared/dmi";
import { MessageType, ReadyResponseMessage, RevealTarget } from "../../shared/messaging";
import { findRevealState, revealCell } from "../../shared/reveal";
import { StateDetailView } from "./detailView";
import { StateList } from "./listView";
import { CommitInput, IconButton } from "./components";
import { CompareView, Comparison } from "./compareView";
import { listen, messageHandler, session } from "./state";
import { findUsages, notify } from "./host";
import { CellReveal } from "./frameGrid";

const directions = [Dirs.SOUTH, Dirs.WEST, Dirs.NORTH, Dirs.EAST];
const directionNames = ["South", "West", "North", "East"];

function Editor() {
    const [dmi, setDmi] = useState<Dmi>();
    const [comparison, setComparison] = useState<Comparison>();
    const [readOnly, setReadOnly] = useState(false);
    const [error, setError] = useState<string>();
    const [zoom, setZoom] = useState(1);
    const [direction, setDirection] = useState(0);
    const [openState, setOpenState] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [checkerboard, setCheckerboard] = useState(false);
    const [sortRequested, setSortRequested] = useState(false);
    const [dreamLens, setDreamLens] = useState(false);
    const [pendingReveal, setPendingReveal] = useState<RevealTarget & { token: number }>();
    const [cellReveal, setCellReveal] = useState<CellReveal & { stateId: string }>();

    function open(id: string | null) {
        setCellReveal(undefined);
        setOpenState(id);
        session.save({ openStateId: id });
    }

    function changeZoom(value: number) {
        setZoom(value);
        session.save({ zoom: value });
    }

    useEffect(() => {
        let generation = 0;
        let alive = true;
        function report(error: unknown) {
            if (alive) setError(error instanceof Error ? error.message : String(error));
        }

        const unlisten = listen(message => {
            if (message.type === MessageType.IntegrationEvent) {
                setDreamLens(message.dreamLens);
            } else if (message.type === MessageType.RevealStateEvent) {
                setPendingReveal({ ...message.reveal, token: Date.now() });
            } else if (message.type === MessageType.SortEvent) {
                open(null);
                setSortRequested(true);
            } else if (message.type === MessageType.DocumentChangedEvent) {
                const current = ++generation;
                void Dmi.fromSnapshot(message.snapshot).then(updated => {
                    if (!alive || current !== generation) return;
                    setDmi(previous => updated.reuseUnchangedStates(previous));
                    const id = session.read().openStateId;
                    if (id != null && !updated.states.some(state => state.id === id)) open(null);
                    setError(undefined);
                }, report);
            }
        });

        async function initialize() {
            const { input, defaultZoom, dreamLens, reveal } =
                await messageHandler.sendRequest<ReadyResponseMessage>({
                    type: MessageType.ReadyRequest
                });
            if (!alive) return;
            setDreamLens(!!dreamLens);
            const saved = session.read();
            setZoom(Math.max(1, saved.zoom ?? defaultZoom));
            if (input.mode === "comparison") {
                const [original, modified] = await Promise.all([
                    Dmi.fromSnapshot(input.original.snapshot),
                    Dmi.fromSnapshot(input.modified.snapshot)
                ]);
                if (alive)
                    setComparison({
                        original: { name: input.original.name, dmi: original },
                        modified: { name: input.modified.name, dmi: modified }
                    });
            } else {
                setReadOnly(input.readOnly);
                const initial = await Dmi.fromSnapshot(input.snapshot);
                if (!alive || generation !== 0) return;
                setDmi(initial);
                const id = saved.openStateId;
                open(typeof id === "number" ? initial.states[id]?.id ?? null : id ?? null);
                if (reveal) setPendingReveal({ ...reveal, token: Date.now() });
            }
        }
        void initialize().catch(report);
        return () => {
            alive = false;
            unlisten();
        };
    }, []);

    useEffect(() => {
        if (!dmi || !pendingReveal) return;
        setPendingReveal(undefined);
        const index = findRevealState(dmi.states, pendingReveal);
        if (index < 0) {
            notify.warn('This DMI has no state named "' + pendingReveal.state + '".');
            return;
        }
        const state = dmi.states[index];
        open(state.id);
        const cell = revealCell(state, pendingReveal.dir, pendingReveal.frame);
        setCellReveal(
            cell === undefined ? undefined : { stateId: state.id, cell, token: pendingReveal.token }
        );
    }, [dmi, pendingReveal]);

    function update(next: Dmi, label: string) {
        if (readOnly) return;
        messageHandler.sendEvent({ type: MessageType.EditEvent, data: next.toData(), label });
        setDmi(next);
    }

    function resize(width: number, height: number) {
        if (!dmi || (width === dmi.width && height === dmi.height)) return;
        if (
            !Number.isSafeInteger(width) ||
            !Number.isSafeInteger(height) ||
            width < 1 ||
            height < 1
        )
            return;
        const next = dmi.clone();
        next.resize(width, height);
        update(next, "Resize sprites");
    }

    function updateState(state: DmiState, label: string) {
        if (!dmi || openState === null) return;
        const next = new Dmi(dmi.width, dmi.height);
        next.states = dmi.states.map(item => (item.id === openState ? state : item));
        update(next, label);
    }

    if (error)
        return (
            <p className="error" role="alert">
                {error}
            </p>
        );
    if (!dmi && !comparison)
        return (
            <p className="empty" role="status">
                Loading…
            </p>
        );
    const width = dmi?.width ?? 32;
    const height = dmi?.height ?? 32;
    const current = dmi?.states.find(state => state.id === openState);
    const variables = {
        "--zoomFactor": zoom,
        "--spriteWidth": width * zoom + "px",
        "--spriteHeight": height * zoom + "px"
    } as React.CSSProperties;

    return (
        <main className="editor" style={variables} data-checkerboard={checkerboard || undefined}>
            <div className="toolbar">
                {current && (
                    <IconButton
                        icon="arrow-left"
                        label="Back to states"
                        onClick={() => open(null)}
                    />
                )}
                {dmi && (
                    <div className="controls dimensions">
                        <CommitInput
                            className="numberInput"
                            label="Width"
                            value={String(width)}
                            title="Width"
                            readOnly={readOnly}
                            inputMode="numeric"
                            onChange={value => resize(Number(value), height)}
                        />
                        <span aria-hidden="true">×</span>
                        <CommitInput
                            className="numberInput"
                            label="Height"
                            value={String(height)}
                            title="Height"
                            readOnly={readOnly}
                            inputMode="numeric"
                            onChange={value => resize(width, Number(value))}
                        />
                    </div>
                )}
                <div className="controls" role="group" aria-label="Zoom">
                    <IconButton
                        icon="zoom-out"
                        label="Zoom out"
                        disabled={zoom <= 1}
                        onClick={() => changeZoom(zoom - 1)}
                    />
                    <span className="toolValue">{zoom}×</span>
                    <IconButton
                        icon="zoom-in"
                        label="Zoom in"
                        onClick={() => changeZoom(zoom + 1)}
                    />
                    <IconButton
                        icon="color-mode"
                        label="Checkerboard"
                        aria-pressed={checkerboard}
                        onClick={() => setCheckerboard(!checkerboard)}
                    />
                </div>
                {dmi && !current && (
                    <>
                        <div className="controls" role="group" aria-label="Preview direction">
                            <IconButton
                                icon="chevron-left"
                                label="Previous direction"
                                onClick={() => setDirection((direction + 3) % directions.length)}
                            />
                            <span className="toolValue directionValue">
                                {directionNames[direction]}
                            </span>
                            <IconButton
                                icon="chevron-right"
                                label="Next direction"
                                onClick={() => setDirection((direction + 1) % directions.length)}
                            />
                        </div>
                        <label className="search">
                            <span className="codicon codicon-search" aria-hidden="true" />
                            <input
                                type="search"
                                aria-label="Filter states"
                                placeholder="Filter states"
                                value={search}
                                onChange={event => setSearch(event.target.value)}
                            />
                        </label>
                    </>
                )}
                {dmi && (
                    <>
                        {readOnly && <span className="readOnly">Read only</span>}
                        {dreamLens && (
                            <button
                                className="findUsagesAction"
                                title={
                                    current
                                        ? "Find DM code that uses this state (SS13 DreamLens)"
                                        : "Find DM code that uses this DMI (SS13 DreamLens)"
                                }
                                onClick={() => findUsages(current?.name)}
                            >
                                <span className="codicon codicon-references" aria-hidden="true" />{" "}
                                Find Usages
                            </button>
                        )}
                        <button
                            className="compareAction"
                            onClick={() =>
                                messageHandler.sendEvent({ type: MessageType.CompareRequest })
                            }
                        >
                            <span className="codicon codicon-git-compare" aria-hidden="true" />{" "}
                            Compare
                        </button>
                    </>
                )}
            </div>
            {comparison ? (
                <CompareView {...comparison} />
            ) : current ? (
                <StateDetailView
                    key={current.id}
                    state={current}
                    readOnly={readOnly}
                    pushUpdate={updateState}
                    dreamLens={dreamLens}
                    reveal={cellReveal?.stateId === current.id ? cellReveal : undefined}
                />
            ) : (
                dmi && (
                    <StateList
                        key={search}
                        dmi={dmi}
                        filterString={search}
                        direction={directions[direction]}
                        readOnly={readOnly}
                        pushUpdate={update}
                        onOpen={open}
                        sortRequested={sortRequested}
                        consumeSortRequest={() => setSortRequested(false)}
                        dreamLens={dreamLens}
                    />
                )
            )}
        </main>
    );
}

createRoot(document.body).render(<Editor />);
