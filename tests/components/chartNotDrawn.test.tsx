// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ChartBoundary, ChartNotDrawn } from "@/components/charts/ChartBoundary";
import { LineChartView } from "@/components/charts/LineChartView";
import { ChartThumbnail } from "@/components/ui/chart-thumbnail";
import i18n from "@/i18n";
import type { ChartDTO, LineChartDTO } from "@/models/dto/charts";

const line = {
  type: "LINE",
  metadata: { title: "DTN per quarter" },
  series: [{ name: "DTN", data: [{ x: "2025 Q1", y: 40 }, { x: "2025 Q2", y: 38 }] }],
} as unknown as LineChartDTO;

// A chart written by a release whose line charts carry no series.
const lineWithoutSeries = { type: "LINE", metadata: { title: "DTN per quarter" } } as unknown as LineChartDTO;

// A chart type from a newer release.
const unknownType = { type: "SANKEY", metadata: { title: "Flows" } } as unknown as ChartDTO;

beforeAll(() => {
  // Recharts measures its container; jsdom has no ResizeObserver.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(cleanup);

describe("a chart the Webapp can't draw", () => {
  it("leaves a chart it can draw alone", () => {
    render(<ChartThumbnail chart={line} />);
    render(
      <ChartBoundary>
        <LineChartView chart={line} />
      </ChartBoundary>
    );
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("says so in a thumbnail of a type it doesn't know", () => {
    render(<ChartThumbnail chart={unknownType} />);
    expect(screen.getByRole("note").textContent).toBe("Can't be drawn");
  });

  it("says so in a thumbnail that fails to draw", () => {
    render(<ChartThumbnail chart={lineWithoutSeries as ChartDTO} />);
    expect(screen.getByRole("note").textContent).toBe("Can't be drawn");
  });

  it("names the type it doesn't know", () => {
    render(<ChartNotDrawn type="SANKEY" />);
    expect(screen.getByRole("note").textContent).toBe(
      "This version of the app can't draw SANKEY charts. Ask for the chart again to get one it can draw."
    );
  });

  it("gives the cause when a chart fails to draw, and the page goes on", () => {
    render(
      <div>
        <ChartBoundary>
          <LineChartView chart={lineWithoutSeries} />
        </ChartBoundary>
        <p>rest of the page</p>
      </div>
    );
    expect(screen.getByRole("note").textContent).toMatch(/^This chart can't be drawn \(.+\)\. Ask for it again to get a new one\.$/);
    expect(screen.getByText("rest of the page")).toBeTruthy();
  });

  it.each(["cs", "el"])("says so in %s", async (language) => {
    await i18n.changeLanguage(language);
    render(<ChartNotDrawn type="SANKEY" />);
    render(<ChartNotDrawn error="x" />);
    render(<ChartNotDrawn compact />);
    const notes = screen.getAllByRole("note").map((note) => note.textContent ?? "");
    for (const note of notes) {
      expect(note).not.toMatch(/visualization\./);
      expect(note).not.toBe(i18n.getFixedT("en")("visualization.notDrawn.short"));
    }
    expect(notes[0]).toContain("SANKEY");
    expect(notes[1]).toContain("(x)");
  });
});
