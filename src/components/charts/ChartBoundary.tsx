'use client';

import { Component, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import "@/i18n";

type ChartNotDrawnProps = {
  /** A chart type this version can't draw. */
  type?: string;
  /** Why drawing failed. */
  error?: string;
  /** For a thumbnail: a short note; the full one is in the main view. */
  compact?: boolean;
};

/** Stands in for a chart that can't be drawn, saying why. */
export function ChartNotDrawn({ type, error, compact = false }: ChartNotDrawnProps) {
  const { t } = useTranslation("common");
  const text = compact
    ? t("visualization.notDrawn.short")
    : type !== undefined
      ? t("visualization.notDrawn.unknownType", { type })
      : t("visualization.notDrawn.failed", { error: error ?? "" });
  return (
    <div role="note" className="flex h-full w-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

type ChartBoundaryProps = { children: ReactNode; compact?: boolean };
type ChartBoundaryState = { error: Error | null };

/** A chart that fails to draw shows a note instead of taking the page down. */
export class ChartBoundary extends Component<ChartBoundaryProps, ChartBoundaryState> {
  state: ChartBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ChartBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("[chart] could not be drawn:", error);
  }

  render() {
    if (this.state.error) {
      return <ChartNotDrawn error={this.state.error.message} compact={this.props.compact} />;
    }
    return this.props.children;
  }
}
