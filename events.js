// 외부 링크와 일정 시트 주소를 적는 파일이에요.
// 이 파일은 누구나 볼 수 있으니 비밀번호, API 키, 참가자 정보는 절대 적지 마세요.

// 1) 링크: 주소가 비어 있으면 화면에 "준비 중"으로 나와요.
const LINKS = {
  instagram: "https://www.instagram.com/songin.c",
  email: "mailto:songin.dev@gmail.com",
  donate: "https://qr.kakaopay.com/FCq3pDgNq", // 카카오페이 송금코드. 바꾸면 images/donate-qr.png도 새로 만들어야 해요
  coupang: ""    // 쿠팡 파트너스 링크
};

// 2) 일정: 구글 시트 "러닝 코치 사이트 일정 (공개용)"의 "일정" 탭에서 읽어와요.
//    일정을 바꿀 때는 이 파일이 아니라 시트를 고치면 돼요.
//    이 시트는 누구나 볼 수 있으니 신청자 이름이나 연락처는 적지 마세요.
const SCHEDULE_URL = "https://docs.google.com/spreadsheets/d/11G96jA4Kd1QQfSYRWsINm5_XkETPjsVFyW6lqF2M8Ns/gviz/tq?headers=1&gid=0";

// 3) 번개런 신청: apps-script/signup.gs를 웹 앱으로 배포하면 나오는 주소.
//    비어 있으면 신청 폼이 나오지 않아요.
const SIGNUP_URL = "https://script.google.com/macros/s/AKfycbxHwoMdPFKeWTvL0NnOhQ0EEZZQUlsnN1b0hrzUR5vcstzyEL9zDOoVErgiWOckmJv_Sg/exec";
