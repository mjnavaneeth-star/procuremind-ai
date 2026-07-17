/**
 * export-report.ts
 * ---------------------------------------------------------------------------
 * PDF and Excel export utilities for the Lex Contract Analysis Report.
 *
 * Both functions receive the live `ContractAnalysisReport` object that was
 * returned by the Gemini API — no mock data, hardcoded values, or fallbacks
 * are used. Every cell in the exported files traces back to a field in the
 * Gemini response.
 */

import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import * as XLSX from "xlsx"
import type { ContractAnalysisReport } from "@/types/contract-analysis"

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

// ---------------------------------------------------------------------------
// PDF export
// ---------------------------------------------------------------------------

/**
 * Generates a PDF document from the live Gemini API report and triggers a
 * browser download. All content is sourced directly from `report`.
 */
export function exportToPDF(report: ContractAnalysisReport, fileName: string): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  const PAGE_W = 210
  const MARGIN = 14
  const CONTENT_W = PAGE_W - MARGIN * 2
  const PRIMARY = [22, 163, 74] as [number, number, number] // green-600
  const DARK = [17, 24, 39] as [number, number, number]
  const MUTED = [107, 114, 128] as [number, number, number]

  let y = MARGIN

  // ── Header ────────────────────────────────────────────────────────────────
  doc.setFillColor(...PRIMARY)
  doc.rect(0, 0, PAGE_W, 24, "F")
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(14)
  doc.setFont("helvetica", "bold")
  doc.text("Lex — AI Contract Analysis Report", MARGIN, 10)
  doc.setFontSize(8)
  doc.setFont("helvetica", "normal")
  doc.text(`Powered by Gemini (gemini-3-flash-preview) · Generated ${timestamp()}`, MARGIN, 17)
  y = 32

  // ── File name ─────────────────────────────────────────────────────────────
  doc.setTextColor(...DARK)
  doc.setFontSize(11)
  doc.setFont("helvetica", "bold")
  doc.text(fileName, MARGIN, y)
  y += 8

  // ── Risk score ────────────────────────────────────────────────────────────
  const { score, level } = report.riskScore
  const riskColor: [number, number, number] =
    level === "Low" ? [22, 163, 74] : level === "Medium" ? [245, 158, 11] : [239, 68, 68]
  doc.setFontSize(9)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...MUTED)
  doc.text("OVERALL RISK SCORE", MARGIN, y)
  doc.setTextColor(...riskColor)
  doc.setFontSize(20)
  doc.text(`${score}/100`, MARGIN, y + 7)
  doc.setFontSize(9)
  doc.text(`${level} Risk`, MARGIN + 20, y + 7)
  y += 18

  // ── Executive Summary ─────────────────────────────────────────────────────
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("Executive Summary", MARGIN, y)
  y += 5
  doc.setFontSize(9)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(...DARK)
  const summaryLines = doc.splitTextToSize(report.executiveSummary.summary, CONTENT_W)
  doc.text(summaryLines, MARGIN, y)
  y += summaryLines.length * 4.5 + 6

  // ── Key Contract Information ───────────────────────────────────────────────
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("Key Contract Information", MARGIN, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [["Field", "Value"]],
    body: report.contractInformation.items.map((item) => [item.label, item.value]),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 48 } },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8

  // ── Commercial Risk Analysis ───────────────────────────────────────────────
  if (y > 230) { doc.addPage(); y = MARGIN }
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("Commercial Risk Analysis", MARGIN, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [["Risk", "Severity", "Clause", "Recommendation"]],
    body: report.commercialRisks.map((r) => [r.risk, r.severity, r.clause, r.recommendation]),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 7.5, cellPadding: 2.5, overflow: "linebreak" },
    headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 30 },
      1: { cellWidth: 18 },
      2: { cellWidth: 38 },
      3: { cellWidth: "auto" as unknown as number },
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 1) {
        const sev = data.cell.raw as string
        const color: [number, number, number] =
          sev === "High" ? [239, 68, 68] : sev === "Medium" ? [245, 158, 11] : [107, 114, 128]
        doc.setTextColor(...color)
        doc.setFont("helvetica", "bold")
        doc.text(sev, data.cell.x + 2, data.cell.y + data.cell.height / 2 + 1.5)
        doc.setTextColor(...DARK)
        doc.setFont("helvetica", "normal")
      }
    },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8

  // ── AI Recommendations ────────────────────────────────────────────────────
  if (y > 220) { doc.addPage(); y = MARGIN }
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("AI Recommendations", MARGIN, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [["#", "Title", "Detail"]],
    body: report.aiRecommendations.map((rec, i) => [String(i + 1), rec.title, rec.detail]),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 8, cellPadding: 2.5, overflow: "linebreak" },
    headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 46, fontStyle: "bold" } },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8

  // ── Clause Analysis ───────────────────────────────────────────────────────
  if (y > 220) { doc.addPage(); y = MARGIN }
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("Clause Analysis", MARGIN, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [["Clause", "AI Summary"]],
    body: report.clauseAnalysis.map((c) => [c.title, c.summary]),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 8, cellPadding: 2.5, overflow: "linebreak" },
    headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: { 0: { cellWidth: 40, fontStyle: "bold" } },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8

  // ── ESG Assessment ────────────────────────────────────────────────────────
  if (y > 230) { doc.addPage(); y = MARGIN }
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...PRIMARY)
  doc.text("ESG Assessment", MARGIN, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [["Category", "Score / 100"]],
    body: report.esgAssessment.categories.map((cat) => [cat.subject, `${cat.score}/100`]),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: { 0: { fontStyle: "bold" } },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5

  doc.setFontSize(8)
  doc.setFont("helvetica", "italic")
  doc.setTextColor(...MUTED)
  const narrativeLines = doc.splitTextToSize(report.esgAssessment.narrative, CONTENT_W)
  doc.text(narrativeLines, MARGIN, y)

  // ── Footer on every page ──────────────────────────────────────────────────
  const pageCount = doc.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    doc.setFontSize(7)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(...MUTED)
    doc.text(
      `ProcureMind AI · Lex Contract Intelligence · Page ${i} of ${pageCount}`,
      MARGIN,
      297 - 6
    )
  }

  const safeName = fileName.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]/gi, "_")
  const outputFileName = `${safeName}_lex_report.pdf`

  // Use blob + hidden anchor instead of doc.save() which internally calls
  // window.open(), causing popup-blocked blank windows in iframe environments
  // (e.g. Replit preview) and any browser with strict popup blocking.
  const blob = doc.output("blob")
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = outputFileName
  link.style.display = "none"
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // Revoke the object URL after enough time for the download to start
  setTimeout(() => URL.revokeObjectURL(url), 15_000)
}

