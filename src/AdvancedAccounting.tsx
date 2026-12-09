import { type FormEvent, useMemo, useState } from 'react'
import { BarChart3, Building2, Download, Landmark, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { cashbook, number, toCsv, won } from './lib/accounting'
import { assetSummary, budgetVariance, costByDimension, detailedStatements, vatAttachments } from './lib/advancedAccounting'
import { useStore } from './store'
import type { Budget, FixedAsset, Transaction } from './types'

type Tab = 'assets' | 'statements' | 'costs' | 'budget' | 'vat'

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function download(name: string, contents: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url)
}

function AssetTab() {
  const { state, dispatch } = useStore()
  const year = state.company.fiscalYear
  const rows = state.fixedAssets.map((item) => assetSummary(item, year))
  const depreciation = rows.reduce((sum, item) => sum + item.depreciation, 0)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget)
    const asset: FixedAsset = {
      id: uid('asset'), name: String(data.get('name')), category: String(data.get('category')),
      acquiredAt: String(data.get('acquiredAt')), cost: Number(data.get('cost')), residualValue: Number(data.get('residualValue')),
      usefulLife: Number(data.get('usefulLife')), method: 'straight-line', department: String(data.get('department')), project: String(data.get('project') || ''),
    }
    dispatch({ type: 'ADD_FIXED_ASSET', payload: asset }); event.currentTarget.reset()
  }
  function postDepreciation() {
    if (!depreciation) return
    const description = `${year} 감가상각비 자동전표`
    if (state.transactions.some((item) => item.description === description)) { window.alert('이미 생성된 감가상각 전표가 있습니다.'); return }
    const transaction: Transaction = {
      id: uid(`depreciation-${year}`), date: `${year}-12-31`, type: 'expense', description,
      supplyAmount: depreciation, vat: 0, total: depreciation, status: 'paid', method: 'cash', evidence: 'none', createdAt: new Date().toISOString(),
      journal: [{ account: '감가상각비', debit: depreciation, credit: 0 }, { account: '감가상각누계액', debit: 0, credit: depreciation }],
    }
    dispatch({ type: 'ADD_TRANSACTION', payload: transaction })
  }
  return <div className="advanced-stack"><form className="advanced-form" onSubmit={submit}><label>자산명<input name="name" required /></label><label>자산분류<select name="category"><option>건물</option><option>기계장치</option><option>차량운반구</option><option>비품</option><option>시설장치</option></select></label><label>취득일<input type="date" name="acquiredAt" required /></label><label>취득가액<input type="number" name="cost" min="1" required /></label><label>잔존가액<input type="number" name="residualValue" min="0" defaultValue="0" required /></label><label>내용연수<input type="number" name="usefulLife" min="1" max="50" defaultValue="5" required /></label><label>부서<input name="department" list="asset-departments" required /><datalist id="asset-departments">{Array.from(new Set(state.employees.map((item) => item.department))).map((item) => <option key={item} value={item} />)}</datalist></label><label>프로젝트<input name="project" /></label><button className="primary"><Plus />자산 등록</button></form>
    <div className="section-head"><div><span className="eyebrow">DEPRECIATION</span><h3>{year}년 감가상각 {won.format(depreciation)}</h3></div><button className="secondary" disabled={!depreciation} onClick={postDepreciation}>감가상각 전표 생성</button></div><div className="table-scroll"><table><thead><tr><th>자산명</th><th>분류 / 부서</th><th>취득일</th><th className="right">취득가액</th><th className="right">당기상각</th><th className="right">누계액</th><th className="right">장부가액</th><th /></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.method === 'straight-line' ? '정액법' : item.method} · {item.usefulLife}년</small></td><td>{item.category}<small>{item.department}{item.project ? ` · ${item.project}` : ''}</small></td><td className="mono">{item.acquiredAt}</td><td className="right">{won.format(item.cost)}</td><td className="right">{won.format(item.depreciation)}</td><td className="right">{won.format(item.accumulated)}</td><td className="right amount">{won.format(item.bookValue)}</td><td><button className="icon-button danger" onClick={() => window.confirm('이 고정자산을 삭제할까요?') && dispatch({ type: 'DELETE_FIXED_ASSET', payload: item.id })}><Trash2 size={16} /></button></td></tr>)}</tbody></table></div>
  </div>
}

