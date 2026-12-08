"use client";

import type { ChartDTO } from "@/models/dto/charts";
import {
  LineChartThumbnail,
  AreaChartThumbnail,
  BarChartThumbnail,
  PieChartThumbnail,
  RadarChartThumbnail,
  ScatterChartThumbnail,
  HistogramChartThumbnail,
  WaterfallChartThumbnail,
  BoxChartThumbnail,
} from "@/components/charts/ThumbnailChartView";
import { ChartBoundary, ChartNotDrawn } from "@/components/charts/ChartBoundary";

interface ChartThumbnailProps {
  chart: ChartDTO;
}

function thumbnailFor(chart: ChartDTO) {
  switch (chart.type) {
    case "LINE": return <LineChartThumbnail chart={chart} />;
    case "BOX": return <BoxChartThumbnail chart={chart} />;
    case "AREA": return <AreaChartThumbnail chart={chart} />;
    case "BAR": return <BarChartThumbnail chart={chart} />;
    case "PIE": return <PieChartThumbnail chart={chart} />;
    case "RADAR": return <RadarChartThumbnail chart={chart} />;
    case "SCATTER": return <ScatterChartThumbnail chart={chart} />;
    case "HISTOGRAM": return <HistogramChartThumbnail chart={chart} />;
    case "WATERFALL": return <WaterfallChartThumbnail chart={chart} />;
    default: return null;
  }
}

export function ChartThumbnail({ chart }: ChartThumbnailProps) {
  // Use the chart type as a key to force remount when chart type changes
  const chartKey = `${chart.type}-${JSON.stringify(chart.metadata?.title || '')}`;

  return (
    <div key={chartKey} className="w-full h-full min-w-0 min-h-0">
      <ChartBoundary compact>
        {thumbnailFor(chart) ?? <ChartNotDrawn type={String(chart.type)} compact />}
      </ChartBoundary>
    </div>
  );
}
