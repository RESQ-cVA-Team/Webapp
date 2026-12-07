"use client";

import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import type { BoxChartDTO } from "@/models/dto/charts";
import { type BoxBar, getBoxBars, getSeriesColor } from "@/lib/chart-utils";

interface Props {
  chart: BoxChartDTO;
}

function BoxTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: BoxBar }> }) {
  const box = payload?.[0]?.payload;
  if (!active || !box) return null;
  return (
    <div className="bg-card rounded-(--radius) border px-3 py-2 text-xs font-bold">
      <div className="mb-1">{box.name}</div>
      <div>Q3: {box.q3}</div>
      <div>Median: {box.median}</div>
      <div>Q1: {box.q1}</div>
    </div>
  );
}

export function BoxChartView({ chart }: Props) {
  const color = getSeriesColor(0);

  return (
    <div className="h-full w-full flex flex-col flex-1">
      <h3 className="text-lg font-semibold mb-2 text-primary">{chart.metadata.title}</h3>
      <div className="flex-1 min-h-0">
          <BarChart data={getBoxBars(chart.data)} responsive={true} style={{ width: '100%', height: '100%' }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="name"
              label={{
                value: chart.metadata?.x_axis?.label ?? "",
                position: "insideBottomRight",
                offset: -5,
              }}
            />
            <YAxis
              label={{
                value: chart.metadata?.y_axis?.label ?? "",
                angle: -90,
                position: "center",
                dx: -20,
              }}
            />
            <Tooltip content={BoxTooltip} cursor={{ fill: "oklch(from var(--foreground) l c h / 0.1)" }} />
            <Bar dataKey="base" stackId="box" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="lower" stackId="box" fill={color} fillOpacity={0.35} stroke={color} isAnimationActive={false} />
            <Bar dataKey="upper" stackId="box" fill={color} fillOpacity={0.35} stroke={color} isAnimationActive={false} />
          </BarChart>
      </div>
    </div>
  );
}
