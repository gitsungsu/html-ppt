# html-ppt

HTML 기반 프레젠테이션 제작, **회사 PPTX/이미지 양식 학습**, **이미지 위 편집 가능한 SVG 도형·캡션 주석**, 그리고 **네이티브 PowerPoint(`.pptx`) 변환**을 통합 제공하는 에이전트 스킬 저장소입니다.

> **회사 보안·오프라인 PC 대응**: `learn-template.mjs`, `deck-ops.mjs`, `confirm-ui.mjs`, `slide-editor.mjs`는 외부 API·Python·PowerPoint COM 없이 **순수 Node.js 내장 모듈**만으로 동작합니다.

---

## 3개 스킬 비교

| 스킬 | 핵심 역할 | 주요 입력 | 주요 출력 | 추천 상황 |
| --- | --- | --- | --- | --- |
| **[`ppt-style-html`](.claude/skills/ppt-style-html/SKILL.md)** | 기획·시안 확정(Confirm UI), 회사 양식 학습/적용, 인터랙티브 HTML 덱 제작, 라이브 슬라이드 에디터(`도형·캡션`), 오프라인 번들·품질 검사 | 주제, 문서(`PDF`/`DOCX`/`XLSX`/`MD`/`URL`), 회사 `.pptx` 또는 슬라이드 이미지 | `deck.html`, 단일 오프라인 `.html`, 네이티브 `.pptx`, TTS/SRT/MP4 | 새 발표자료·사내 보고 장표를 처음부터 만들거나 회사 양식으로 일관되게 제작·편집할 때 |
| **[`html-ppt`](.claude/skills/html-ppt/SKILL.md)** | 완성된 HTML 슬라이드(`section.slide`)를 **편집 가능한 네이티브 PowerPoint 도형·텍스트 상자**로 변환 및 시각 비교 검증 | `deck.html` (선택: `--template master.pptx`) | `.pptx`, 원본/렌더 비교 리포트 | HTML로 만든 슬라이드를 PowerPoint에서 그대로 수정 가능한 `.pptx`로 내보낼 때 |
| **[`ppt-template-html`](.claude/skills/ppt-template-html/SKILL.md)** | 1개 이상 샘플 `.pptx`에서 마스터/레이아웃/폰트/색상/반복 로고를 추출해 `template-spec.json`으로 학습하고 Markdown을 HTML 슬라이드로 빌드 | 샘플 `.pptx` 1개+, 콘텐츠 `.md`, 이미지/CSV/XLSX | `template-spec.json`, `deck.html`, PowerPoint 비교 리포트 | 기존 PPTX 마스터 레이아웃과 HTML 결과를 픽셀·IoU 기준으로 정밀 비교해야 할 때 |

---

## 빠른 시작 (환경 구성)

```powershell
# 저장소 클론
git clone https://github.com/gitsungsu/html-ppt.git
cd html-ppt
```

- **무의존성 즉시 실행** (추가 설치 불필요):
  - `ppt-style-html/scripts/learn-template.mjs` (PPTX/이미지 양식 학습)
  - `ppt-style-html/scripts/deck-ops.mjs` (프로젝트 초기화 · 템플릿 관리/스캐폴딩)
  - `ppt-style-html/scripts/confirm-ui.mjs` (사전 시안 · 큰틀 편집 UI)
  - `ppt-style-html/scripts/slide-editor.mjs` (라이브 슬라이드 에디터 · `도형·캡션`)
- **선택 설치** (스크린샷 품질 검사 `check-starter.mjs` · `.pptx` 변환 `build_pptx.mjs` 사용 시):
  ```powershell
  # ppt-style-html 품질 검사 / 오프라인 번들
  cd .claude/skills/ppt-style-html/scripts
  npm install
  npx playwright install chromium

  # html-ppt 네이티브 PPTX 변환
  cd ../../html-ppt/scripts
  npm install
  ```

---

## 핵심 워크플로 사용법

### 1. 회사 PPTX / 이미지 양식 학습 (`learn-template.mjs`)

