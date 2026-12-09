import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const root = resolve(fileURLToPath(new URL('../dist/', import.meta.url)))
const host = '127.0.0.1'
const port = Number(process.argv[2] || process.env.ACCOUNT_PROGRAM_PORT || 4173)
const privateDataRoot = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
const accountingDb = join(privateDataRoot, 'JeongsanON', 'data', 'accounting.db')
const businessTables = new Map([
  ['company_info', '회사 정보'], ['dim_account', '계정과목'], ['dim_bank_account', '계좌'], ['dim_card', '카드'],
  ['dim_department', '부서'], ['dim_employee', '직원'], ['dim_party', '거래처'], ['dim_product', '제품'],
  ['document', '서류·인증'], ['fact_bank_tx', '계좌 거래'], ['fact_card_tx', '카드 거래'], ['fact_expense', '지출'],
  ['fact_loan', '차입 거래'], ['fact_payroll', '급여'], ['fact_purchase', '매입'], ['fact_reading', '판독'],
  ['fact_receivable', '채권'], ['fact_rental', '임대'], ['fact_sale', '매출'], ['fact_severance', '퇴직금'],
  ['master_contract', '계약'], ['master_loan', '차입금'], ['master_product_mapping', '제품 매핑'],
  ['master_rnd_project', '국가 R&D'], ['report_biz_status', '경영 보고'], ['report_snapshot', '보고서 스냅숏'],
  ['report_template', '보고서 양식'], ['tax_invoice', '세금계산서'], ['calendar_event', '캘린더'],
])
const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

if (!existsSync(join(root, 'index.html'))) {
  console.error('dist/index.html이 없습니다. npm run build를 먼저 실행하세요.')
  process.exit(1)
}

function json(response, status, body) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.end(JSON.stringify(body, (_, value) => typeof value === 'bigint' ? Number(value) : Buffer.isBuffer(value) ? `[binary ${value.length} bytes]` : value))
}

function withDatabase(response, action) {
  if (!existsSync(accountingDb)) return json(response, 404, { error: '정산ON 원본 데이터베이스가 없습니다.' })
  const database = new DatabaseSync(accountingDb, { readOnly: true })
  try { action(database) } finally { database.close() }
}

createServer((request, response) => {
  const url = new URL(request.url || '/', `http://${host}:${port}`)
  const pathname = decodeURIComponent(url.pathname)
  if (pathname === '/api/source/summary') return withDatabase(response, (database) => {
    const tables = [...businessTables].map(([name, label]) => ({ name, label, rows: Number(database.prepare(`SELECT COUNT(*) AS count FROM "${name}"`).get().count) }))
    json(response, 200, { database: '정산ON 로컬 회계 DB', tables, totalRows: tables.reduce((sum, item) => sum + item.rows, 0) })
  })
  if (pathname === '/api/source/table') return withDatabase(response, (database) => {
    const table = url.searchParams.get('name') || ''
    if (!businessTables.has(table)) return json(response, 400, { error: '조회할 수 없는 테이블입니다.' })
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit') || 100)))
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0))
    const columns = database.prepare(`PRAGMA table_info("${table}")`).all().map((item) => String(item.name))
    const rows = database.prepare(`SELECT * FROM "${table}" LIMIT ? OFFSET ?`).all(limit, offset)
    const total = Number(database.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count)
    json(response, 200, { table, label: businessTables.get(table), columns, rows, total, limit, offset })
  })
  if (pathname === '/api/source/download') {
    if (!existsSync(accountingDb)) return json(response, 404, { error: '정산ON 원본 데이터베이스가 없습니다.' })
    response.setHeader('Content-Type', 'application/vnd.sqlite3')
    response.setHeader('Content-Disposition', 'attachment; filename="jeongsan-on-accounting.db"')
    response.setHeader('Cache-Control', 'no-store')
    return createReadStream(accountingDb).pipe(response)
  }
  const relative = normalize(pathname).replace(/^[/\\]+/, '')
  let file = resolve(root, relative)
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
  response.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Cache-Control', file.endsWith('index.html') || file.endsWith('sw.js') || file.endsWith('inviz-data.json') ? 'no-cache' : 'public, max-age=31536000, immutable')
  createReadStream(file).on('error', () => {
    response.statusCode = 500
    response.end('Internal Server Error')
  }).pipe(response)
}).listen(port, host, () => console.log(`정산ON: http://${host}:${port}`))
