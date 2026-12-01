import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HOURS,
  isService,
  isServedZip,
  isUnitAge,
  PHONE,
  SERVICES,
  UNIT_AGES,
  ZIP_ALLOWLIST,
  ZIP_MESSAGE,
} from "./business";

const seo = JSON.parse(readFileSync(new URL("../brand/seo.json", import.meta.url), "utf8")) as {
  business: { openingHours: string[]; telephone: string };
};

describe("business facts", () => {
  it("seo.json openingHours mirrors HOURS", () => {
    expect(seo.business.openingHours).toEqual([HOURS.schemaOrg]);
    const days = HOURS.openDays.map((d) => d.slice(0, 2));
    const hh = (n: number) => String(n).padStart(2, "0");
    expect(HOURS.schemaOrg).toBe(`${days[0]}-${days[days.length - 1]} ${hh(HOURS.openHour)}:00-${hh(HOURS.closeHour)}:00`);
  });

  it("serves exactly the South Austin allowlist", () => {
    expect([...ZIP_ALLOWLIST]).toEqual(["78704", "78744", "78745", "78748", "78749"]);
    for (const zip of ZIP_ALLOWLIST) expect(isServedZip(zip)).toBe(true);
  });

  it.each(["78701", "78799", "78645", "7874", "787455", " 78704", "78704 ", "abcde", 78704, null, undefined])(
    "rejects non-allowlisted ZIP %j",
    (zip) => expect(isServedZip(zip)).toBe(false),
  );

  it("ZIP_MESSAGE lists every served ZIP and the emergency phone", () => {
    for (const zip of ZIP_ALLOWLIST) expect(ZIP_MESSAGE).toContain(zip);
    expect(ZIP_MESSAGE).toContain(PHONE.display);
  });

  it("allowlists exactly the three services", () => {
    expect([...SERVICES]).toEqual(["AC Repair & Emergency", "Maintenance & Cleaning", "New Unit Quote"]);
    for (const s of SERVICES) expect(isService(s)).toBe(true);
    for (const s of ["Emergency Repair", "emergency repair", "Heating", "", undefined, "AC Repair & Emergency ", null]) {
      expect(isService(s)).toBe(false);
    }
  });

  it("allowlists the four unit ages with an en dash in 5–10 yrs", () => {
    expect([...UNIT_AGES]).toEqual(["Under 5 yrs", "5\u201310 yrs", "10+ yrs", "Not sure"]);
    expect(UNIT_AGES[1]).not.toContain("-");
    for (const age of UNIT_AGES) expect(isUnitAge(age)).toBe(true);
    for (const bad of ["5-10 yrs", "under 5 yrs", "10+", "", undefined, null, 10]) expect(isUnitAge(bad)).toBe(false);
  });
});