회사 `.pptx`나 슬라이드 이미지(`.png`/`.jpg`/`.webp`)를 **회사별 고유 `<id>`**로 독립 저장해 여러 회사의 로고·색상·폰트·골격을 섞이지 않게 관리합니다.

```text
.claude/skills/ppt-style-html/templates/local/decks/
├── decks_index.json          # 전체 등록 목록 (포터블 상대 경로)
├── tech-atelier-semicon/     # 기본 제공 샘플
├── company-a-report/         # A사 보고서 양식 (gitignored)
└── company-b-proposal/       # B사 제안서 양식 (gitignored)
```

```powershell
# ① 회사 PPTX 파일로 양식 학습 (ZIP/OOXML 직접 파싱 · 로고/배경 자동 추출)
node .claude/skills/ppt-style-html/scripts/learn-template.mjs pptx company-a sample1.pptx sample2.pptx --title "A사 보고서 양식"

# ② 슬라이드 이미지로 양식 학습 (+ 선택 로고 첨부)
node .claude/skills/ppt-style-html/scripts/learn-template.mjs image company-b slide1.png slide2.png --title "B사 제안서 양식" --logo logo.png
# AI Vision으로 references/ 확인 후 보정 JSON 반영
node .claude/skills/ppt-style-html/scripts/learn-template.mjs finalize company-b --spec refined.json

# ③ 등록 목록 확인 / 상세 조회 / 새 덱 뼈대 생성 / 기존 덱 적용 / 삭제
node .claude/skills/ppt-style-html/scripts/deck-ops.mjs template list
node .claude/skills/ppt-style-html/scripts/deck-ops.mjs template inspect company-a
node .claude/skills/ppt-style-html/scripts/deck-ops.mjs template scaffold company-a projects/new_report
node .claude/skills/ppt-style-html/scripts/deck-ops.mjs template apply company-a projects/new_report/deck.html
node .claude/skills/ppt-style-html/scripts/deck-ops.mjs template delete company-a
```

> **보안 안내**: 회사 PC에서 학습한 사내 템플릿(`templates/local/decks/*`)은 `.gitignore`에 의해 GitHub 업로드가 차단됩니다(기본 샘플 `tech-atelier-semicon`과 `decks_index.json`만 추적).

---

### 2. 사전 시안 · 큰틀 편집 (Confirm UI)

본 생성 전에 브라우저에서 **3가지 실시간 HTML 디자인 시안**과 **전체 슬라이드 큰틀**을 직접 수정하고 확정합니다.

```powershell
node .claude/skills/ppt-style-html/scripts/deck-ops.mjs init projects/my_deck --format ppt169
node .claude/skills/ppt-style-html/scripts/confirm-ui.mjs projects/my_deck
```

- **실시간 시안 & 컬러 토큰**: 3가지 방향을 실제 HTML 프리뷰로 비교하고 hex 토큰을 바로 조정
- **회사 양식 실시간 미리보기**: Step 2 `템플릿 적용` 드롭다운에서 학습된 회사 양식을 선택하면 프리뷰 카드 색감이 즉시 반영되고 `result.json`에 `template_tokens`가 저장됨 *(미선택 시 기존 자유 디자인 방식 그대로 유지)*
- **큰틀 보드(카드) / 표 보기 전환**: 슬라이드 순서 이동(`▲`/`▼`), 복제, 삭제, `+ 슬라이드 추가`
- **레이아웃 스켈레톤 & 이미지 첨부**: 8종 레이아웃 와이어프레임 미리보기, 슬라이드별 이미지 업로드(`images/` 저장, 충돌 시 `_2`/`_3` 자동 부여), SVG 도형·캡션 계획(`annotations_plan`) 입력

---

### 3. 이미지 위 SVG 도형 · 캡션 주석 & 라이브 슬라이드 에디터 (Live Slide Editor)

생성된 `deck.html`을 브라우저에서 열어 직접 편집하고, **첨부한 이미지 위에 SVG 도형과 짧은 용어·설명 캡션을 올려 편집**할 수 있습니다.

