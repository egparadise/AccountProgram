import { describe, expect, it } from 'vitest'
import { sampleState } from '../data/sample'
import { createIntegrationPackage, integrationReadiness } from './integrations'

describe('외부 연동 전단계', () => {
  it('인증정보 없이 데이터 준비 상태를 점검한다', () => {
    const result = integrationReadiness(sampleState)
    expect(result.total).toBe(5)
    expect(result.passed).toBeGreaterThan(0)
  })

  it('외부 전송 없이 버전이 지정된 연동 패키지를 만든다', () => {
    const result = createIntegrationPackage(sampleState)
    expect(result.schema).toBe('jeongsan-on.integration-preauth.v1')
    expect(result.transmission).toBe('none')
    expect(result.transactions.every((item) => item.date.startsWith(String(sampleState.company.fiscalYear)))).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/password|token|secret/i)
  })
})
