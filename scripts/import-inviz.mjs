import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const databasePath = resolve(process.argv[2] || '')
const outputPath = resolve(process.argv[3] || 'public/inviz-data.json')
const manifestPath = resolve(process.argv[4] || 'public/inviz-data-manifest.json')

if (!existsSync(databasePath)) throw new Error(`원본 DB가 없습니다: ${databasePath}`)

const databaseBytes = readFileSync(databasePath)
const sourceSha256 = createHash('sha256').update(databaseBytes).digest('hex')
const db = new DatabaseSync(databasePath, { readOnly: true })
const rows = (sql, ...params) => db.prepare(sql).all(...params)
const one = (sql, ...params) => db.prepare(sql).get(...params)
const amount = (value) => Number(value || 0)
const text = (value) => value == null ? '' : String(value)
const paymentMethod = (value) => /카드/i.test(text(value)) ? 'card' : /현금/i.test(text(value)) ? 'cash' : 'bank'

let previous = null
try { previous = JSON.parse(readFileSync(outputPath, 'utf8')) } catch { /* 첫 반입 */ }

const detectedYear = Number(one(`
  SELECT MAX(year) AS year FROM (
    SELECT year FROM fact_sale UNION ALL SELECT year FROM fact_purchase
  )
`)?.year || new Date().getFullYear())

const companyRow = one('SELECT * FROM company_info ORDER BY id LIMIT 1') || {}
const company = {
  name: text(companyRow.name) || '(주)인비즈',
  businessNumber: text(companyRow.biz_no),
  representative: text(companyRow.ceo),
  fiscalYear: detectedYear,
}

const clientRows = rows(`
  SELECT p.*,
    EXISTS(SELECT 1 FROM fact_sale s WHERE s.party_code = p.code) AS has_sale,
    EXISTS(SELECT 1 FROM fact_purchase b WHERE b.party_code = p.code) AS has_purchase
  FROM dim_party p ORDER BY p.name
`)
const clients = clientRows.map((item) => ({
  id: text(item.code),
  name: text(item.name),
  businessNumber: text(item.biz_no),
  contact: text(item.contact_person || item.phone || item.mobile),
  email: text(item.email),
  category: item.has_sale && item.has_purchase ? 'both' : item.has_purchase ? 'vendor' : 'customer',
  balance: 0,
}))
const clientIdByName = new Map(clients.map((item) => [item.name.trim(), item.id]))
const transactionParties = rows(`
  SELECT trim(party_name) AS name, MAX(is_sale) AS has_sale, MAX(is_purchase) AS has_purchase
  FROM (
    SELECT party_name, 1 AS is_sale, 0 AS is_purchase FROM fact_sale WHERE year = ?
    UNION ALL
    SELECT party_name, 0 AS is_sale, 1 AS is_purchase FROM fact_purchase WHERE year = ?
  ) WHERE party_name IS NOT NULL AND trim(party_name) <> '' GROUP BY trim(party_name)
`, detectedYear, detectedYear)
for (const item of transactionParties) {
  const name = text(item.name)
  if (clientIdByName.has(name)) continue
  const id = `party-${createHash('sha1').update(name).digest('hex').slice(0, 12)}`
  clients.push({ id, name, businessNumber: '', contact: '', email: '', category: item.has_sale && item.has_purchase ? 'both' : item.has_purchase ? 'vendor' : 'customer', balance: 0 })
  clientIdByName.set(name, id)
}

const transactions = []
for (const item of rows('SELECT * FROM fact_sale WHERE year = ? ORDER BY txn_date, id', detectedYear)) {
  const supply = amount(item.supply); const vat = amount(item.vat); const total = amount(item.total)
  transactions.push({
    id: `sale-${item.id}`, date: text(item.txn_date), type: 'sale', clientId: clientIdByName.get(text(item.party_name)) || undefined,
    description: text(item.item_raw || item.product_name || item.account_name || '매출'), supplyAmount: supply, vat, total,
    status: item.settle_tx_id ? 'paid' : 'unpaid', method: paymentMethod(item.payment_method),
    evidence: item.approval_no ? 'tax-invoice' : 'none',
    journal: [{ account: '외상매출금', debit: total, credit: 0 }, { account: text(item.account_name) || '매출', debit: 0, credit: supply }, { account: '부가세예수금', debit: 0, credit: vat }],
    createdAt: text(item.created_at) || `${item.txn_date}T00:00:00+09:00`,
  })
}
for (const item of rows('SELECT * FROM fact_purchase WHERE year = ? ORDER BY txn_date, id', detectedYear)) {
  const supply = amount(item.supply); const vat = amount(item.vat); const total = amount(item.total)
  transactions.push({
    id: `purchase-${item.id}`, date: text(item.txn_date), type: 'purchase', clientId: clientIdByName.get(text(item.party_name)) || undefined,
    description: text(item.item_raw || item.product_name || item.account_name || '매입'), supplyAmount: supply, vat, total,
    status: item.settle_tx_id ? 'paid' : 'unpaid', method: paymentMethod(item.payment_method), evidence: 'tax-invoice',
    journal: [{ account: text(item.account_name) || '상품매입', debit: supply, credit: 0 }, { account: '부가세대급금', debit: vat, credit: 0 }, { account: '외상매입금', debit: 0, credit: total }],
    createdAt: text(item.created_at) || `${item.txn_date}T00:00:00+09:00`,
  })
}
for (const item of rows("SELECT * FROM fact_bank_tx WHERE substr(tx_date, 1, 4) = ? ORDER BY tx_date, id", String(detectedYear))) {
  const total = amount(item.amount); const incoming = text(item.direction) === 'in'
  transactions.push({
    id: `bank-${item.id}`, date: text(item.tx_date), type: incoming ? 'deposit' : 'withdrawal',
    description: [text(item.category), text(item.counterparty), text(item.memo)].filter(Boolean).join(' · '),
    supplyAmount: total, vat: 0, total, status: 'paid', method: 'bank', evidence: 'none',
    journal: incoming
      ? [{ account: '보통예금', debit: total, credit: 0 }, { account: '미확인입금', debit: 0, credit: total }]
      : [{ account: '미확인출금', debit: total, credit: 0 }, { account: '보통예금', debit: 0, credit: total }],
    createdAt: text(item.created_at) || `${item.tx_date}T00:00:00+09:00`,
  })
}

