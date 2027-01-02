# 가족 나들이 전용 Cloudflare Worker

기존 정부지원금 Worker `benefit-worker-test`와 분리된 신규 Worker입니다. 기존 index.html의 내용 및 기존 서버를 변경하지 않습니다.

## 배포 설정
- GitHub repository: `cansin320-sys/our-family-app`
- Production branch: `main` (초기 연결 화면이 지정한 기본 브랜치; 별도 family-outings 폴더만 사용)
- Root directory: `family-outings`
- Worker name: `family-outings-api` (wrangler.json 이름과 일치)
- Build command: `node --test worker.test.mjs`
- Deploy command: `npx wrangler deploy`

새 Worker 생성 후 Settings → Variables and Secrets → Add → Secret → name `SEOUL_API_KEY`. 서울시에서 이미 발급받은 실제 인증키를 새 Worker에 한 번 입력합니다. 키 재발급, 채팅 전송, GitHub 저장은 하지 않습니다. 기존 Worker의 설정·키는 변경하지 않습니다.

## 검증
1. 신규 Worker 루트에서 `{"status":"OK","service":"family-outings"}`.
2. `/api/outings?check=1`: 실제 키 성공, 공식 데이터 1건의 표본 수신 및 총 건수. 응답에 키는 포함되지 않습니다.
3. `/api/outings?district=성북구&from=2027-01-03&to=2027-01-10&limit=5`: 실제 지역/기간 조회, 원본 건수 및 조회 결과 대조. 
4. 기존 benefit Worker의 `/services?page=1&perPage=5` 조회 정상 여부 확인.
5. 위 시험을 모두 통과한 뒤에만 앱 index.html의 가족 나들이 연결을 수정.
6. 앱의 다른 메뉴, 기존 정부지원금 데이터 캐시와 동작은 보존.

공식 자료: https://data.seoul.go.kr/dataList/OA-15486/S/1/datasetView.do?tab=A
서울 열린데이터광장 공식 API는 HTTP 8088 주소를 안내하므로 새 Worker의 실제 외부 통신 여부는 배포 후 확인해야 합니다. 로컬 테스트는 모의 API를 사용합니다.
Cloudflare 공식 문서: https://developers.cloudflare.com/workers/ci-cd/builds/ 및 https://developers.cloudflare.com/workers/configuration/secrets/

테스트: `node --test worker.test.mjs` (Node.js 24 로컬 테스트 9개 통과).