function StatementsTab() {
  const { state } = useStore(); const [kind, setKind] = useState<'balance' | 'income' | 'cash'>('balance')
  const report = detailedStatements(state, state.company.fiscalYear)
  const rows = kind === 'income' ? report.income : kind === 'cash' ? report.cashFlow : [...report.balanceAssets, ...report.balanceLiabilities, { label: '자본', amount: report.equity }]
  return <div><div className="advanced-subtabs"><button className={kind === 'balance' ? 'active' : ''} onClick={() => setKind('balance')}>재무상태표</button><button className={kind === 'income' ? 'active' : ''} onClick={() => setKind('income')}>상세 손익계산서</button><button className={kind === 'cash' ? 'active' : ''} onClick={() => setKind('cash')}>현금흐름표</button><button className="secondary" onClick={() => download(`${state.company.fiscalYear}-${kind}.csv`, toCsv(rows.map((row) => ({ 항목: row.label, 금액: row.amount }))))}><Download />CSV</button></div><div className="statement-paper"><div><span>{state.company.name}</span><h2>{kind === 'balance' ? '재 무 상 태 표' : kind === 'income' ? '손 익 계 산 서' : '현 금 흐 름 표'}</h2><span>{state.company.fiscalYear}.12.31</span></div>{rows.map((row, index) => <p key={`${row.label}-${index}`} className={row.label.includes('순손익') || row.label.includes('순증감') || row.label === '자본' ? 'total' : ''}><span>{row.label}</span><strong>{won.format(row.amount)}</strong></p>)}{kind === 'balance' && <div className="statement-footer"><span>자산총계 {won.format(report.totalAssets)}</span><span>부채와자본총계 {won.format(report.totalLiabilities + report.equity)}</span></div>}</div></div>
}

function CostsTab() {
  const { state, dispatch } = useStore(); const [dimension, setDimension] = useState<'department' | 'project'>('department'); const [transactionId, setTransactionId] = useState(state.transactions[0]?.id ?? '')
  const rows = costByDimension(state.transactions, state.company.fiscalYear, dimension)
  function assign(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const data = new FormData(event.currentTarget); dispatch({ type: 'UPDATE_TRANSACTION_DIMENSIONS', payload: { id: transactionId, department: String(data.get('department')), project: String(data.get('project')) } }) }
  return <div className="advanced-stack"><form className="allocation-form" onSubmit={assign}><label>배부할 거래<select value={transactionId} onChange={(event) => setTransactionId(event.target.value)}>{state.transactions.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200).map((item) => <option key={item.id} value={item.id}>{item.date} · {item.description} · {won.format(item.supplyAmount)}</option>)}</select></label><label>부서<input name="department" placeholder="예: 영업" required /></label><label>프로젝트<input name="project" placeholder="예: A프로젝트" required /></label><button className="primary">원가 배부</button></form><div className="advanced-subtabs"><button className={dimension === 'department' ? 'active' : ''} onClick={() => setDimension('department')}>부서별</button><button className={dimension === 'project' ? 'active' : ''} onClick={() => setDimension('project')}>프로젝트별</button></div><div className="table-scroll"><table><thead><tr><th>{dimension === 'department' ? '부서' : '프로젝트'}</th><th className="right">매출</th><th className="right">매입·경비</th><th className="right">손익</th><th className="right">이익률</th></tr></thead><tbody>{rows.map((row) => <tr key={row.name}><td><strong>{row.name}</strong></td><td className="right">{won.format(row.revenue)}</td><td className="right">{won.format(row.cost)}</td><td className="right amount">{won.format(row.profit)}</td><td className="right">{row.revenue ? `${(row.profit / row.revenue * 100).toFixed(1)}%` : '-'}</td></tr>)}</tbody></table></div></div>
}

