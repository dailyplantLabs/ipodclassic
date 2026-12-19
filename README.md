# iPod Classic — Multi-Streaming Web Player

실제 **iPod Classic (6/7세대)** 디자인과 클릭 휠 구동 방식을 웹으로 재현하고, **YouTube Music · Spotify · SoundCloud · Apple Music · Live Radio · 로컬 오디오 파일**을 연동해 사용할 수 있는 멀티 스트리밍 웹 플레이어입니다.

## 주요 기능

- **실제 iPod Classic 외관 & 모바일 풀스크린 모드**
  - 그라데이션과 불필요한 장식/각인을 배제한 플랫 매트 단색 바디 (실버, 스페이스 블랙, U2, 화이트)
  - 스마트폰(`768px` 미만)에서 웹 헤더·배경 여백 없이 화면 전체가 iPod Classic 기기로 동작
  - PWA `manifest.json` 지원 (홈 화면에 추가 시 `standalone` 모드로 실행)
- **오리지널 iPod Classic 구동 방식**
  - 회전식 클릭 휠 제스처 + Web Audio 기계식 클릭음 합성 + 모바일 햅틱 진동
  - `MENU` 길게 누르기: 최상단 메인 메뉴로 이동
  - `⏯` 길게 누르기: 잠자기 / 깨우기 (LCD 소등)
  - `⏮ / ⏭` 길게 누르기: 연속 되감기 / 빨리감기
  - 중앙 버튼 길게 누르기: **On-The-Go** 즉석 재생목록 추가 (3회 깜빡임 피드백)
  - 고속 휠 회전: 가속 스크롤 + 초성/알파벳(`A–Z`, `ㄱ–ㅎ`, `#`) 중앙 오버레이
  - `설정 → 백라이트` 타이머 (`항상 켬` / `15초` / `30초`)
  - 인스크린 클릭 휠 `A–Z` 문자 피커 검색
- **멀티 스트리밍 & 3D Cover Flow**
  - `설정 → 스트리밍 허브 열기` (또는 데스크톱 우측 허브 패널)
  - **YouTube Music / YouTube**: 검색, URL/플레이리스트 가져오기, IFrame 재생 + `/api/yt-audio/<id>` 자동 오디오 폴백
  - **Spotify**: 공개 URL 가져오기 + YouTube Music 전곡 브릿지 + 선택형 OAuth PKCE 연동
  - **SoundCloud**: 검색, URL 가져오기 및 프록시 스트리밍
  - **Apple Music**: iTunes 검색(`KR → US` 폴백), 30초 미리듣기 또는 YouTube Music 전곡 브릿지
  - **Live Radio**: SomaFM 5개 기본 채널 + Radio Browser 검색
  - **로컬 파일**: MP3, M4A, WAV, FLAC, OGG 드래그 앤 드롭 재생
  - `음악 → 앨범`, `스트리밍 서비스 → [서비스]`, 검색 결과의 **`Cover Flow로 자켓 보기`** 모두에서 정사각형 앨범 자켓과 3D 플립 Cover Flow 지원

## 실행 방법

### 1. 프론트엔드 빌드
```bash
npm install
npm run build
```

### 2. 서버 실행 (포트 `5185`)
```bash
pip install -r server/requirements.txt
python server/app.py
```
Windows에서는 `start_ipod.bat`을 더블클릭하면 바로 실행됩니다.

실행 후 브라우저에서 `http://127.0.0.1:5185`로 접속하세요.

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, `@phosphor-icons/react`
- **Backend**: Python 3.12, Flask, `yt-dlp`, `requests`
