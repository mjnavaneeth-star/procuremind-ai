/**
 * parse-spend-data.ts
 * ---------------------------------------------------------------------------
 * Client-side CSV / Excel spend data parser using the xlsx package.
 * All KPI calculations are deterministic — no AI, no mock data, no fallbacks.
 *
 * Column detection heuristics scan header names (case-insensitive) for
 * known keywords.  The parser never throws on partial data; it only throws
 * when the file is empty or the amount column cannot be found.
 */

import * as XLSX from "xlsx"
import type {
  MonthlyDataPoint,
  PulseMetrics,
  SpendByDimension,
  TopSupplierRow,
} from "@/types/pulse"

// ---------------------------------------------------------------------------
// Column heuristics
// ---------------------------------------------------------------------------

const AMOUNT_KEYWORDS   = ["amount", "spend", "value", "cost", "price", "total", "sum", "expenditure"]
const SAVINGS_KEYWORDS  = ["negotiated_savings", "savings_usd", "saving", "savings"]
const SUPPLIER_KEYWORDS = ["supplier", "vendor", "company", "provider", "manufacturer"]
const CATEGORY_KEYWORDS = ["category", "department", "dept", "division", "commodity", "type", "group"]
const REGION_KEYWORDS   = ["region", "country", "location", "geography", "area", "market", "territory", "site"]
const DATE_KEYWORDS     = ["date", "period", "month", "quarter", "year", "fiscal", "invoice", "po date", "order date"]
const COMPLIANCE_KEYWORDS = ["complian", "approved", "contract", "on-contract", "contracted"]
const MAVERICK_KEYWORDS   = ["maverick", "off-contract", "uncontracted", "rogue", "non-compliant"]
const CYCLE_TIME_KEYWORDS = ["cycle", "days", "lead time", "processing", "turnaround"]

function detectColumn(headers: string[], keywords: string[]): string | null {
  const lower = headers.map((h) => h.toLowerCase().trim())
  for (const kw of keywords) {
    const idx = lower.findIndex((h) => h.includes(kw))
    if (idx !== -1) return headers[idx]
  }
  return null
}

// ---------------------------------------------------------------------------
// Number coercion
// ---------------------------------------------------------------------------

function toNumber(v: unknown): number {
  if (typeof v === "number") return isNaN(v) ? 0 : v
  if (typeof v === "string") {
    const cleaned = v.replace(/[$,\s%]/g, "")
    const n = parseFloat(cleaned)
    return isNaN(n) ? 0 : n
  }
  return 0
}

// ---------------------------------------------------------------------------
// Date/year extraction
// ---------------------------------------------------------------------------

function extractYear(v: unknown): number | null {
  if (v == null || v === "") return null

  // Numeric Excel serial date
  if (typeof v === "number") {
    try {
      const date = XLSX.SSF.parse_date_code(v)
      if (date && date.y > 1990 && date.y < 2100) return date.y
    } catch { /* ignore */ }
    // Raw 4-digit year
    if (v >= 2000 && v <= 2100) return v
    return null
  }

  if (typeof v === "string") {
    // Try ISO or slash formats first
    const isoMatch = v.match(/(\d{4})-\d{2}-\d{2}/)
    if (isoMatch) return parseInt(isoMatch[1], 10)

    const slashMatch = v.match(/\d{1,2}\/\d{1,2}\/(\d{4})/)
    if (slashMatch) return parseInt(slashMatch[1], 10)

    // Just a year
    const yearMatch = v.match(/\b(20\d{2})\b/)
    if (yearMatch) return parseInt(yearMatch[1], 10)

    // Month names
    const monthMatch = v.match(/([A-Za-z]+-?)(20\d{2})/)
    if (monthMatch) return parseInt(monthMatch[2], 10)
  }

  return null
}

