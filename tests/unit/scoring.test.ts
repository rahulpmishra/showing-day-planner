import { describe, expect, it } from "vitest";
import { bandFor, scoreSlot, type SlotWeather } from "@/lib/scoring";

// A pleasant slot: nothing to subtract
const calm: SlotWeather = {
  precipChance: 0, precipMm: 0, snowCm: 0, maxSnowHourCm: 0,
  feelsMin: 12, feelsMax: 13, gustMax: 10, codes: [0], darkMinutes: 0, sunset: "4:42 PM",
};
const slot = (w: Partial<SlotWeather>) => scoreSlot({ ...calm, ...w });

describe("scoreSlot: points", () => {
  it("a dry, mild, calm slot scores 100 and reads like the brief's example", () => {
    expect(slot({})).toEqual({ score: 100, band: "Great", reason: "Dry, feels like 12°C, light wind", hazard: null });
  });

  it.each([
    [29, 100], [30, 75], [49, 75], [50, 60], [69, 60], [70, 40], [100, 40],
  ])("chance of rain %i%% scores %i", (precipChance, score) => {
    expect(slot({ precipChance }).score).toBe(score);
  });

  it("Great allows at most one minor issue: one is Great, two are Good", () => {
    expect(slot({ gustMax: 50 })).toMatchObject({ score: 90, band: "Great" });
    expect(slot({ gustMax: 50, feelsMin: -1 })).toMatchObject({ score: 80, band: "Good" });
    expect(slot({ snowCm: 0.2, maxSnowHourCm: 0.2 })).toMatchObject({ score: 85, band: "Good" }); // snow is not minor
  });

  it("an uncertain rain chance (30-49%) can't be Great, even with everything else perfect", () => {
    expect(slot({ precipChance: 44 })).toMatchObject({ score: 75, band: "Good" });
  });

  it("1 mm or more costs 10 and the amount is named", () => {
    expect(slot({ precipChance: 60, precipMm: 0.9 }).score).toBe(60);
    const r = slot({ precipChance: 60, precipMm: 2 });
    expect(r.score).toBe(50);
    expect(r.band).toBe("Fair");
    expect(r.reason).toBe("60% chance of rain, 2 mm, feels like 12°C, light wind");
  });

  it("any snow costs 15 and the reason says snow, in cm", () => {
    const r = slot({ precipChance: 40, snowCm: 0.6, maxSnowHourCm: 0.4, feelsMin: -3 });
    expect(r.score).toBe(100 - 25 - 15 - 10);
    expect(r.reason).toBe("40% chance of snow, 0.6 cm, feels like -3°C, light wind");
  });

  it("below freezing with no snowfall amount, a chance reads 'rain or snow'", () => {
    expect(slot({ precipChance: 45, feelsMin: -12, feelsMax: -11 }).reason).toBe("45% chance of rain or snow, feels like -12°C, light wind");
    expect(slot({ precipChance: 10, precipMm: 1.2, feelsMin: -5, feelsMax: -4 }).reason).toBe("Some rain or snow, 1.2 mm, feels like -5°C, light wind");
  });

  it("it stays 'rain' when any hour is at or above freezing, and 'snow' when snow is forecast", () => {
    expect(slot({ precipChance: 45, feelsMin: -3, feelsMax: 1 }).reason).toMatch(/^45% chance of rain,/);
    expect(slot({ precipChance: 45, feelsMin: -3, feelsMax: -0.4 }).reason).toMatch(/^45% chance of rain,/); // shows as 0°C
    expect(slot({ precipChance: 45, snowCm: 0.2, maxSnowHourCm: 0.2, feelsMin: -12, feelsMax: -11 }).reason).toMatch(/^45% chance of snow,/);
  });

  it("a trace of snow that rounds to 0 cm is no snow: no penalty, and it reads 'Dry'", () => {
    expect(slot({ snowCm: 0.04, maxSnowHourCm: 0.04 })).toMatchObject({ score: 100, reason: "Dry, feels like 12°C, light wind" });
  });

  it("snow with 1 mm or more of water shows both, so the amount penalty is visible", () => {
    const r = slot({ precipChance: 60, snowCm: 1.5, maxSnowHourCm: 1, precipMm: 2, feelsMin: -3 });
    expect(r.score).toBe(100 - 40 - 10 - 15 - 10);
    expect(r.reason).toBe("60% chance of snow, 1.5 cm (2 mm of water), feels like -3°C, light wind");
  });

  it("light rain under 30% chance is still named when it adds up to 1 mm", () => {
    const r = slot({ precipChance: 20, precipMm: 1.2 });
    expect(r.score).toBe(90);
    expect(r.reason).toBe("Some rain, 1.2 mm, feels like 12°C, light wind");
  });

  // Thresholds apply to the rounded number the reason shows, so text and score always agree.
  it.each([
    [0, 100], [-0.4, 100], [-0.6, 90], [-10, 90], [-10.4, 90], [-10.6, 75], [-20, 75],
  ])("feels-like %d°C scores %i", (feelsMin, score) => {
    expect(slot({ feelsMin, feelsMax: feelsMin + 1 }).score).toBe(score);
  });

  it("rain amount is judged on the rounded figure it shows (0.96 mm reads 1 mm and counts)", () => {
    const r = slot({ precipChance: 60, precipMm: 0.96 });
    expect(r.score).toBe(50);
    expect(r.reason).toContain("1 mm");
  });

  it("exactly 30°C is not 'above 30'", () => {
    expect(slot({ feelsMin: 28, feelsMax: 30 }).score).toBe(100);
  });

  it("heat above 30°C costs 15 and the reason quotes the warmest hour", () => {
    const r = slot({ feelsMin: 29, feelsMax: 31 });
    expect(r.score).toBe(85);
    expect(r.reason).toBe("Dry, feels like 31°C, light wind");
  });

  it.each([
    [19, 100, "light wind"], [20, 100, "breezy"], [39, 100, "breezy"],
    [40, 90, "gusts to 40 km/h"], [59, 90, "gusts to 59 km/h"], [60, 75, "gusts to 60 km/h"],
  ])("gusts of %i km/h score %i (%s)", (gustMax, score, words) => {
    const r = slot({ gustMax });
    expect(r.score).toBe(score);
    expect(r.reason).toContain(words);
  });

  it("darkness: under an hour costs 10, an hour or more costs 25, and says when it gets dark", () => {
    expect(slot({ darkMinutes: 0 }).score).toBe(100);
    expect(slot({ darkMinutes: 1 }).score).toBe(90);
    expect(slot({ darkMinutes: 59 }).score).toBe(90);
    expect(slot({ darkMinutes: 60 }).score).toBe(75);
    const r = slot({ darkMinutes: 78 });
    expect(r.score).toBe(75);
    expect(r.reason).toBe("Dry, feels like 12°C, light wind, dark after 4:42 PM");
  });

  it("never drops below 0", () => {
    const r = slot({ precipChance: 90, precipMm: 5, snowCm: 1, maxSnowHourCm: 1, feelsMin: -20, gustMax: 70, darkMinutes: 120 });
    expect(r.score).toBe(0);
  });

  it("shows -0.2°C as 0°C, not -0°C", () => {
    expect(slot({ feelsMin: -0.2 }).reason).toContain("feels like 0°C");
  });

  it("leaves out what the forecast doesn't give (no feels-like value)", () => {
    expect(slot({ feelsMin: null, feelsMax: null }).reason).toBe("Dry, light wind");
  });
});

