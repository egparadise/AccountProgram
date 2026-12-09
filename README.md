# 정산ON — 회계 정산 프로그램

WEHAGO 홈피스의 공개 화면과 이 PC에 설치된 더존 로컬 에이전트를 REA로 분석한 뒤, 확인된 회계 업무 흐름을 독립적으로 재구현한 로컬 우선 웹 앱입니다. 원 서비스의 코드나 비공개 API를 포함하지 않습니다.

## 구현 기능

- 경영 대시보드: 매출, 비용, 손익, 미수금, 월별 추이
- 거래·전표: 매입/매출/경비/입출금, 증빙·결제 상태, 복식부기 자동 분개
- 월 정산: 손익, 부가세, 채권·채무 점검, 월 마감 및 취소
- 세금계산서: 매출/매입 계산서 작성과 발행·수금 상태
- 인사·급여: 직원 등록, 월 급여 계산, 지급 완료
- 거래처: 매출처/매입처 정보와 잔액 관리
- 보고서: 손익계산서, 부가세 요약, 합계잔액시산표, CSV 내보내기
- SmartA 업무: 분개장, 계정별·거래처원장, 현금출납장, 확인된 더존 메뉴 코드 대응표, 공식 WDB 백업 검증·다운로드
- 외부 연동 전단계: 홈택스·전자세금계산서·은행/CMS·법인카드·원천세 데이터 사전검증과 전송 전 JSON 생성(인증·전송 없음)
- 확장 회계: 고정자산 정액법 월할상각·결산전표, 재무상태표·상세 손익·현금흐름, 부서/프로젝트 원가배부, 예산 대비 실적, 부가세 부속서류 CSV
- 회사 원본 데이터: 인비즈 SQLite 복제본의 매출·매입·계좌·계산서·직원·거래처·계정·계약·문서·R&D 조회와 DB 백업
- PWA: 설치 가능한 독립 창, 앱 셸 오프라인 캐시

핵심 화면 상태는 브라우저 `localStorage`에, 전체 회사 원본 복제본은 `%LOCALAPPDATA%\JeongsanON\data\accounting.db`에 저장됩니다. WEHAGO 공식 암호화 백업은 `%LOCALAPPDATA%\JeongsanON\imports\wehago`에서 Git과 분리해 보관합니다. 로컬 단일 사용자 용도이며, 실제 세무 신고나 외부기관 제출 기능에는 별도 인증과 검증이 필요합니다.

## 실행

```bash
npm install
npm run dev
```

프로덕션 빌드와 테스트:

```bash
npm test
npm run build
npm run preview
```

기본 개발 주소는 `http://localhost:4173`입니다.

Windows에서는 `Start-AccountProgram.ps1`을 실행하면 빌드된 앱의 로컬 서버가 숨김으로 시작되고 Chrome 앱 창이 열립니다. 바탕화면 바로가기도 이 실행기를 사용합니다.

인비즈 경영관리의 최신 데이터를 다시 반입하고 빌드하려면 다음을 실행합니다. 원본 DB는 수정하지 않고 SQLite 온라인 백업으로 복제되며, 실데이터 파일은 Git에서 제외됩니다.

```powershell
.\scripts\Import-InvizData.ps1
```

## 구조

- `src/lib/accounting.ts`: 부가세, 자동 분개, 월 집계, 시산표, 분개장·계정원장·현금출납장
- `src/store.tsx`: 로컬 영속 상태와 도메인 액션
- `src/App.tsx`: 업무 화면과 입력 흐름
- `src/data/sample.ts`: 비식별 샘플 데이터
- `scripts/import-inviz.mjs`: 인비즈 DB를 정산ON 핵심 모델로 변환
- `scripts/Import-InvizData.ps1`: 원본 스냅숏·변환·빌드 자동화
- `scripts/serve.mjs`: 로컬 전용 원본 DB·WEHAGO 백업 검증 API와 정적 서버
- `public/manifest.webmanifest`, `public/sw.js`: PWA 설치 및 오프라인 셸

상세한 역공학 근거와 기능 매핑은 별도 Obsidian 분석 문서에 있습니다.

기능 동등성의 현재 상태와 다음 구현 순서는 [`docs/SMARTA-기능동등성-로드맵.md`](docs/SMARTA-기능동등성-로드맵.md)에 구분해 기록합니다.
