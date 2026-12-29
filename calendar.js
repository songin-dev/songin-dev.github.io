// 구글 시트의 일정을 읽어 달력과 안내 카드를 그리는 파일

const TYPE_NAME = { run: "번개런", class: "정규 클래스" };
// 이 접수 상태일 때는 신청 버튼을 숨김
const CLOSED_STATUS = ["신청 대기", "접수 마감"];
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// 한국 시간 기준 오늘 날짜 ("2027-01-09" 형태)
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());

// 시트에서 읽은 일정과 불러오기 상태: "loading" → "ready" 또는 "error"
let events = [];
let status = "loading";

// ---------- 지난번에 받은 내용 기억하기 ----------
// 다시 방문했을 때 바로 보여주려고 브라우저에 저장. 일정과 인원수만 넣고 개인정보는 넣지 않음
function saveCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ time: Date.now(), data }));
  } catch { /* 저장을 막아둔 브라우저에서는 그냥 넘어감 */ }
}

function loadCache(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    const isFresh = saved && Date.now() - saved.time < 24 * 60 * 60 * 1000; // 하루 지난 것은 쓰지 않음
    return isFresh ? saved.data : null;
  } catch {
    return null;
  }
}

// ---------- 구글 시트 읽기 ----------
// 시트를 <script>로 불러옴. fetch는 index.html을 파일로 직접 열면 구글이 막기 때문
// 결과는 첫 줄이 칸 이름인 2차원 배열
function fetchSheetRows() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const timer = setTimeout(() => reject(new Error("일정 시트 응답이 너무 늦음")), 10000);

    window.onScheduleLoaded = (response) => {
      clearTimeout(timer);
      if (response.status === "error") return reject(new Error("일정 시트를 읽을 수 없음"));
      const { cols, rows } = response.table;
      resolve([
        cols.map((col) => (col.label || "").trim()),
        // f는 시트에 보이는 글자, v는 원래 값. 빈칸은 null로 옴
        ...rows.map((row) => row.c.map((cell) => String(cell?.f ?? cell?.v ?? "").trim()))
      ]);
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error("일정 시트에 연결할 수 없음"));
    };
    script.src = `${SCHEDULE_URL}&tqx=responseHandler:onScheduleLoaded`;
    document.head.append(script);
  });
}