function BudgetTab() {
  const { state, dispatch } = useStore(); const rows = state.budgets.map((item) => budgetVariance(item, state.transactions)).sort((a, b) => b.month.localeCompare(a.month)); const cashBalance = cashbook(state.transactions).at(-1)?.balance ?? 0; const totalBudget = rows.reduce((sum, item) => sum + item.amount, 0); const totalActual = rows.reduce((sum, item) => sum + item.actual, 0)
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const data = new FormData(event.currentTarget); const budget: Budget = { id: uid('budget'), month: String(data.get('month')), department: String(data.get('department')), account: String(data.get('account')) as Budget['account'], amount: Number(data.get('amount')) }; dispatch({ type: 'ADD_BUDGET', payload: budget }); event.currentTarget.reset() }
  return <div className="advanced-stack"><div className="mini-kpis"><section className="card"><Landmark /><span>현금·예금 장부잔액</span><strong>{won.format(cashBalance)}</strong></section><section className="card"><BarChart3 /><span>등록 예산 합계</span><strong>{won.format(totalBudget)}</strong></section><section className="card"><ReceiptText /><span>대응 실적 합계</span><strong>{won.format(totalActual)}</strong></section></div><form className="advanced-form budget-form" onSubmit={submit}><label>예산월<input type="month" name="month" required /></label><label>부서<input name="department" defaultValue="전사" required /></label><label>구분<select name="account"><option>매출</option><option>매입</option><option>경비</option></select></label><label>예산액<input type="number" name="amount" min="0" required /></label><button className="primary"><Plus />예산 등록</button></form><div className="table-scroll"><table><thead><tr><th>예산월</th><th>부서 / 구분</th><th className="right">예산</th><th className="right">실적</th><th className="right">차이</th><th>집행률</th><th /></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td className="mono">{row.month}</td><td><strong>{row.department}</strong><small>{row.account}</small></td><td className="right">{won.format(row.amount)}</td><td className="right">{won.format(row.actual)}</td><td className="right amount">{won.format(row.variance)}</td><td><div className="budget-progress"><i style={{ width: `${Math.min(100, row.executionRate)}%` }} /><span>{row.executionRate}%</span></div></td><td><button className="icon-button danger" onClick={() => dispatch({ type: 'DELETE_BUDGET', payload: row.id })}><Trash2 size={16} /></button></td></tr>)}</tbody></table></div></div>
}

function VatTab() {
  const { state } = useStore(); const schedules = vatAttachments(state, state.company.fiscalYear); const [selected, setSelected] = useState(schedules[0]?.id ?? 'sales-tax-invoice'); const schedule = schedules.find((item) => item.id === selected) ?? schedules[0]
  const clientName = (id?: string) => state.clients.find((item) => item.id === id)?.name ?? '자체거래'
  function exportCsv() { if (!schedule) return; download(`${state.company.fiscalYear}-${schedule.id}.csv`, toCsv(schedule.rows.map((item) => ({ 일자: item.date, 거래처: clientName(item.clientId), 적요: item.description, 공급가액: item.supplyAmount, 부가세: item.vat, 합계: item.total })))) }
  return <div className="advanced-stack"><div className="vat-cards">{schedules.map((item) => <button key={item.id} className={selected === item.id ? 'active' : ''} onClick={() => setSelected(item.id)}><ReceiptText /><span>{item.name}<small>{number.format(item.count)}건</small></span><strong>{won.format(item.vat)}</strong></button>)}</div>{schedule && <><div className="section-head"><div><span className="eyebrow">VAT ATTACHMENT</span><h3>{schedule.name}</h3></div><button className="secondary" onClick={exportCsv}><Download />신고 검토 CSV</button></div><div className="table-scroll"><table><thead><tr><th>일자</th><th>거래처 / 적요</th><th className="right">공급가액</th><th className="right">부가세</th><th className="right">합계</th></tr></thead><tbody>{schedule.rows.map((item) => <tr key={item.id}><td className="mono">{item.date}</td><td><strong>{clientName(item.clientId)}</strong><small>{item.description}</small></td><td className="right">{won.format(item.supplyAmount)}</td><td className="right">{won.format(item.vat)}</td><td className="right amount">{won.format(item.total)}</td></tr>)}</tbody><tfoot><tr><th colSpan={2}>합계</th><th className="right">{won.format(schedule.supplyAmount)}</th><th className="right">{won.format(schedule.vat)}</th><th className="right">{won.format(schedule.supplyAmount + schedule.vat)}</th></tr></tfoot></table></div></>}</div>
}

export default function AdvancedAccounting() {
  const [tab, setTab] = useState<Tab>('assets')
  const tabs = useMemo(() => [
    ['assets', '고정자산', Building2], ['statements', '상세 재무제표', BarChart3], ['costs', '부서·프로젝트 원가', Landmark], ['budget', '자금·예산', Landmark], ['vat', '부가세 부속서류', ReceiptText],
  ] as const, [])
  return <div className="page-stack"><div className="advanced-nav">{tabs.map(([id, label, Icon]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><Icon /><span>{label}</span></button>)}</div><section className="card advanced-card">{tab === 'assets' && <AssetTab />}{tab === 'statements' && <StatementsTab />}{tab === 'costs' && <CostsTab />}{tab === 'budget' && <BudgetTab />}{tab === 'vat' && <VatTab />}</section></div>
}
