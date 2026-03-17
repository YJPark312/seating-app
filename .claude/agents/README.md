# SOD + ACE 에이전트 시스템

## 설계 원칙
- **SOD (Segregation of Duties)**: 기획/개발/검증/테스트/배포 직무 분리
- **ACE (Agentic Context Engineering)**: 프로젝트 경험이 플레이북에 누적되어 진화

## 에이전트 구성

| 에이전트 | SOD 역할 | ACE 역할 | 권한 |
|---------|---------|---------|------|
| orchestrator | 총괄 | 사이클 관리 | 읽기 + 에이전트 호출 |
| planner | 기획 | **Curator** (플레이북 관리) | 읽기 + playbook 쓰기 |
| developer | 개발 | **Generator** (작업 + 궤적) | 읽기 + 소스 쓰기 |
| reviewer | 검증 | **Reflector** (인사이트 추출) | 읽기 전용 |
| tester | 테스트 | 피드백 생성 | 읽기 + tests 쓰기 |
| deployer | 배포 | - | 읽기 + 실행 |

## 핵심 파일

```
.claude/
├── playbook.md          ← 누적 플레이북 (프로젝트 간 공유)
└── agents/
    ├── orchestrator.md
    ├── planner.md        ← Curator
    ├── developer.md      ← Generator
    ├── reviewer.md       ← Reflector
    ├── tester.md
    └── deployer.md
```

## ACE 진화 사이클

```
프로젝트 A                    프로젝트 B
  planner 읽기 ←── playbook ──→ planner 읽기
  developer 구현               developer 구현 (A의 교훈 활용)
  reviewer 분석                reviewer 분석
  planner delta ──→ playbook ←── planner delta
                   (계속 축적)
```

**핵심**: playbook.md가 프로젝트를 거듭할수록 풍부해져서 같은 실수를 반복하지 않음

## 사용 방법

```bash
# 전체 실행
"orchestrator로 [프로젝트 설명] 만들어줘"

# 단계별
"planner로 기획해줘"
"developer로 구현해줘"
"reviewer로 검증해줘"
"tester로 테스트해줘"
"deployer로 배포해줘"

# 플레이북 업데이트만
"planner로 리뷰 리포트의 delta 제안을 플레이북에 반영해줘"
```

## 산출물 구조

```
프로젝트/
├── docs/
│   ├── requirements.md     ← planner
│   ├── design.md           ← planner
│   ├── tasks.md            ← planner (developer가 상태 업데이트)
│   ├── dev-report.md       ← developer (실행 궤적 포함)
│   ├── review-report.md    ← reviewer (delta 제안 포함)
│   ├── test-report.md      ← tester (ACE 피드백 포함)
│   └── deploy-report.md    ← deployer
├── src/                    ← developer
└── tests/                  ← tester
```
