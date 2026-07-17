/**
 * PulseContext
 * ---------------------------------------------------------------------------
 * Shared state that makes parsed Pulse metrics and AI insights available
 * across the application — primarily consumed by the Executive Dashboard.
 *
 * SpendIntelligence (spend.tsx) writes to this context whenever a file is
 * parsed or insights are generated. Dashboard (dashboard.tsx) reads from it
 * to display live KPIs without any duplicate API calls.
 */

import * as React from "react"
import type { PulseInsights, PulseMetrics } from "@/types/pulse"

interface PulseContextValue {
  metrics:     PulseMetrics  | null
  insights:    PulseInsights | null
  setMetrics:  (m: PulseMetrics  | null) => void
  setInsights: (i: PulseInsights | null) => void
}

const PulseContext = React.createContext<PulseContextValue>({
  metrics:     null,
  insights:    null,
  setMetrics:  () => {},
  setInsights: () => {},
})

export function PulseProvider({ children }: { children: React.ReactNode }) {
  const [metrics,  setMetrics]  = React.useState<PulseMetrics  | null>(null)
  const [insights, setInsights] = React.useState<PulseInsights | null>(null)

  return (
    <PulseContext.Provider value={{ metrics, insights, setMetrics, setInsights }}>
      {children}
    </PulseContext.Provider>
  )
}

export function usePulseContext(): PulseContextValue {
  return React.useContext(PulseContext)
}
