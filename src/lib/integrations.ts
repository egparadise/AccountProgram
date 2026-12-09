import { isBalanced, summarizeMonth } from './accounting'
import type { AccountingState } from '../types'

export const connectorSpecs = [
  { id: 'hometax-vat', name: '홈택스 부가세 전자신고', auth: '공동·금융인증 또는 공식 API', payload: '매출·매입 세액, 세금계산서, 신고기간' },
  { id: 'hometax-invoice', name: '전자세금계산서', auth: '홈택스 인증 또는 발행 API', payload: '공급자·공급받는자, 품목, 공급가액, 세액' },
  { id: 'bank-cms', name: '은행·CMS 수집', auth: '금융기관 OAuth·기업뱅킹 동의', payload: '계좌 식별자, 조회기간, 거래 대사 규칙' },
  { id: 'card-scraping', name: '법인카드 매입 수집', auth: '카드사 OAuth·공식 수집 API', payload: '카드 식별자, 승인내역, 증빙 연결 규칙' },
  { id: 'withholding', name: '원천세·급여 신고', auth: '홈택스 인증 또는 세무대리 연동', payload: '직원·급여·공제 집계, 귀속·지급월' },
] as const

export function integrationReadiness(state: AccountingState) {
  const annual = state.transactions.filter((item) => item.date.startsWith(String(state.company.fiscalYear)))
  const checks = [
    { label: '회사명과 사업자번호', pass: Boolean(state.company.name.trim() && state.company.businessNumber.trim()) },
    { label: '전체 전표 차대변 일치', pass: annual.every((item) => isBalanced(item.journal)) },
    { label: '거래 증빙 분류 완료', pass: annual.filter((item) => !item.journal.some((line) => line.account === '감가상각누계액')).every((item) => item.evidence !== 'none') },
    { label: '세금계산서 거래처 연결', pass: state.invoices.every((item) => Boolean(item.clientId)) },
    { label: '급여 사원 연결', pass: state.payroll.every((item) => state.employees.some((employee) => employee.id === item.employeeId)) },
  ]
  return { checks, passed: checks.filter((item) => item.pass).length, total: checks.length, ready: checks.every((item) => item.pass) }
}

export function createIntegrationPackage(state: AccountingState) {
  const year = String(state.company.fiscalYear)
  const transactions = state.transactions.filter((item) => item.date.startsWith(year))
  const months = Array.from(new Set(transactions.map((item) => item.date.slice(0, 7)))).sort()
  return {
    schema: 'jeongsan-on.integration-preauth.v1',
    generatedAt: new Date().toISOString(),
    transmission: 'none',
    company: state.company,
    periods: months.map((month) => ({ month, ...summarizeMonth(transactions, month) })),
    transactions,
    invoices: state.invoices.filter((item) => item.issueDate.startsWith(year)),
    employees: state.employees,
    payroll: state.payroll.filter((item) => item.month.startsWith(year)),
    fixedAssets: state.fixedAssets,
    budgets: state.budgets.filter((item) => item.month.startsWith(year)),
  }
}
