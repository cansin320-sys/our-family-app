# 어린이집 운영 현황 (검증용, 미배포)
- 기존 main에는 적용하지 않음. 지도 검색 링크는 유지하고 공식 정보는 별도 목록.
- 후보 Worker는 대화에 전달된 정부지원금 코드를 복원한 것. 현재 실제 배포 코드와 일치 여부 미확인. 기존 Worker 원본을 확인한 뒤 **childcare-route.mjs**를 추가하고 기존 fetch 분기에 /childcare만 연결할 것. 가족나들이 기능이나 다른 경로는 변경하지 말 것.
- 기존 BENEFIT_API_KEY 및 SEOUL_API_KEY 유지. 새 키 발급, 키 값 공개 금지. 서울시 문서의 Open API 호출 주소는 HTTP이므로 인증키의 전송 보호 여부에 유의할 것. 실제 기존 키 호환/Cloudflare 외부 호출 검증 전.
- 서울시 API: https://data.seoul.go.kr/dataList/OA-20300/S/1/datasetView.do?tab=A ; 성북구: https://data.seoul.go.kr/dataList/OA-20308/S/1/datasetView.do?tab=A
- 상태 항목 CRSTATUSNAME. 정상→운영 중, 공식 자료 설명에 명시된 휴지→휴원, 폐지→폐원; 실제 전체 반환 문자열은 미검증. 개원 전은 정확한 값 확인 전 미확인으로 분류. 날짜로 운영상태를 추정하지 않음.
- 서울 열린데이터광장 이용허락범위 제한 없음으로 표시됨. 서울 데이터 허브와 조건 차이를 확인 후 배포. 출처 및 DATASTDRDT 기준일 표시.
- 테스트: node cloudflare/childcare.test.mjs (모의 응답).
- 배포 전: Worker 원본 확인 및 백업; 기존 운영 중인 경로 비교; 비공개 테스트에서 실제 어린이집 응답 형식/키 호환/운영 상태 원문 검증; 정부지원금 기존 경로 회귀 테스트; 앱 휴대폰 검증; 성공 후 main 반영.
