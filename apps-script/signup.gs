// 번개런 신청을 받아 비공개 시트에 저장하고 인원을 세는 프로그램
// "번개런 신청자 (비공개)" 시트의 확장 프로그램 > Apps Script에 붙여넣어 사용
// 처음 한 번 setup을 실행하고, 웹 앱으로 배포해 나온 주소를 events.js의 SIGNUP_URL에 넣기

const SCHEDULE_ID = "11G96jA4Kd1QQfSYRWsINm5_XkETPjsVFyW6lqF2M8Ns"; // 공개 일정 시트
const SHEET_NAME = "신청자";
const HEADER = ["신청 시각", "번개런 날짜", "번개런 이름", "이름", "연락처", "개인정보 동의"];
const DEFAULT_CAPACITY = 10;
const TIME_ZONE = "Asia/Seoul";

// ---------- 처음 한 번 실행 ----------
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty("SHEET_ID", book.getId());

  const sheet = book.getSheetByName(SHEET_NAME) || book.insertSheet(SHEET_NAME, 0);
  // 전화번호의 맨 앞 0과 날짜 모양이 바뀌지 않게 모두 글자로 저장
  sheet.getRange(1, 1, sheet.getMaxRows(), HEADER.length).setNumberFormat("@");
  sheet.getRange(1, 1, 1, HEADER.length).setValues([HEADER]).setFontWeight("bold");
  sheet.setFrozenRows(1);

  // 매일 새벽, 끝난 번개런의 신청자 정보를 지움
  ScriptApp.getProjectTriggers()
    .filter((trigger) => trigger.getHandlerFunction() === "deletePastSignups")
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger("deletePastSignups").timeBased().everyDays(1).atHour(4).inTimezone(TIME_ZONE).create();

  readRuns(); // 일정 시트를 읽을 수 있는지 확인
  sendMail("[번개런] 알림 시험", "신청이 들어오면 이 주소로 알려드려요.");
}

// ---------- 사이트에서 부르는 곳 ----------
// 번개런별 신청 인원과 정원만 돌려줌. 이름과 연락처는 내보내지 않음
function doGet(e) {
  const signups = readSignups();
  const runs = {};
  for (const run of readRuns()) {
    if (run.date < today() || runs[run.date]) continue;
    runs[run.date] = { count: countFor(signups, run.date), capacity: run.capacity };
  }

  const json = JSON.stringify({ runs });
  const callback = (e && e.parameter && e.parameter.callback) || "";
  if (/^[A-Za-z_]\w{0,40}$/.test(callback)) {
    return ContentService.createTextOutput(`${callback}(${json})`).setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return toJson({ runs });
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const answer = signUp(data);
    if (answer.result === "ok") notifyCoach(data.date, answer);
    return toJson(answer);
  } catch (error) {
    console.error(error);
    return toJson({ result: "error" });
  }
}

function signUp(data) {
  if (data.website) return { result: "invalid" }; // 사람 눈에 안 보이는 칸. 채워져 있으면 자동 프로그램

  // 맨 앞의 = + - @ 는 시트가 수식으로 읽을 수 있어 뺌
  const name = String(data.name || "").replace(/\s+/g, " ").trim().replace(/^[=+\-@'\s]+/, "");
  const digits = String(data.phone || "").replace(/\D/g, "");
  if (!name || name.length > 20 || !/^01[016789]\d{7,8}$/.test(digits) || data.agree !== true) {
    return { result: "invalid" };
  }
  const phone = digits.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");

  // 한 번에 한 명씩 처리해야 동시에 신청해도 정원을 넘지 않음
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const run = readRuns().find((item) => item.date === data.date);
    if (!run || run.date < today() || run.status !== "접수 중") return { result: "closed" };

    const signups = readSignups();
    const count = countFor(signups, run.date);
    const capacity = run.capacity;
    if (signups.some((row) => row[1] === run.date && row[4] === phone)) return { result: "duplicate", count, capacity };
    if (count >= capacity) return { result: "full", count, capacity };

    const sheet = signupSheet();
    const now = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd HH:mm:ss");
    writeRows(sheet, sheet.getLastRow() + 1, [[now, run.date, run.name, name, phone, "동의"]]);
    return { result: "ok", count: count + 1, capacity };
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

// ---------- 코치에게 이메일 알림 ----------
// 이름과 연락처는 넣지 않음. 메일은 자동 삭제되지 않아 개인정보가 계속 남기 때문
function notifyCoach(date, { count, capacity }) {
  try {
    const [, month, day] = date.split("-").map(Number);
    const full = count >= capacity ? " 정원 마감" : "";
    sendMail(
      `[번개런] ${month}월 ${day}일 신청 ${count}/${capacity}명${full}`,
      `${month}월 ${day}일 번개런에 새 신청이 들어왔어요.\n현재 ${count} / ${capacity}명${full ? "으로 정원이 찼어요" : "이에요"}.\n\n` +
      `신청자 확인: ${signupSheet().getParent().getUrl()}`
    );
  } catch (error) {
    console.error("알림 메일을 보내지 못함:", error); // 메일이 안 가도 신청은 그대로 저장됨
  }
}

// 이 프로그램을 배포한 구글 계정으로 보냄
function sendMail(subject, body) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, body);
}

// ---------- 끝난 번개런의 신청자 정보 삭제 (매일 새벽 자동 실행) ----------
function deletePastSignups() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = signupSheet();
    const rows = readSignups();
    const keep = rows.filter((row) => row[1] >= today());
    if (keep.length === rows.length) return;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADER.length).clearContent();
    if (keep.length > 0) writeRows(sheet, 2, keep);
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

// ---------- 작은 도우미 ----------
function today() {
  return Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
}

function signupSheet() {
  const id = PropertiesService.getScriptProperties().getProperty("SHEET_ID");
  return SpreadsheetApp.openById(id).getSheetByName(SHEET_NAME);
}

// 신청자 줄만 읽음. 날짜가 빈 줄은 건너뜀
function readSignups() {
  const sheet = signupSheet();
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADER.length).getDisplayValues().filter((row) => row[1]);
}

function countFor(signups, date) {
  return signups.filter((row) => row[1] === date).length;
}

function writeRows(sheet, startRow, rows) {
  const missing = startRow + rows.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  sheet.getRange(startRow, 1, rows.length, HEADER.length).setNumberFormat("@").setValues(rows);
}

// 공개 일정 시트에서 번개런만 읽음
function readRuns() {
  const rows = SpreadsheetApp.openById(SCHEDULE_ID).getSheetByName("일정").getDataRange().getDisplayValues();
  const header = rows[0].map((text) => text.trim());
  const cell = (row, name) => String(row[header.indexOf(name)] || "").trim();

  return rows.slice(1).filter((row) => cell(row, "종류") === "번개런").map((row) => {
    const parts = cell(row, "날짜").match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/);
    const capacity = parseInt(cell(row, "정원"), 10);
    return {
      date: parts ? `${parts[1]}-${parts[2].padStart(2, "0")}-${parts[3].padStart(2, "0")}` : "",
      name: cell(row, "이름") || "무료 번개런",
      status: cell(row, "접수 상태"),
      capacity: capacity >= 0 ? capacity : DEFAULT_CAPACITY
    };
  }).filter((run) => run.date);
}

function toJson(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
