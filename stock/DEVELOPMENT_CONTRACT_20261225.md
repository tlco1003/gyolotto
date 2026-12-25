# GYO Investment Engine 기존 개발 범위 보존 및 고도화 추가 실행 계약
2026-12-25 KST — 사용자의 추가 지시 원문 (기존 범위와 원장을 대체하지 않음).

기존 tlco1003/gyolotto/main의 전체 투자 엔진과 공개 라이브러리, 기존 로또 엔진을 보존한다. API 연결 및 데이터 수집 성공을 전체 투자 엔진 완성으로 판단하지 않는다.

1. 기존 32개 공개 엔진 함수의 실제 동작 및 회귀검사를 수행한다.
2. 실시간 캐시와 장기 역사 학습 데이터를 분리한다. 400일 캐시 제한을 장기 투자 연구 제한으로 사용하지 않는다.
3. 5종목 비교 제한을 전체 시장 자동 발굴 알고리즘의 최종 범위로 사용하지 않는다. 비용 제한 내에서 단계별 탐색 및 체크포인트를 구현한다.
4. 산업 성장곡선, 공급망 관계, 성장 가속도, 미래 기업 실적, DCF 및 역산 DCF를 실제 종목 선정 경로에 통합한다.
5. 은닉 마르코프 모델, 베이지안 우도 학습, 변화점 탐지, 생존 분석, 다중 시간축 분석 및 하방위험을 결합한다.
6. 매수 가격 범위, 진입 시점, 청산 조건, 투자 기간별 기대수익과 위험을 독립적으로 검증한다.
7. Qlib, hmmlearn, ML.js, PyPortfolioOpt 등 공개 엔진의 원본 코드와 라이선스를 조사하고 호환 가능한 계산 모듈을 실제 도입한다.
8. 전체 시장의 고정 종목 목록이 아닌 동적 종목 발굴 및 신규 성장 패턴 탐색을 구현한다.
9. 실제 데이터 학습과 합성 데이터 테스트를 구분하고, 학습 종목·검증 종목·검증 기간을 분리한다.
10. ADEV 연결은 기존 GYO 로컬 API를 호출하는 방식으로 진행하며 별도 투자 엔진을 중복 생성하지 않는다.
11. 기존 암호화 키를 유지하고 유료 API 전환이나 실제 주문은 별도 승인 없이 실행하지 않는다.
12. 구현·통합·테스트·검증·커밋·푸시 상태를 각각 기록하고 미완료 항목을 축소하거나 완료 처리하지 않는다.

기존 개발 원장을 유지하며 중단 지점부터 이어서 수행한다.

## 등록 시점의 실제 증거 및 다음 재개 위치
- 13:54 KST: Twelve Data 개인 무료 키 연결, MSFT 400개 일봉 HTTP 200. 기존 로컬 서버의 연구 경로이며 실시간 주문 불가. 400개는 현재 API 요청/캐시 정책이지 장기 연구 범위가 아니다.
- 14:03 KST: 원본 HEAD ccecd186aef37ef497e7477f09764b6b4244f3d5, 기존 공개 함수 32개 확인. 기존 단독 회귀 15개 및 별도 테스트는 존재하나 32개 전체 실제 함수 검증은 미완료.
- 사전 고정 독립 검증: 훈련 MSFT/JPM/XOM, 검증 AAPL/PG, 훈련 종료 2026-06-30, 검증 2026-07-01~2026-12-24, 왕복 체결 방식 기존 0.15% 수수료 설정. 결과를 확인한 뒤 종목 또는 기간 변경하지 않는다. 현재 계산 결과 미확정, 가격 수정 및 시점 과거 버전 불확실성을 유지한다.
- 자원 확인: 14:03 KST 가용 RAM 1.72GiB, 별도 WITH TOWN 운영 배포 실행 중. 기존 작업 중지 없이 계약만 등록하고 무거운 전체 검사·독립 전략 검증은 자원 안정 후 진행.
- ADEV Investment OS 데이터 등록은 확인, GYO 실행기 연결 미검증. 동일 로컬 API로 연동하며 기존 ADEV Core 작업 소유권 보존.
- 기존 키는 원문을 공개하거나 Git에 저장하지 않는다. 사용자 승인 없는 유료 전환과 실제 주문 금지. 공개 라이브러리 신규 도입은 원문·라이선스·의존성 검증 후.
- 상태: 계약 등록; 실제 32함수 검사, 장기 저장 및 발굴, 통합 계산/검증, 라이브러리 도입, ADEV 호출 연동은 미완료.

## 14:20 KST execution checkpoint
- Existing 32 public exports invoked with explicitly synthetic fixtures, including actual vendored indicator library. PID 19176: 33 named tests (one API surface contract + 32 function contracts) and the unchanged stock suite with 15 assertions: all pass (34 Node test entries). No engine source changed; this is behavioral regression, not evidence of investment performance.
- Preregistered five-symbol independent actual API replay PID 29068 HTTP 200, training 3/holdout 2, 123 intervals per holdout, no missing symbols, 4 new bounded requests; current adjusted snapshot only. Strategy did not beat both benchmarks on either held-out stock. Private report saved on notebook, SHA-256 4ee0b2eb8a3110834db47caca6776ec38291d2e2116a850fcc5257fb88ed181b. No raw price series or credentials committed. Trade readiness and historical vintage remain unverified.
- Next: separate long-history from current cache; build bounded market discovery with restart checkpoints. Do not tune the model on the revealed holdout and then claim an independent test.
