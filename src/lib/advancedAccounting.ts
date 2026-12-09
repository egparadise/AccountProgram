import { summarizeMonth, trialBalance } from './accounting'
import type { AccountingState, Budget, FixedAsset, Transaction } from '../types'

export function depreciationForYear(asset: FixedAsset, year: number) {
  const acquired = new Date(`${asset.acquiredAt}T00:00:00`)
  const monthly = Math.max(0, asset.cost - asset.residualValue) / Math.max(1, asset.usefulLife * 12)
  let months = 0
  for (let month = 0; month < 12; month += 1) {
    const cursor = new Date(year, month, 1)
    const acquisitionMonth = new Date(acquired.getFullYear(), acquired.getMonth(), 1)
    const elapsed = (cursor.getFullYear() - acquisitionMonth.getFullYear()) * 12 + cursor.getMonth() - acquisitionMonth.getMonth()
    if (elapsed >= 0 && elapsed < asset.usefulLife * 12) months += 1
  }
  return Math.round(monthly * months)
}

export function assetSummary(asset: FixedAsset, year: number) {
  const startYear = Number(asset.acquiredAt.slice(0, 4))
  let accumulated = 0
  for (let current = startYear; current <= year; current += 1) accumulated += depreciationForYear(asset, current)
  accumulated = Math.min(accumulated, Math.max(0, asset.cost - asset.residualValue))
  return { ...asset, depreciation: depreciationForYear(asset, year), accumulated, bookValue: asset.cost - accumulated }
}

function accountBalance(transactions: Transaction[], matcher: RegExp) {
  return trialBalance(transactions).filter((row) => matcher.test(row.account)).reduce((sum, row) => sum + row.balance, 0)
}

export function detailedStatements(state: AccountingState, year: number) {
  const annual = state.transactions.filter((item) => item.date.startsWith(String(year)))
  const summary = Array.from({ length: 12 }, (_, index) => summarizeMonth(annual, `${year}-${String(index + 1).padStart(2, '0')}`))
  const revenue = summary.reduce((sum, item) => sum + item.revenue, 0)
  const purchases = summary.reduce((sum, item) => sum + item.purchases, 0)
  const expenses = summary.reduce((sum, item) => sum + item.expenses, 0)
  const assets = state.fixedAssets.filter((asset) => asset.acquiredAt <= `${year}-12-31`).map((asset) => assetSummary(asset, year))
  const fixedCost = assets.reduce((sum, item) => sum + item.cost, 0)
  const accumulated = assets.reduce((sum, item) => sum + item.accumulated, 0)
  const balanceAssets = [
    { label: '현금및현금성자산', amount: Math.max(0, accountBalance(annual, /현금|예금/)) },
    { label: '매출채권', amount: Math.max(0, accountBalance(annual, /외상매출금/)) },
    { label: '부가세대급금', amount: Math.max(0, accountBalance(annual, /부가세대급금/)) },
    { label: '유형자산', amount: fixedCost },
    { label: '감가상각누계액', amount: -accumulated },
  ]
  const balanceLiabilities = [
    { label: '매입채무', amount: Math.max(0, -accountBalance(annual, /외상매입금/)) },
    { label: '부가세예수금', amount: Math.max(0, -accountBalance(annual, /부가세예수금/)) },
  ]
  const totalAssets = balanceAssets.reduce((sum, item) => sum + item.amount, 0)
  const totalLiabilities = balanceLiabilities.reduce((sum, item) => sum + item.amount, 0)
  const depreciation = assets.reduce((sum, item) => sum + item.depreciation, 0)
  const postedDepreciation = annual.flatMap((item) => item.journal).filter((line) => line.account === '감가상각비').reduce((sum, line) => sum + line.debit, 0)
  const operatingExpenses = Math.max(0, expenses - postedDepreciation)
  const netIncome = revenue - purchases - operatingExpenses - depreciation
  const cashLines = annual.flatMap((item) => item.journal).filter((line) => /현금|예금/.test(line.account))
  const cashIn = cashLines.reduce((sum, line) => sum + line.debit, 0)
  const cashOut = cashLines.reduce((sum, line) => sum + line.credit, 0)
  return {
    balanceAssets,
    balanceLiabilities,
    equity: totalAssets - totalLiabilities,
    totalAssets,
    totalLiabilities,
    income: [
      { label: '매출액', amount: revenue }, { label: '매출원가', amount: -purchases },
      { label: '판매비와관리비', amount: -operatingExpenses }, { label: '감가상각비', amount: -depreciation },
      { label: '당기순손익', amount: netIncome },
    ],
    cashFlow: [
      { label: '영업활동 현금유입', amount: cashIn }, { label: '영업활동 현금유출', amount: -cashOut },
      { label: '투자활동 유형자산 취득', amount: -assets.filter((item) => item.acquiredAt.startsWith(String(year))).reduce((sum, item) => sum + item.cost, 0) },
      { label: '현금 순증감', amount: cashIn - cashOut - assets.filter((item) => item.acquiredAt.startsWith(String(year))).reduce((sum, item) => sum + item.cost, 0) },
    ],
  }
}