const invoices = []
const invoiceKeys = new Set()
for (const item of rows('SELECT * FROM tax_invoice ORDER BY write_date, id')) {
  const direction = text(item.direction) === 'purchase' ? 'purchase' : 'sales'
  const partyName = text(item.party_name || (direction === 'sales' ? item.buyer_name : item.supplier_name))
  const key = `${text(item.invoice_no)}|${text(item.write_date)}|${partyName}|${amount(item.total)}|${direction}`
  if (invoiceKeys.has(key)) continue
  invoices.push({
    id: `invoice-${item.id}`, invoiceNumber: text(item.invoice_no) || undefined,
    issueDate: text(item.write_date || item.issue_date), clientId: clientIdByName.get(partyName) || '',
    item: text(item.item_desc) || '세금계산서', supplyAmount: amount(item.supply), vat: amount(item.vat), total: amount(item.total),
    status: /sent|issued|발행|전송/i.test(text(item.status)) ? 'issued' : 'draft', direction,
  })
  invoiceKeys.add(key)
}

const sourceEmployees = rows('SELECT * FROM dim_employee ORDER BY code').map((item) => ({
  id: text(item.code), name: text(item.name), department: text(item.department), joinedAt: text(item.hire_date),
  baseSalary: amount(item.base_salary), allowance: 0, deduction: 0,
  active: /^(Y|1|재직|active)$/i.test(text(item.active)),
}))
const employeeKeys = new Set(sourceEmployees.map((item) => `${item.name}|${item.joinedAt}`))
const employees = [...sourceEmployees]
for (const item of previous?.employees || []) {
  const key = `${item.name}|${item.joinedAt}`
  if (!employeeKeys.has(key)) { employees.push(item); employeeKeys.add(key) }
}
const employeeIdByName = new Map(employees.map((item) => [item.name, item.id]))
const payrollRows = rows('SELECT * FROM fact_payroll ORDER BY period, id')
const payroll = payrollRows.length ? payrollRows.map((item) => ({
  id: `payroll-${item.id}`, month: text(item.period), employeeId: text(item.employee_code) || employeeIdByName.get(text(item.employee_name)) || '',
  gross: amount(item.gross_pay), deduction: amount(item.total_deduction), net: amount(item.net_pay), status: item.paid_date ? 'paid' : 'calculated',
})) : [...(previous?.payroll || [])]

const closings = []
for (let month = 1; month <= 12; month += 1) {
  const key = `${detectedYear}-${String(month).padStart(2, '0')}`
  const monthRows = transactions.filter((item) => item.date.startsWith(key))
  const revenue = monthRows.filter((item) => item.type === 'sale').reduce((sum, item) => sum + item.supplyAmount, 0)
  const expense = monthRows.filter((item) => item.type === 'purchase').reduce((sum, item) => sum + item.supplyAmount, 0)
  const outputVat = monthRows.filter((item) => item.type === 'sale').reduce((sum, item) => sum + item.vat, 0)
  const inputVat = monthRows.filter((item) => item.type === 'purchase').reduce((sum, item) => sum + item.vat, 0)
  if (monthRows.length) closings.push({ id: `closing-${key}`, month: key, revenue, expense, vatPayable: outputVat - inputVat, netIncome: revenue - expense, closedAt: `${key}-28T09:00:00+09:00` })
}

const tableCounts = rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(({ name }) => ({
  name, rows: Number(one(`SELECT COUNT(*) AS count FROM "${String(name).replaceAll('"', '""')}"`).count),
}))
const sourceRows = tableCounts.reduce((sum, item) => sum + item.rows, 0)
const state = {
  company, transactions, clients, invoices, employees, payroll, closings,
  migration: {
    source: '인비즈 경영관리 SQLite 복제본', sourceSha256, mappingVersion: 4, importedAt: new Date().toISOString(), fiscalYear: detectedYear,
    sourceTables: tableCounts.length, sourceRows, mappedTransactions: transactions.length, mappedClients: clients.length, mappedInvoices: invoices.length,
  },
}

writeFileSync(outputPath, JSON.stringify(state), 'utf8')
writeFileSync(manifestPath, JSON.stringify({ sourceSha256, importedAt: state.migration.importedAt, fiscalYear: detectedYear, sourceTables: tableCounts.length, sourceRows, tableCounts }, null, 2), 'utf8')
db.close()
console.log(JSON.stringify({ outputPath, bytes: Buffer.byteLength(JSON.stringify(state)), ...state.migration }))
