/**
 * export-pulse.ts
 * ---------------------------------------------------------------------------
 * PDF and Excel export utilities for the Pulse Procurement Performance Dashboard.
 *
 * Both functions receive live PulseMetrics (computed deterministically from
 * uploaded spend data) and optionally PulseInsights (from the AI panel).
 * No mock data, hardcoded values, or fallbacks are used.
 *
 * Follows the exact jsPDF + blob-download pattern from export-report.ts.
 */

import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import * as XLSX from "xlsx"
import type { PulseInsights, PulseMetrics } from "@/types/pulse"

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function timestamp(): string {
  return new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function fmtAmount(n: number, unit: string): string {
  if (unit === "$") {
    if (Math.abs(n) >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`
    if (Math.abs(n) >= 1_000_000)     return `$${(n / 1_000_000).toFixed(2)}M`
    if (Math.abs(n) >= 1_000)         return `$${(n / 1_000).toFixed(0)}K`
    return `$${n.toFixed(0)}`
  }
  if (unit === "%")    return `${n.toFixed(1)}%`
  if (unit === "days") return `${n.toFixed(1)} days`
  if (unit === "")     return n.toFixed(0)
  return `${n.toFixed(2)} ${unit}`
}

function fmtChange(pct: number | null): string {
  if (pct === null) return "N/A"
  const sign = pct >= 0 ? "+" : ""
  return `${sign}${pct.toFixed(1)}%`
}

function blobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.style.display = "none"
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 15_000)
}

// ---------------------------------------------------------------------------
// PDF export
// ---------------------------------------------------------------------------

export function exportPulseToPDF(
  metrics: PulseMetrics,
  insights: PulseInsights | null,
  fileName: string
): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  const PAGE_W   = 210
  const MARGIN   = 14
  const CONTENT_W = PAGE_W - MARGIN * 2
  const PRIMARY  = [79, 70, 229] as [number, number, number]  // indigo-600
  const DARK     = [17, 24, 39] as [number, number, number]
  const MUTED    = [107, 114, 128] as [number, number, number]

  let y = MARGIN

  // ── Header ─────────────────────────────────────────────────────────────────
  doc.setFillColor(...PRIMARY)
  doc.rect(0, 0, PAGE_W, 24, "F")
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(14)
  doc.setFont("helvetica", "bold")
  doc.text("Pulse — Procurement Performance Report", MARGIN, 10)
  doc.setFontSize(8)
  doc.setFont("helvetica", "normal")
  doc.text(`Generated ${timestamp()} · ${fileName}`, MARGIN, 17)
  y = 32

  // ── Year banner ────────────────────────────────────────────────────────────
  doc.setTextColor(...DARK)
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  const yearLabel = metrics.hasYoY
    ? `${metrics.previousYear} → ${metrics.currentYear} (Year-over-Year)`
    : `Reporting Period: ${metrics.currentYear}`
  doc.text(yearLabel, MARGIN, y)
  y += 8

  // ── KPI Summary table ──────────────────────────────────────────────────────
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("KPI Summary", MARGIN, y)
  y += 3

  const kpis = [
    metrics.totalSpend,
    metrics.costSavings,
    metrics.cycleTimeDays,
    metrics.contractCompliance,
    metrics.maverickSpend,
    metrics.activeSuppliers,
  ]

  autoTable(doc, {
    startY: y,
    head: [["KPI", "Current", "Prior Year", "YoY Change"]],
    body: kpis.map((k) => [
      k.label,
      fmtAmount(k.current, k.unit),
      k.previous !== null ? fmtAmount(k.previous, k.unit) : "N/A",
      fmtChange(k.changePercent),
    ]),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [238, 238, 253] },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 60 } },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8

  // ── YoY Comparison (if available) ─────────────────────────────────────────
  if (metrics.hasYoY) {
    if (y > 220) { doc.addPage(); y = MARGIN }
    doc.setFontSize(10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...PRIMARY)
    doc.text(`Year-over-Year Comparison (${metrics.previousYear} vs ${metrics.currentYear})`, MARGIN, y)
    y += 3

    autoTable(doc, {
      startY: y,
      head: [["Metric", `${metrics.previousYear}`, `${metrics.currentYear}`, "Change"]],
      body: kpis.filter((k) => k.previous !== null).map((k) => [
        k.label,
        fmtAmount(k.previous!, k.unit),
        fmtAmount(k.current, k.unit),
        fmtChange(k.changePercent),
      ]),
      margin: { left: MARGIN, right: MARGIN },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [238, 238, 253] },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 60 } },
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8
  }

  // ── Top Suppliers ──────────────────────────────────────────────────────────
  if (metrics.topSuppliers.length > 0) {
    if (y > 220) { doc.addPage(); y = MARGIN }
    doc.setFontSize(10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...PRIMARY)
    doc.text("Top Suppliers by Spend", MARGIN, y)
    y += 3

    autoTable(doc, {
      startY: y,
      head: [["#", "Supplier", "Spend", "Share", "YoY Δ"]],
      body: metrics.topSuppliers.map((s) => [
        String(s.rank),
        s.name,
        fmtAmount(s.amount, "$"),
        `${s.share.toFixed(1)}%`,
        s.yoyChangePercent !== null ? fmtChange(s.yoyChangePercent) : "N/A",
      ]),
      margin: { left: MARGIN, right: MARGIN },
      styles: { fontSize: 8, cellPadding: 2.5 },
      headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [238, 238, 253] },
      columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 60 } },
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8
  }

  // ── Top Categories ─────────────────────────────────────────────────────────
  if (metrics.byCategory.length > 0) {
    if (y > 220) { doc.addPage(); y = MARGIN }
    doc.setFontSize(10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...PRIMARY)
    doc.text("Spend by Category", MARGIN, y)
    y += 3

    autoTable(doc, {
      startY: y,
      head: [["Category", "Spend", "Share"]],
      body: metrics.byCategory.map((c) => [c.name, fmtAmount(c.amount, "$"), `${c.share.toFixed(1)}%`]),
      margin: { left: MARGIN, right: MARGIN },
      styles: { fontSize: 8, cellPadding: 2.5 },
      headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [238, 238, 253] },
      columnStyles: { 0: { fontStyle: "bold" } },
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8
  }

  // ── AI Insights (if generated) ─────────────────────────────────────────────
  if (insights) {
    if (y > 200) { doc.addPage(); y = MARGIN }
    doc.setFontSize(10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...PRIMARY)
    doc.text("AI Executive Insights", MARGIN, y)
    y += 5

    doc.setFontSize(9)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(...DARK)
    const summaryLines = doc.splitTextToSize(insights.executiveSummary, CONTENT_W)
    doc.text(summaryLines, MARGIN, y)
    y += summaryLines.length * 4.5 + 5

    if (y > 220) { doc.addPage(); y = MARGIN }
    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.setTextColor(...PRIMARY)
    doc.text("YoY Interpretation", MARGIN, y)
    y += 5
    doc.setFont("helvetica", "normal")
    doc.setTextColor(...DARK)
    const yoyLines = doc.splitTextToSize(insights.yoyInterpretation, CONTENT_W)
    doc.text(yoyLines, MARGIN, y)
    y += yoyLines.length * 4.5 + 5

    // Recommended actions
    if (y > 220) { doc.addPage(); y = MARGIN }
    autoTable(doc, {
      startY: y,
      head: [["#", "Recommended Action"]],
      body: insights.recommendedActions.map((a, i) => [String(i + 1), a]),
      margin: { left: MARGIN, right: MARGIN },
      styles: { fontSize: 8, cellPadding: 2.5, overflow: "linebreak" },
      headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [238, 238, 253] },
      columnStyles: { 0: { cellWidth: 8 } },
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4
  }

  // ── Footer on every page ───────────────────────────────────────────────────
  const pageCount = doc.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    doc.setFontSize(7)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(...MUTED)
    doc.text(
      `ProcureMind AI · Pulse Procurement Intelligence · Page ${i} of ${pageCount}`,
      MARGIN,
      297 - 6
    )
  }

  const safeName = fileName.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]/gi, "_")
  const blob = doc.output("blob")
  blobDownload(blob, `${safeName}_pulse_report.pdf`)
}

// ---------------------------------------------------------------------------
// Excel export
// ---------------------------------------------------------------------------

export function exportPulseToExcel(metrics: PulseMetrics, fileName: string): void {
  const wb = XLSX.utils.book_new()

  // ── Sheet 1: Summary ────────────────────────────────────────────────────────
  const summaryRows: (string | number | null)[][] = [
    ["Pulse — Procurement Performance Report"],
    [`File: ${fileName}`],
    [`Generated: ${timestamp()}`],
    [`Reporting Year: ${metrics.currentYear}`],
    metrics.hasYoY ? [`Comparison Year: ${metrics.previousYear}`] : [],
    [],
    ["KPI", "Current", "Prior Year", "YoY Change %"],
    ...[
      metrics.totalSpend,
      metrics.costSavings,
      metrics.cycleTimeDays,
      metrics.contractCompliance,
      metrics.maverickSpend,
      metrics.activeSuppliers,
    ].map((k) => [
      k.label,
      k.current,
      k.previous ?? "N/A",
      k.changePercent ?? "N/A",
    ]),
  ]
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows)
  wsSummary["!cols"] = [{ wch: 32 }, { wch: 18 }, { wch: 18 }, { wch: 16 }]
  XLSX.utils.book_append_sheet(wb, wsSummary, "Summary")

  // ── Sheet 2: KPI Detail ────────────────────────────────────────────────────
  const kpiRows: (string | number | null)[][] = [
    ["Label", "Current Value", "Unit", "Prior Year Value", "YoY Change %", "Trend"],
    ...[
      metrics.totalSpend,
      metrics.costSavings,
      metrics.cycleTimeDays,
      metrics.contractCompliance,
      metrics.maverickSpend,
      metrics.activeSuppliers,
    ].map((k) => [
      k.label,
      k.current,
      k.unit,
      k.previous ?? "N/A",
      k.changePercent ?? "N/A",
      k.trend ?? "N/A",
    ]),
  ]
  const wsKPI = XLSX.utils.aoa_to_sheet(kpiRows)
  wsKPI["!cols"] = [{ wch: 32 }, { wch: 16 }, { wch: 8 }, { wch: 16 }, { wch: 14 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, wsKPI, "KPIs")

  // ── Sheet 3: YoY Comparison ────────────────────────────────────────────────
  if (metrics.hasYoY) {
    const yoyRows: (string | number | null)[][] = [
      ["Month", `${metrics.previousYear} Spend`, `${metrics.currentYear} Spend`, "Change"],
      ...metrics.monthlySeries.map((m) => [
        m.month,
        m.previousYear,
        m.currentYear,
        m.previousYear ? m.currentYear - m.previousYear : "N/A",
      ]),
    ]
    const wsYoY = XLSX.utils.aoa_to_sheet(yoyRows)
    wsYoY["!cols"] = [{ wch: 8 }, { wch: 18 }, { wch: 18 }, { wch: 14 }]
    XLSX.utils.book_append_sheet(wb, wsYoY, "YoY Comparison")
  }

  // ── Sheet 4: Top Suppliers ─────────────────────────────────────────────────
  if (metrics.topSuppliers.length > 0) {
    const suppRows: (string | number | null)[][] = [
      ["Rank", "Supplier", "Spend", "Share %", "YoY Change %"],
      ...metrics.topSuppliers.map((s) => [
        s.rank,
        s.name,
        s.amount,
        s.share,
        s.yoyChangePercent ?? "N/A",
      ]),
    ]
    const wsSupp = XLSX.utils.aoa_to_sheet(suppRows)
    wsSupp["!cols"] = [{ wch: 6 }, { wch: 36 }, { wch: 16 }, { wch: 10 }, { wch: 14 }]
    XLSX.utils.book_append_sheet(wb, wsSupp, "Top Suppliers")
  }

  // ── Sheet 5: Top Categories ────────────────────────────────────────────────
  if (metrics.byCategory.length > 0) {
    const catRows: (string | number)[][] = [
      ["Category", "Spend", "Share %"],
      ...metrics.byCategory.map((c) => [c.name, c.amount, c.share]),
    ]
    const wsCat = XLSX.utils.aoa_to_sheet(catRows)
    wsCat["!cols"] = [{ wch: 32 }, { wch: 16 }, { wch: 10 }]
    XLSX.utils.book_append_sheet(wb, wsCat, "Top Categories")
  }

  // ── Sheet 6: By Region ─────────────────────────────────────────────────────
  if (metrics.byRegion.length > 0) {
    const regRows: (string | number)[][] = [
      ["Region", "Spend", "Share %"],
      ...metrics.byRegion.map((r) => [r.name, r.amount, r.share]),
    ]
    const wsReg = XLSX.utils.aoa_to_sheet(regRows)
    wsReg["!cols"] = [{ wch: 28 }, { wch: 16 }, { wch: 10 }]
    XLSX.utils.book_append_sheet(wb, wsReg, "By Region")
  }

  // ── Sheet 7: Monthly Trend ─────────────────────────────────────────────────
  if (metrics.monthlySeries.length > 0) {
    const monthRows: (string | number | null)[][] = [
      ["Month", `${metrics.currentYear} Spend`, ...(metrics.hasYoY ? [`${metrics.previousYear} Spend`] : [])],
      ...metrics.monthlySeries.map((m) => [
        m.month,
        m.currentYear,
        ...(metrics.hasYoY ? [m.previousYear] : []),
      ]),
    ]
    const wsMonth = XLSX.utils.aoa_to_sheet(monthRows)
    wsMonth["!cols"] = [{ wch: 8 }, { wch: 18 }, { wch: 18 }]
    XLSX.utils.book_append_sheet(wb, wsMonth, "Monthly Trend")
  }

  const safeName = fileName.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]/gi, "_")
  XLSX.writeFile(wb, `${safeName}_pulse_report.xlsx`)
}
