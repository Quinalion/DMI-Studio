export function defined<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) throw Error("Expected a value.");
    return value;
}