// ---------------------------------------------------------------------------
// Excel export
// ---------------------------------------------------------------------------

/**
 * Generates a multi-sheet Excel workbook from the live Gemini API report and
 * triggers a browser download. All content is sourced directly from `report`.
 */
export function exportToExcel(report: ContractAnalysisReport, fileName: string): void {
  const wb = XLSX.utils.book_new()

  // ── Sheet 1: Summary ──────────────────────────────────────────────────────
  const summaryRows = [
    ["Lex — AI Contract Analysis Report"],
    [`File: ${fileName}`],
    [`Generated: ${timestamp()}`],
    [`Model: gemini-3-flash-preview`],
    [],
    ["Executive Summary"],
    [report.executiveSummary.summary],
    [],
    ["Overall Risk Score", report.riskScore.score],
    ["Risk Level", report.riskScore.level],
    [],
    ["ESG Narrative"],
    [report.esgAssessment.narrative],
  ]
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows)
  wsSummary["!cols"] = [{ wch: 24 }, { wch: 80 }]
  XLSX.utils.book_append_sheet(wb, wsSummary, "Summary")

  // ── Sheet 2: Contract Information ─────────────────────────────────────────
  const contractRows = [
    ["Field", "Value"],
    ...report.contractInformation.items.map((item) => [item.label, item.value]),
  ]
  const wsContract = XLSX.utils.aoa_to_sheet(contractRows)
  wsContract["!cols"] = [{ wch: 22 }, { wch: 40 }]
  XLSX.utils.book_append_sheet(wb, wsContract, "Contract Info")

  // ── Sheet 3: Commercial Risks ─────────────────────────────────────────────
  const riskRows = [
    ["Risk", "Severity", "Clause", "Recommendation"],
    ...report.commercialRisks.map((r) => [r.risk, r.severity, r.clause, r.recommendation]),
  ]
  const wsRisks = XLSX.utils.aoa_to_sheet(riskRows)
  wsRisks["!cols"] = [{ wch: 28 }, { wch: 12 }, { wch: 36 }, { wch: 55 }]
  XLSX.utils.book_append_sheet(wb, wsRisks, "Commercial Risks")

  // ── Sheet 4: AI Recommendations ───────────────────────────────────────────
  const recRows = [
    ["#", "Title", "Detail"],
    ...report.aiRecommendations.map((rec, i) => [i + 1, rec.title, rec.detail]),
  ]
  const wsRec = XLSX.utils.aoa_to_sheet(recRows)
  wsRec["!cols"] = [{ wch: 4 }, { wch: 32 }, { wch: 65 }]
  XLSX.utils.book_append_sheet(wb, wsRec, "Recommendations")

  // ── Sheet 5: Clause Analysis ──────────────────────────────────────────────
  const clauseRows = [
    ["Clause", "Summary"],
    ...report.clauseAnalysis.map((c) => [c.title, c.summary]),
  ]
  const wsClause = XLSX.utils.aoa_to_sheet(clauseRows)
  wsClause["!cols"] = [{ wch: 28 }, { wch: 80 }]
  XLSX.utils.book_append_sheet(wb, wsClause, "Clause Analysis")

  // ── Sheet 6: ESG Assessment ───────────────────────────────────────────────
  const esgRows = [
    ["Category", "Score", "Full Mark"],
    ...report.esgAssessment.categories.map((cat) => [cat.subject, cat.score, cat.fullMark]),
    [],
    ["Narrative", report.esgAssessment.narrative],
  ]
  const wsESG = XLSX.utils.aoa_to_sheet(esgRows)
  wsESG["!cols"] = [{ wch: 18 }, { wch: 10 }, { wch: 12 }]
  XLSX.utils.book_append_sheet(wb, wsESG, "ESG Assessment")

  const safeName = fileName.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]/gi, "_")
  XLSX.writeFile(wb, `${safeName}_lex_report.xlsx`)
}