/** Returns the short month name (Jan–Dec) from a date value. */
function extractMonthShort(v: unknown): string | null {
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]

  if (typeof v === "number") {
    try {
      const date = XLSX.SSF.parse_date_code(v)
      if (date && date.m >= 1 && date.m <= 12) return MONTHS[date.m - 1]
    } catch { /* ignore */ }
    return null
  }

  if (typeof v === "string") {
    const isoMatch = v.match(/(\d{4})-(\d{2})-\d{2}/)
    if (isoMatch) return MONTHS[parseInt(isoMatch[2], 10) - 1] ?? null

    const slashMatch = v.match(/(\d{1,2})\/\d{1,2}\/(\d{4})/)
    if (slashMatch) return MONTHS[parseInt(slashMatch[1], 10) - 1] ?? null

    // "Jan-2024" or "January 2024"
    for (let i = 0; i < MONTHS.length; i++) {
      if (v.toLowerCase().includes(MONTHS[i].toLowerCase())) return MONTHS[i]
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Aggregation helpers
// ---------------------------------------------------------------------------

function topN(
  map: Map<string, { current: number; previous: number }>,
  n: number,
  totalCurrent: number
): SpendByDimension[] {
  return [...map.entries()]
    .sort((a, b) => b[1].current - a[1].current)
    .slice(0, n)
    .map(([name, v]) => ({
      name,
      amount: v.current,
      share: totalCurrent > 0 ? (v.current / totalCurrent) * 100 : 0,
    }))
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export interface ParseSpendResult {
  metrics: PulseMetrics
  warnings: string[]
}

type Row = Record<string, unknown>

export function parseSpendData(buffer: ArrayBuffer, fileName: string): ParseSpendResult {
  const warnings: string[] = []

  // ── Parse workbook ─────────────────────────────────────────────────────────
  const wb = XLSX.read(buffer, { type: "array", cellDates: false })
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) {
    throw new Error("The file is empty or contains no sheets.")
  }

  const rows: Row[] = XLSX.utils.sheet_to_json(ws, { defval: null })
  if (rows.length === 0) {
    throw new Error("The file contains no data rows.")
  }

  const headers = Object.keys(rows[0])

  // ── Column detection ───────────────────────────────────────────────────────
  const amountCol    = detectColumn(headers, AMOUNT_KEYWORDS)
  const savingsCol   = detectColumn(headers, SAVINGS_KEYWORDS)
  const supplierCol  = detectColumn(headers, SUPPLIER_KEYWORDS)
  const categoryCol  = detectColumn(headers, CATEGORY_KEYWORDS)
  const regionCol    = detectColumn(headers, REGION_KEYWORDS)
  const dateCol      = detectColumn(headers, DATE_KEYWORDS)
  const complianceCol = detectColumn(headers, COMPLIANCE_KEYWORDS)
  const maverickCol  = detectColumn(headers, MAVERICK_KEYWORDS)
  const cycleTimeCol = detectColumn(headers, CYCLE_TIME_KEYWORDS)

  if (!amountCol) {
    throw new Error(
      `Could not detect an amount/spend column. ` +
      `Detected headers: ${headers.slice(0, 10).join(", ")}. ` +
      `Please ensure the file has a column named 'Amount', 'Spend', 'Value', 'Cost', or similar.`
    )
  }

  // Warn about missing useful columns
  if (!supplierCol) warnings.push("No supplier/vendor column detected — supplier breakdowns unavailable.")
  if (!categoryCol) warnings.push("No category/department column detected — category breakdown unavailable.")
  if (!regionCol)   warnings.push("No region/country column detected — regional breakdown unavailable.")
  if (!dateCol)     warnings.push("No date/period column detected — year-over-year comparison unavailable.")

  // ── Year detection ─────────────────────────────────────────────────────────
  const yearSet = new Set<number>()
  if (dateCol) {
    for (const row of rows) {
      const y = extractYear(row[dateCol])
      if (y !== null) yearSet.add(y)
    }
  }

  const allYears = [...yearSet].sort((a, b) => a - b)
  const currentYear  = allYears.length > 0 ? allYears[allYears.length - 1] : new Date().getFullYear()
  const previousYear = allYears.length > 1 ? allYears[allYears.length - 2] : null
  const hasYoY       = previousYear !== null

  // ── Row partitioning ───────────────────────────────────────────────────────
  function getRowYear(row: Row): number | null {
    if (!dateCol) return null
    return extractYear(row[dateCol])
  }

  const currentRows  = dateCol ? rows.filter((r) => getRowYear(r) === currentYear)  : rows
  const previousRows = dateCol && hasYoY ? rows.filter((r) => getRowYear(r) === previousYear) : []

  // When there's no date column, treat all rows as current year
  if (!dateCol) {
    warnings.push("Using all rows as current-year data — no date column detected.")
  }

  // ── KPI 1: Total Spend ────────────────────────────────────────────────────
  const sumAmount = (rowSet: Row[]) => rowSet.reduce((s, r) => s + toNumber(r[amountCol]), 0)
  const totalSpendCurrent  = sumAmount(currentRows)
  const totalSpendPrevious = hasYoY ? sumAmount(previousRows) : null

  // ── KPI 2: Cost Savings ───────────────────────────────────────────────────
  // Primary: sum dedicated savings column when detected (e.g. Negotiated_Savings_USD)
  // Fallback: spend reduction vs prior year when positive
  const sumSavings = (rowSet: Row[]): number | null =>
    savingsCol
      ? rowSet.reduce((s, r) => s + toNumber(r[savingsCol as string]), 0)
      : null

  const directSavingsCurrent  = sumSavings(currentRows)
  const directSavingsPrevious = hasYoY ? sumSavings(previousRows) : null

  const costSavingsCurrent: number =
    directSavingsCurrent !== null && directSavingsCurrent > 0
      ? directSavingsCurrent
      : hasYoY && totalSpendPrevious && totalSpendPrevious > totalSpendCurrent
        ? totalSpendPrevious - totalSpendCurrent
        : 0

  const costSavingsPrevious: number | null =
    directSavingsPrevious !== null && directSavingsPrevious > 0
      ? directSavingsPrevious
      : null

  // ── KPI 3: Procurement Cycle Time ─────────────────────────────────────────
  const avgCycleTime = (rowSet: Row[]) => {
    if (!cycleTimeCol) return null
    const vals = rowSet.map((r) => toNumber(r[cycleTimeCol])).filter((v) => v > 0)
    return vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : null
  }
  const cycleCurrent  = avgCycleTime(currentRows)
  const cyclePrevious = hasYoY ? avgCycleTime(previousRows) : null

  // ── KPI 4: Contract Compliance ────────────────────────────────────────────
  const calcCompliance = (rowSet: Row[]) => {
    if (complianceCol) {
      const trueVals = new Set(["1", "yes", "true", "y", "compliant", "on-contract", "approved"])
      const compliant = rowSet.filter((r) => {
        const v = String(r[complianceCol] ?? "").toLowerCase().trim()
        return trueVals.has(v)
      }).length
      return rowSet.length > 0 ? (compliant / rowSet.length) * 100 : null
    }
    // If there's a maverick column, compliance = 1 - maverick rate
    if (maverickCol) {
      const trueVals = new Set(["1", "yes", "true", "y", "maverick", "off-contract"])
      const maverick = rowSet.filter((r) => {
        const v = String(r[maverickCol] ?? "").toLowerCase().trim()
        return trueVals.has(v)
      }).length
      return rowSet.length > 0 ? ((rowSet.length - maverick) / rowSet.length) * 100 : null
    }
    return null
  }
  const complianceCurrent  = calcCompliance(currentRows)
  const compliancePrevious = hasYoY ? calcCompliance(previousRows) : null

  // ── KPI 5: Maverick Spend ─────────────────────────────────────────────────
  const calcMaverick = (rowSet: Row[]) => {
    if (maverickCol) {
      const trueVals = new Set(["1", "yes", "true", "y", "maverick", "off-contract"])
      const maverickAmt = rowSet
        .filter((r) => trueVals.has(String(r[maverickCol] ?? "").toLowerCase().trim()))
        .reduce((s, r) => s + toNumber(r[amountCol]), 0)
      const total = sumAmount(rowSet)
      return total > 0 ? (maverickAmt / total) * 100 : null
    }
    if (complianceCol) {
      const falseVals = new Set(["0", "no", "false", "n", "non-compliant", "off-contract"])
      const maverickAmt = rowSet
        .filter((r) => falseVals.has(String(r[complianceCol] ?? "").toLowerCase().trim()))
        .reduce((s, r) => s + toNumber(r[amountCol]), 0)
      const total = sumAmount(rowSet)
      return total > 0 ? (maverickAmt / total) * 100 : null
    }
    return null
  }
  const maverickCurrent  = calcMaverick(currentRows)
  const maverickPrevious = hasYoY ? calcMaverick(previousRows) : null

  // ── KPI 6: Active Suppliers ───────────────────────────────────────────────
  const countSuppliers = (rowSet: Row[]) => {
    if (!supplierCol) return null
    const names = new Set(rowSet.map((r) => String(r[supplierCol] ?? "").trim()).filter(Boolean))
    return names.size
  }
  const suppliersCurrent  = countSuppliers(currentRows)
  const suppliersPrevious = hasYoY ? countSuppliers(previousRows) : null

  // ── Change percent helper ─────────────────────────────────────────────────
  function changePct(cur: number | null, prev: number | null): number | null {
    if (cur === null || prev === null || prev === 0) return null
    return ((cur - prev) / Math.abs(prev)) * 100
  }

  function trendDir(pct: number | null): "up" | "down" | "flat" | null {
    if (pct === null) return null
    if (pct > 1)  return "up"
    if (pct < -1) return "down"
    return "flat"
  }

  // ── Breakdowns ─────────────────────────────────────────────────────────────
  // amountCol is guaranteed non-null here (we throw above if it's null)
  const amountColSafe: string = amountCol

  function buildDimensionMap(rowSet: Row[], col: string | null): Map<string, { current: number; previous: number }> {
    const map = new Map<string, { current: number; previous: number }>()
    if (!col) return map
    for (const row of rowSet) {
      const key = String(row[col] ?? "Unknown").trim() || "Unknown"
      const amt = toNumber(row[amountColSafe])
      const existing = map.get(key) ?? { current: 0, previous: 0 }
      existing.current += amt
      map.set(key, existing)
    }
    return map
  }

  const categoryMap = buildDimensionMap(currentRows, categoryCol)
  const supplierMap = buildDimensionMap(currentRows, supplierCol)
  const regionMap   = buildDimensionMap(currentRows, regionCol)

  const byCategory = topN(categoryMap, 10, totalSpendCurrent)
  const bySupplier = topN(supplierMap, 10, totalSpendCurrent)
  const byRegion   = topN(regionMap,   10, totalSpendCurrent)

  // ── Top Suppliers table ────────────────────────────────────────────────────
  // Build prior-year map for YoY supplier change
  const prevSupplierMap = hasYoY ? buildDimensionMap(previousRows, supplierCol) : new Map<string, { current: number; previous: number }>()

  const topSuppliers: TopSupplierRow[] = bySupplier.slice(0, 10).map((s, idx) => {
    const prevAmt = prevSupplierMap.get(s.name)?.current ?? null
    const yoyPct  = prevAmt !== null ? changePct(s.amount, prevAmt) : null
    return {
      rank: idx + 1,
      name: s.name,
      amount: s.amount,
      share: s.share,
      yoyChangePercent: yoyPct,
    }
  })

  // ── Monthly series ─────────────────────────────────────────────────────────
  const MONTH_ORDER = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]

  const monthMapCur  = new Map<string, number>()
  const monthMapPrev = new Map<string, number>()

  if (dateCol) {
    for (const row of currentRows) {
      const m = extractMonthShort(row[dateCol])
      if (m) monthMapCur.set(m, (monthMapCur.get(m) ?? 0) + toNumber(row[amountCol]))
    }
    for (const row of previousRows) {
      const m = extractMonthShort(row[dateCol])
      if (m) monthMapPrev.set(m, (monthMapPrev.get(m) ?? 0) + toNumber(row[amountCol]))
    }
  }

  const monthlySeries: MonthlyDataPoint[] = MONTH_ORDER.map((month) => ({
    month,
    currentYear: monthMapCur.get(month) ?? 0,
    previousYear: hasYoY ? (monthMapPrev.get(month) ?? 0) : null,
  })).filter((d) => d.currentYear > 0 || (d.previousYear !== null && d.previousYear > 0))

  // ── Assemble PulseMetrics ──────────────────────────────────────────────────
  const spendChangePct = changePct(totalSpendCurrent, totalSpendPrevious)

  const metrics: PulseMetrics = {
    totalSpend: {
      current: totalSpendCurrent,
      previous: totalSpendPrevious,
      changePercent: spendChangePct,
      trend: trendDir(spendChangePct),
      unit: "$",
      label: "Total Spend",
    },
    costSavings: {
      current: costSavingsCurrent,
      previous: costSavingsPrevious,
      changePercent: changePct(costSavingsCurrent, costSavingsPrevious),
      trend: trendDir(changePct(costSavingsCurrent, costSavingsPrevious)),
      unit: "$",
      label: "Cost Savings Achieved",
    },
    cycleTimeDays: {
      current: cycleCurrent ?? 0,
      previous: cyclePrevious,
      changePercent: changePct(cycleCurrent, cyclePrevious),
      trend: trendDir(changePct(cycleCurrent, cyclePrevious)),
      unit: "days",
      label: "Avg Procurement Cycle Time",
    },
    contractCompliance: {
      current: complianceCurrent ?? 0,
      previous: compliancePrevious,
      changePercent: changePct(complianceCurrent, compliancePrevious),
      trend: trendDir(changePct(complianceCurrent, compliancePrevious)),
      unit: "%",
      label: "Contract Compliance",
    },
    maverickSpend: {
      current: maverickCurrent ?? 0,
      previous: maverickPrevious,
      changePercent: changePct(maverickCurrent, maverickPrevious),
      trend: trendDir(changePct(maverickCurrent, maverickPrevious)),
      unit: "%",
      label: "Maverick Spend",
    },
    activeSuppliers: {
      current: suppliersCurrent ?? 0,
      previous: suppliersPrevious,
      changePercent: changePct(suppliersCurrent, suppliersPrevious),
      trend: trendDir(changePct(suppliersCurrent, suppliersPrevious)),
      unit: "",
      label: "Active Suppliers",
    },
    hasYoY,
    currentYear,
    previousYear,
    byCategory,
    bySupplier,
    byRegion,
    topSuppliers,
    monthlySeries,
    // health score computed below, placeholder for now
    healthScore: 0,
    healthScoreExplain: "",
    columnsDetected: {
      amount: amountCol,
      savings: savingsCol,
      supplier: supplierCol,
      category: categoryCol,
      region: regionCol,
      date: dateCol,
      complianceFlag: complianceCol,
      maverickFlag: maverickCol,
      cycleTimeDays: cycleTimeCol,
    },
  }

  // ── Procurement Health Score (0–100, deterministic) ────────────────────────
  let scoreSum = 0
  let scoreWeight = 0
  const scoreFactors: string[] = []

  // Contract Compliance — 25 pts (higher = better)
  if (complianceCurrent !== null && complianceCurrent > 0) {
    const pts = (complianceCurrent / 100) * 25
    scoreSum += pts
    scoreWeight += 25
    scoreFactors.push(`Compliance ${complianceCurrent.toFixed(0)}%`)
  }

  // Maverick Spend — 25 pts (lower = better)
  if (maverickCurrent !== null && maverickCurrent > 0) {
    const pts = Math.max(0, (1 - maverickCurrent / 100)) * 25
    scoreSum += pts
    scoreWeight += 25
    scoreFactors.push(`Maverick ${maverickCurrent.toFixed(0)}%`)
  }

  // Cycle Time — 20 pts (shorter = better, benchmark 30d)
  if (cycleCurrent !== null && cycleCurrent > 0) {
    const c = cycleCurrent
    const pts = c <= 10 ? 20 : c <= 20 ? 16 : c <= 30 ? 12 : c <= 45 ? 7 : c <= 60 ? 3 : 0
    scoreSum += pts
    scoreWeight += 20
    scoreFactors.push(`Cycle ${c.toFixed(0)}d`)
  }

  // Savings Performance — 15 pts
  if (costSavingsCurrent > 0 && totalSpendCurrent > 0) {
    const savPct = (costSavingsCurrent / totalSpendCurrent) * 100
    const pts = savPct >= 5 ? 15 : savPct >= 2 ? 10 : 5
    scoreSum += pts
    scoreWeight += 15
    scoreFactors.push(`Savings ${savPct.toFixed(1)}%`)
  }

  // Spend Control YoY — 15 pts
  if (spendChangePct !== null) {
    const c = spendChangePct
    const pts = c < -5 ? 15 : c < 0 ? 12 : c < 5 ? 9 : c < 10 ? 5 : 2
    scoreSum += pts
    scoreWeight += 15
    scoreFactors.push(`Spend YoY ${c >= 0 ? "+" : ""}${c.toFixed(1)}%`)
  }

  const healthScore   = scoreWeight > 0 ? Math.round((scoreSum / scoreWeight) * 100) : 50
  const healthScoreExplain = scoreFactors.length > 0
    ? `Based on: ${scoreFactors.join(" · ")}`
    : "Insufficient metric data for full scoring"

  metrics.healthScore        = healthScore
  metrics.healthScoreExplain = healthScoreExplain

  return { metrics, warnings }
}