export function costByDimension(transactions: Transaction[], year: number, dimension: 'department' | 'project') {
  const rows = new Map<string, { name: string; revenue: number; cost: number; profit: number }>()
  transactions.filter((item) => item.date.startsWith(String(year))).forEach((item) => {
    const name = item[dimension]?.trim() || '미배부'
    const row = rows.get(name) ?? { name, revenue: 0, cost: 0, profit: 0 }
    if (item.type === 'sale') row.revenue += item.supplyAmount
    if (item.type === 'purchase' || item.type === 'expense') row.cost += item.supplyAmount
    row.profit = row.revenue - row.cost
    rows.set(name, row)
  })
  return [...rows.values()].sort((a, b) => b.revenue - a.revenue || b.cost - a.cost)
}

export function budgetVariance(budget: Budget, transactions: Transaction[]) {
  const relevant = transactions.filter((item) => item.date.startsWith(budget.month) && (budget.department === '전사' || item.department === budget.department))
  const actual = relevant.filter((item) => budget.account === '매출' ? item.type === 'sale' : budget.account === '매입' ? item.type === 'purchase' : item.type === 'expense').reduce((sum, item) => sum + item.supplyAmount, 0)
  return { ...budget, actual, variance: budget.account === '매출' ? actual - budget.amount : budget.amount - actual, executionRate: budget.amount ? Math.round(actual / budget.amount * 1000) / 10 : 0 }
}

export function vatAttachments(state: AccountingState, year: number) {
  const annual = state.transactions.filter((item) => item.date.startsWith(String(year)))
  const schedules = [
    { id: 'sales-tax-invoice', name: '매출 세금계산서합계표', rows: annual.filter((item) => item.evidence === 'tax-invoice' && item.type === 'sale') },
    { id: 'purchase-tax-invoice', name: '매입 세금계산서합계표', rows: annual.filter((item) => item.evidence === 'tax-invoice' && (item.type === 'purchase' || item.type === 'expense')) },
    { id: 'card', name: '신용카드 매출전표 수령명세', rows: annual.filter((item) => item.evidence === 'card-slip') },
    { id: 'cash', name: '현금영수증 수령명세', rows: annual.filter((item) => item.evidence === 'cash-receipt') },
    { id: 'missing', name: '증빙 미수취 명세', rows: annual.filter((item) => item.evidence === 'none') },
  ]
  return schedules.map((schedule) => ({
    id: schedule.id,
    name: schedule.name,
    count: schedule.rows.length,
    supplyAmount: schedule.rows.reduce((sum, item) => sum + item.supplyAmount, 0),
    vat: schedule.rows.reduce((sum, item) => sum + item.vat, 0),
    rows: schedule.rows,
  }))
}
