import { describe, expect, it } from 'vitest'
import { sampleState } from '../data/sample'
import { assetSummary, budgetVariance, costByDimension, depreciationForYear, detailedStatements, vatAttachments } from './advancedAccounting'

describe('확장 회계 계산', () => {
  const asset = sampleState.fixedAssets[0]

  it('정액법 감가상각을 취득월부터 월할 계산한다', () => {
    expect(depreciationForYear(asset, 2026)).toBe(500_000)
    expect(assetSummary(asset, 2029).bookValue).toBe(100_000)
    expect(assetSummary(asset, 2030).bookValue).toBe(0)
  })

  it('상세 재무상태표가 자산 = 부채 + 자본을 유지한다', () => {
    const report = detailedStatements(sampleState, 2026)
    expect(report.totalAssets).toBe(report.totalLiabilities + report.equity)
    expect(report.income.at(-1)?.label).toBe('당기순손익')
  })

  it('부서·프로젝트 미배부 거래도 원가집계에서 누락하지 않는다', () => {
    const rows = costByDimension(sampleState.transactions, 2026, 'department')
    expect(rows.find((row) => row.name === '미배부')?.cost).toBeGreaterThan(0)
  })

  it('예산 대비 실적과 집행률을 계산한다', () => {
    const result = budgetVariance(sampleState.budgets[0], sampleState.transactions)
    expect(result.actual).toBe(7_700_000)
    expect(result.executionRate).toBeCloseTo(85.6, 1)
  })

  it('증빙 유형별 부가세 부속서류 합계를 만든다', () => {
    const schedules = vatAttachments(sampleState, 2026)
    expect(schedules.reduce((sum, item) => sum + item.count, 0)).toBe(sampleState.transactions.length)
    expect(schedules.find((item) => item.id === 'sales-tax-invoice')?.vat).toBeGreaterThan(0)
  })
})