```powershell
node .claude/skills/ppt-style-html/scripts/slide-editor.mjs projects/my_deck/deck.html
```

- **좌측 썸네일 레일**: 슬라이드 순서 이동(`▲`/`▼`), 복제(`⧉`), 삭제(`✕`), `+ 슬라이드 추가`
- **`도형·캡션` 탭 (이미지 오버레이 스튜디오)**:
  - 이미지 업로드/교체 및 `.img-annot-stage` 컨테이너 자동 구성
  - 5종 주석 원클릭 추가: **강조 박스(`box`), 원형 강조(`circle`), 화살표(`arrow`), 번호 배지(`badge`), 단독 캡션 라벨(`caption`)**
  - **용어(Term) · 간단 설명(Explanation) · 번호 배지 · 색상 프리셋 · 선 굵기 · 점선 · 좌표/크기** 실시간 편집
  - 캔버스 위에서 **도형 핸들과 캡션 박스를 마우스 드래그**로 이동
- **100% PPTX 네이티브 분해 규격**: `<marker>`·`<filter>`·`<clipPath>` 없이 `rect`/`ellipse`/`circle`/`line`/`polygon`(화살촉)/`text`와 명시적 hex 색상, `data-allow-overlap="true"`, `data-annots-json` 메타데이터로 저장해 **재편집**과 **PowerPoint 네이티브 편집**을 모두 보장합니다. (캡션 기본 글자 크기: 용어 `17px` / 설명 `16px`)
- **`요소 편집` / `테마 토큰` / `AI 주석` 탭**: 텍스트·폰트·색상·전환 효과·발표자 노트 수정, AI 수정 주석(`live_editor/annotations.json`) 저장

---

### 4. 오프라인 번들 · 품질 검사 · 네이티브 PPTX 변환

```powershell
# ① 단일 오프라인 HTML 번들 생성 (이미지 인라인)
node .claude/skills/ppt-style-html/scripts/bundle-offline.mjs projects/my_deck/deck.html projects/my_deck/exports/my_deck.offline.html

# ② 오프라인 품질 검사 (겹침·오버플로우·대비 4.5:1·안전영역·PPTX 안전 색상)
node .claude/skills/ppt-style-html/scripts/check-starter.mjs projects/my_deck/exports/my_deck.offline.html projects/my_deck/check --slides 12 --offline

# ③ 네이티브 편집 가능 PowerPoint(.pptx) 내보내기
node .claude/skills/html-ppt/scripts/build_pptx.mjs projects/my_deck/deck.html projects/my_deck/exports/my_deck.pptx --hard-wrap
```

> 기존 회사 마스터 파일(`master.pptx`) 위에 얹어 내보낼 때는 `build_pptx.mjs`에 `--template master.pptx` 옵션을 추가하세요.

---

## 상세 문서 바로가기

- [`ppt-style-html` SKILL.md](.claude/skills/ppt-style-html/SKILL.md) — 전체 스튜디오 워크플로 및 명령어 요약
- [회사 양식 학습 가이드 (`template-learning.md`)](.claude/skills/ppt-style-html/references/template-learning.md) — PPTX/이미지 오프라인 학습, 다중 회사 분리, 보안 규칙
- [HTML 크래프트 & 이미지 SVG 주석 패턴 (`html-craft-and-interactions.md`)](.claude/skills/ppt-style-html/references/html-craft-and-interactions.md) — §2.C.3 `.img-annot-stage` 규격 및 인터랙션 위젯
- [라우트 패리티 (`workflows-parity.md`)](.claude/skills/ppt-style-html/references/workflows-parity.md) — Beautify, Image-to-Deck, 템플릿, 편집 워크플로
- [`html-ppt` SKILL.md](.claude/skills/html-ppt/SKILL.md) — HTML → 네이티브 PPTX 변환 및 비교 도구
- [`ppt-template-html` 설명서](.claude/skills/ppt-template-html/설명서.md) — 샘플 PPTX 정밀 학습 및 PowerPoint 비교 안내