// "2027-1-9", "2027. 1. 9" → "2027-01-09". 없는 날짜면 null
function normalizeDate(text) {
  const match = text.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// 매주 이어지는 일정의 날짜들. "반복 종료일"까지 7일 간격으로 펼치고 "쉬는 날"은 뺌
function repeatDates(start, endText, skipText) {
  const end = normalizeDate(endText);
  if (!end) return [start];
  const skipped = (skipText.match(/\d{4}\D+\d{1,2}\D+\d{1,2}/g) || []).map(normalizeDate);
  const [year, month, day] = start.split("-").map(Number);
  const dates = [start];
  // 종료일을 잘못 적어도 끝없이 늘어나지 않게 1년(53번)까지만
  for (let week = 1; week < 53; week++) {
    const next = new Date(year, month - 1, day + week * 7);
    const date = normalizeDate(`${next.getFullYear()}-${next.getMonth() + 1}-${next.getDate()}`);
    if (date > end) break;
    dates.push(date);
  }
  return dates.filter((date) => !skipped.includes(date));
}

// 시트의 줄을 일정으로 바꿈. 종류나 날짜가 잘못된 줄은 건너뜀
function toEvents(rows) {
  const header = rows[0];
  if (!header.includes("종류") || !header.includes("날짜")) throw new Error("일정 시트의 첫 줄을 읽을 수 없음");

  return rows.slice(1).flatMap((row) => {
    const cell = (name) => row[header.indexOf(name)] || "";
    // "출강"은 예전 이름. 시트에 남아 있어도 정규 클래스로 읽음
    const typeName = cell("종류") === "출강" ? TYPE_NAME.class : cell("종류");
    const type = Object.keys(TYPE_NAME).find((key) => TYPE_NAME[key] === typeName);
    const date = normalizeDate(cell("날짜"));
    if (!type || !date) return [];

    const link = cell("신청 링크");
    // 번개런은 신청을 날짜마다 따로 받으므로 반복하지 않음
    const dates = type === "class" ? repeatDates(date, cell("반복 종료일"), cell("쉬는 날")) : [date];
    return dates.map((date) => ({
      type,
      date,
      time: cell("시간") || "시간 미정",
      title: cell("이름") || (type === "run" ? "무료 번개런" : "정규 클래스"),
      place: cell("장소") || "장소 미정",
      schedule: cell("스케줄"),
      signup: cell("접수 상태"),
      link: /^https?:\/\//i.test(link) ? link : ""
    }));
  });
}

async function loadEvents() {
  const cached = loadCache("schedule");
  if (cached) showEvents(cached);

  try {
    const latest = toEvents(await fetchSheetRows());
    saveCache("schedule", latest);
    // 기억해 둔 것과 같으면 화면을 다시 그리지 않음
    if (JSON.stringify(latest) !== JSON.stringify(cached)) showEvents(latest);
  } catch (error) {
    console.error("일정을 불러오지 못함:", error);
    if (cached) return; // 지난번 일정이라도 보여주는 편이 나음
    status = "error";
    renderCard();
  }
}

function showEvents(newEvents) {
  events = newEvents;
  status = "ready";
  chooseNextEvent();
  refreshCard();
  renderCalendar();
}

// 카드에 먼저 보여줄 일정을 정함. 방문자가 날짜나 달을 바꿨거나 신청 폼을 쓰는 중이면 그대로 둠
function chooseNextEvent() {
  nextEvent = findNextEvent();
  if (document.querySelector("#event-card .signup")) return;
  if (!touched || !selectedDate) selectedDate = nextEvent ? nextEvent.date : null;
  if (!touched && selectedDate) [viewYear, viewMonth] = selectedDate.split("-").map(Number);
}

// 신청 폼을 쓰는 중이면 적던 내용이 지워지지 않게 카드를 그대로 둠
function refreshCard() {
  if (!document.querySelector("#event-card .signup")) renderCard();
}

// ---------- 다음 일정 고르기 ----------
// 지금 신청할 수 있는 일정: 접수 중이고, 신청 링크나 신청 폼이 있음
function isOpen(event) {
  return signupStatus(event) === "접수 중" && Boolean(event.link || usesSignupForm(event));
}

function isClosed(event) {
  return signupStatus(event) === "접수 마감";
}

// 신청할 수 있는 가장 가까운 일정. 없으면 가장 가까운 번개런, 그것도 없으면 가장 가까운 정규 클래스
function findNextEvent() {
  const upcoming = events
    .filter((event) => event.date >= today)
    // 날짜순, 같은 날이면 번개런부터
    .sort((a, b) => a.date.localeCompare(b.date) || (a.type === "run" ? 0 : 1) - (b.type === "run" ? 0 : 1));
  return upcoming.find(isOpen) || upcoming.find((event) => event.type === "run") || upcoming[0] || null;
}

let nextEvent = null;

// 화면의 현재 상태: 고른 날짜와 보고 있는 달
let selectedDate = null;
let [viewYear, viewMonth] = today.split("-").map(Number);
let touched = false; // 방문자가 달력을 눌렀는지

// ---------- 작은 도우미 ----------
function addElement(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  parent.append(element);
  return element;
}

// 주소가 있으면 링크로, 없으면 "준비 중"으로 표시
function setLink(element, url, emptyText) {
  if (!url) {
    element.textContent = emptyText;
    element.classList.add("is-empty");
    return;
  }
  element.href = url;
  if (url.startsWith("http")) {
    element.target = "_blank";
    element.rel = "noopener";
  }
}

// 시트에 적은 접수 상태를 작은 표시로 보여줌. 지난 일정이거나 비어 있으면 생략
function addStatus(parent, event) {
  const text = signupStatus(event);
  if (!text || event.date < today) return;
  const badge = addElement(parent, "span", "status", text);
  if (text === "접수 중") badge.classList.add("status-open");
  if (text === "접수 마감") badge.classList.add("status-closed");
}

function formatDate(date) {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${month}월 ${day}일 ${weekday}요일`;
}

// ---------- 왼쪽 안내 카드 ----------
function renderCard() {
  const card = document.getElementById("event-card");
  card.replaceChildren();

  if (status === "loading") {
    addElement(card, "p", "card-title", "일정을 불러오고 있어요");
    return;
  }

  if (status === "error") {
    addElement(card, "p", "card-title", "일정을 불러오지 못했어요");
    addElement(card, "p", "card-info", "잠시 후 새로고침하거나 인스타그램에서 확인해 주세요.");
    setLink(addElement(card, "a", "card-button", "인스타그램 보기"), LINKS.instagram, "인스타그램 준비 중");
    return;
  }

  if (!selectedDate) {
    addElement(card, "p", "card-title", "다음 일정을 준비하고 있어요");
    addElement(card, "p", "card-info", "새 소식은 인스타그램에서 먼저 알려드릴게요.");
    setLink(addElement(card, "a", "card-button", "인스타그램 보기"), LINKS.instagram, "인스타그램 준비 중");
    return;
  }

  const isNext = nextEvent && selectedDate === nextEvent.date;
  addElement(card, "p", "card-date", (isNext ? (isOpen(nextEvent) ? "지금 신청 가능 · " : "다음 일정 · ") : "") + formatDate(selectedDate) + (HOLIDAYS[selectedDate] ? ` · ${HOLIDAYS[selectedDate]}` : ""));

  const dayEvents = events.filter((event) => event.date === selectedDate);
  if (dayEvents.length === 0) {
    addElement(card, "p", "card-title", "일정이 없는 날이에요");
    addElement(card, "p", "card-info", "번개런이나 정규 클래스가 적힌 날짜를 눌러보세요.");
    return;
  }

  // 같은 날 일정이 여러 개면 번개런부터
  dayEvents.sort((a, b) => (a.type === "run" ? 0 : 1) - (b.type === "run" ? 0 : 1));

  for (const event of dayEvents) {
    addElement(card, "p", "card-title", event.title);
    addElement(card, "p", "card-info", `${event.time} · ${event.place}`);
    addStatus(card, event);
    if (event.schedule) addElement(card, "p", "card-schedule", event.schedule);

    if (event.date < today) {
      addElement(card, "p", "card-info", "지난 일정이에요.");
      continue;
    }
    const countText = signupCountText(event) || signupCountPlaceholder(event);
    if (countText) addElement(card, "p", "card-info card-count", countText);

    if (usesSignupForm(event) && signupStatus(event) === "접수 중") {
      addSignupButton(card, event);
      continue;
    }
    // 접수 상태를 적었으면 "신청 링크 준비 중" 대신 그 상태만 보여줌
    if (CLOSED_STATUS.includes(event.signup) || (event.signup && !event.link)) continue;
    const buttonText = event.type === "class" ? "클래스 신청 페이지로" : "번개런 신청하기";
    setLink(addElement(card, "a", "card-button", buttonText), event.link, "신청 링크 준비 중");
  }
}

// ---------- 달력 ----------
function renderCalendar() {
  document.getElementById("month-title").textContent = `${viewYear}년 ${viewMonth}월`;
  const days = document.getElementById("days");
  days.replaceChildren();

  // 일요일을 첫 칸으로: 1일 앞에 필요한 빈칸 수
  const blanks = new Date(viewYear, viewMonth - 1, 1).getDay();
  const lastDay = new Date(viewYear, viewMonth, 0).getDate();
  for (let i = 0; i < blanks; i++) addElement(days, "span");

  for (let day = 1; day <= lastDay; day++) {
    const date = `${viewYear}-${String(viewMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dayEvents = events.filter((event) => event.date === date);
    const types = ["run", "class"].filter((type) => dayEvents.some((event) => event.type === type));
    // 그날 일정이 모두 마감이면 빨간 테두리, 하나라도 남았으면 남은 일정의 색
    const openEvents = dayEvents.filter((event) => !isClosed(event));
    const isDayClosed = dayEvents.length > 0 && openEvents.length === 0;
    const colorType = types.find((type) => openEvents.some((event) => event.type === type));

    const button = addElement(days, "button", "day");
    button.type = "button";
    button.dataset.date = date;
    if (isDayClosed) button.classList.add("day-closed");
    else if (colorType) button.classList.add(`day-${colorType}`);
    // 일요일과 공휴일은 빨강, 토요일은 파랑. 토요일이 공휴일이면 빨강
    const holiday = HOLIDAYS[date];
    const weekday = (blanks + day - 1) % 7;
    if (holiday || weekday === 0) button.classList.add("day-holiday");
    else if (weekday === 6) button.classList.add("day-saturday");
    if (date < today) button.classList.add("day-past");
    if (date === today) button.setAttribute("aria-current", "date");
    button.setAttribute("aria-pressed", String(date === selectedDate));

    const label = types.map((type) => TYPE_NAME[type]).join("·");
    button.setAttribute("aria-label", [formatDate(date), holiday, label || "일정 없음", isDayClosed && "접수 마감"].filter(Boolean).join(" "));
    addElement(button, "span", "day-number", String(day));
    if (holiday) addElement(button, "span", "holiday-name", holiday);
    // 같은 날 둘 다 있으면 칸이 좁아 "번개런"과 "정규"로 줄임
    if (label) addElement(button, "span", "day-label", types.length > 1 ? "번개런 정규" : label);

    button.addEventListener("click", () => {
      selectDate(date);
      if (types.length > 0) showCard();
    });
  }

  renderMonthList();
}

// 날짜를 골라 카드를 바꿈. 달력은 새로 그리지 않고 선택 표시만 옮김 (키보드 위치 유지)
function selectDate(date) {
  touched = true;
  selectedDate = date;
  renderCard();
  const days = document.getElementById("days");
  days.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  days.querySelector(`[data-date="${date}"]`)?.setAttribute("aria-pressed", "true");
}

// 안내 카드가 화면 밖에 있거나 잘려 보이면 카드로 이동. 다 보이면 그대로 둠
function showCard() {
  const card = document.getElementById("event-card");
  const { top, bottom } = card.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight) card.scrollIntoView({ block: "start" });
}

// ---------- 달력 아래 일정 목록 ----------
function renderMonthList() {
  const list = document.getElementById("month-list");
  list.replaceChildren();
  if (status !== "ready") return;

  const month = `${viewYear}-${String(viewMonth).padStart(2, "0")}`;
  const allEvents = events.filter((event) => event.date.startsWith(month));
  // 마감된 일정은 목록에서 빼고 달력에서만 보여줌
  const monthEvents = allEvents
    .filter((event) => !isClosed(event))
    // 날짜순, 같은 날이면 번개런부터
    .sort((a, b) => a.date.localeCompare(b.date) || (a.type === "run" ? 0 : 1) - (b.type === "run" ? 0 : 1));

  if (monthEvents.length === 0) {
    addElement(list, "li", "month-empty", allEvents.length > 0 ? "이 달 일정은 모두 접수가 마감됐어요." : "이 달에는 아직 일정이 없어요.");
    return;
  }

  for (const event of monthEvents) {
    const item = addElement(list, "li", `month-item month-${event.type}`);
    if (event.date < today) item.classList.add("month-past");
    const [, , day] = event.date.split("-").map(Number);
    const weekday = formatDate(event.date).split(" ")[2][0];
    addElement(item, "p", "month-date", `${day}일 (${weekday})`);

    const detail = addElement(item, "div", "month-detail");
    const name = addElement(detail, "p", "month-name");
    // 이름이 버튼이고, 누르는 범위는 style.css에서 줄 전체로 넓힘
    const button = addElement(name, "button", "month-button", event.title);
    button.type = "button";
    button.addEventListener("click", () => {
      selectDate(event.date);
      showCard();
    });
    addStatus(name, event);
    addElement(detail, "p", "month-info", [TYPE_NAME[event.type], event.time, event.place, signupCountText(event)].filter(Boolean).join(" · "));
    if (event.schedule) addElement(detail, "p", "month-schedule", event.schedule);
  }
}

function moveMonth(step) {
  touched = true;
  const moved = new Date(viewYear, viewMonth - 1 + step, 1);
  viewYear = moved.getFullYear();
  viewMonth = moved.getMonth() + 1;
  renderCalendar();
}

// 오늘이 있는 달로 돌아와 오늘 날짜를 선택
function goToday() {
  touched = true;
  [viewYear, viewMonth] = today.split("-").map(Number);
  selectedDate = today;
  renderCard();
  renderCalendar();
}

// ---------- 시작 ----------
document.getElementById("prev-month").addEventListener("click", () => moveMonth(-1));
document.getElementById("next-month").addEventListener("click", () => moveMonth(1));
document.getElementById("go-today").addEventListener("click", goToday);

document.querySelectorAll("[data-link]").forEach((element) => {
  setLink(element, LINKS[element.dataset.link], `${element.textContent} (준비 중)`);
});

renderCard();
renderCalendar();
// 인원을 먼저 시작해야 기억해 둔 인원이 첫 화면부터 함께 나옴
loadSignupCounts();
loadEvents();