describe("scoreSlot: bands and hard stops", () => {
  it.each([[100, "Great"], [90, "Great"], [89, "Good"], [80, "Good"], [60, "Good"], [59, "Fair"], [40, "Fair"], [39, "Poor"], [0, "Poor"]])(
    "score %i is %s", (score, band) => expect(bandFor(score)).toBe(band),
  );

  it.each([
    [56, "freezing drizzle"], [57, "freezing drizzle"], [66, "freezing rain"], [67, "freezing rain"],
    [95, "thunderstorm"], [96, "thunderstorm"], [99, "thunderstorm"], [75, "heavy snow"], [86, "heavy snow"],
  ])("weather code %i is Avoid (%s) however good the rest is", (code, hazard) => {
    const r = slot({ codes: [0, code, 0] });
    expect(r.band).toBe("Avoid");
    expect(r.hazard).toBe(hazard);
    expect(r.reason).toBe(`Avoid: ${hazard} expected. Feels like 12°C, light wind`);
  });

  it("2 cm of snow in one hour is Avoid even without a heavy-snow code", () => {
    expect(slot({ snowCm: 2.5, maxSnowHourCm: 2 }).band).toBe("Avoid");
    expect(slot({ snowCm: 2.5, maxSnowHourCm: 1.9 }).band).not.toBe("Avoid");
  });

  it("the heavy-snow stop uses the rounded hour, like every other rule (1.96 cm shows as 2 cm)", () => {
    expect(slot({ snowCm: 2.5, maxSnowHourCm: 1.96 }).band).toBe("Avoid");
    expect(slot({ snowCm: 2.5, maxSnowHourCm: 1.94 }).band).not.toBe("Avoid");
  });

  it("an Avoid slot never also says 'Dry'", () => {
    // the hazard code can sit on an hour whose rain isn't counted in the slot's chance or amount
    const r = slot({ codes: [66] });
    expect(r.reason).toBe("Avoid: freezing rain expected. Feels like 12°C, light wind");
    expect(r.reason).not.toContain("Dry");
  });

  it("names freezing rain ahead of other hazards in the same slot", () => {
    expect(slot({ codes: [95, 66] }).hazard).toBe("freezing rain");
  });

  it("fog and ordinary snow codes are not hard stops", () => {
    expect(slot({ codes: [45, 48, 71, 73] }).band).toBe("Great");
  });
});
