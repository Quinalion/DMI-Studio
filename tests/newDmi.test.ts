import { expect, test } from "@jest/globals";
import { Dmi } from "../shared/dmi";
import { dmiFileName, freeDmiName, parseDmiSize } from "../src/newDmi";

test("the new DMI size accepts common spellings and rejects invalid sizes", () => {
    expect(parseDmiSize("")).toEqual({ width: 32, height: 32 });
    expect(parseDmiSize("32")).toEqual({ width: 32, height: 32 });
    expect(parseDmiSize("32x64")).toEqual({ width: 32, height: 64 });
    expect(parseDmiSize(" 48 × 24 ")).toEqual({ width: 48, height: 24 });
    expect(parseDmiSize("16X16")).toEqual({ width: 16, height: 16 });
    expect(parseDmiSize("16*8")).toEqual({ width: 16, height: 8 });
    for (const bad of ["0x32", "32x", "-1x5", "1.5x2", "abc", "32x32x32", "5000x32"])
        expect(typeof parseDmiSize(bad)).toBe("string");
});

test("new file names skip names that already exist, ignoring case", () => {
    expect(freeDmiName([])).toBe("new-1.dmi");
    expect(freeDmiName(["new-1.dmi", "NEW-2.DMI", "other.dmi"])).toBe("new-3.dmi");
    expect(freeDmiName(["new-2.dmi"])).toBe("new-1.dmi");
});

test("typed file names get a .dmi extension and cannot leave the folder", () => {
    expect(dmiFileName("mobs")).toBe("mobs.dmi");
    expect(dmiFileName(" items.DMI ")).toBe("items.DMI");
    for (const bad of ["", "a/b", "a\\b", "..", "con:", "a?b"])
        expect(dmiFileName(bad)).toBeUndefined();
});

test("an empty DMI of the requested size saves and reopens as a regular DMI", async () => {
    const bytes = await new Dmi(48, 24).getFileData();
    const reopened = await Dmi.parse(bytes);
    expect(reopened.width).toBe(48);
    expect(reopened.height).toBe(24);
    expect(reopened.states).toEqual([]);
});
