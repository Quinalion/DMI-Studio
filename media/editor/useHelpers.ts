import { DependencyList, useEffect } from "react";

export function useGlobalHandler<K extends keyof WindowEventMap>(
    name: K,
    handler: (event: WindowEventMap[K]) => void,
    deps: DependencyList = []
) {
    useEffect(() => {
        window.addEventListener(name, handler);
        return () => window.removeEventListener(name, handler);
    }, deps);
}
