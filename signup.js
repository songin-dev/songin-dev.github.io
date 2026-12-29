// 번개런 신청 폼과 신청 인원 표시. 저장과 정원 확인은 apps-script/signup.gs가 함

// 날짜별 신청 인원과 정원: { "2027-01-09": { count: 3, capacity: 10 } }
let signupCounts = {};
let signupCountsLoading = false;

// 사이트 신청 폼을 쓰는 일정인지: 번개런이고, 따로 적은 신청 링크가 없을 때
function usesSignupForm(event) {
  return Boolean(SIGNUP_URL) && event.type === "run" && !event.link && event.date >= today;
}

// 화면에 보여줄 접수 상태. 정원이 차면 시트에 "접수 중"이어도 "접수 마감"
function signupStatus(event) {
  const run = usesSignupForm(event) && signupCounts[event.date];
  if (event.signup === "접수 중" && run && run.count >= run.capacity) return "접수 마감";
  return event.signup;
}

// "신청 3 / 10명". 접수 중이 아니거나 아직 모르면 빈 글자
function signupCountText(event) {
  const run = signupCounts[event.date];
  if (!usesSignupForm(event) || event.signup !== "접수 중" || !run) return "";
  return `신청 ${Math.min(run.count, run.capacity)} / ${run.capacity}명`;
}

// 인원을 처음 불러오는 동안 자리를 잡아둠. 나중에 나타나며 화면이 밀리지 않게 함
function signupCountPlaceholder(event) {
  return signupCountsLoading && usesSignupForm(event) && event.signup === "접수 중" ? "신청 인원 확인 중…" : "";
}

// 신청 인원 불러오기 (2~3초 걸림). 실패해도 신청은 할 수 있음 (정원은 저장할 때 다시 확인)
function loadSignupCounts() {
  if (!SIGNUP_URL) return;
  signupCounts = loadCache("signupCounts") || {};
  signupCountsLoading = true;

  const finish = () => {
    signupCountsLoading = false;
    // 정원이 찬 것을 알게 되면 카드에 보여줄 일정이 바뀔 수 있음
    const before = selectedDate;
    chooseNextEvent();
    const hasFullRun = events.some((event) => event.signup === "접수 중" && isClosed(event));
    if (selectedDate !== before || hasFullRun) renderCalendar();
    else renderMonthList();
    refreshCard();
    updateCardCount(); // 폼을 쓰는 중이라 카드를 그대로 뒀을 때
  };
  window.onSignupCounts = (response) => {
    signupCounts = response.runs || {};
    saveCache("signupCounts", signupCounts);
    finish();
  };
  const script = document.createElement("script");
  script.onerror = finish;
  script.src = `${SIGNUP_URL}?callback=onSignupCounts`;
  document.head.append(script);
}

// 카드를 새로 그리지 않고 인원 글자만 바꿈
function updateCardCount() {
  const cardCount = document.querySelector("#event-card .card-count");
  const run = events.find((event) => event.date === selectedDate && event.type === "run");
  if (cardCount && run) cardCount.textContent = signupCountText(run);
}

// ---------- 휴대폰 번호 하이픈 ----------
// "01012345678" → "010-1234-5678". 입력하는 중간에도 있는 만큼만 나눔
function formatPhone(text) {
  let digits = text.replace(/\D/g, "");
  if (digits.startsWith("82")) digits = "0" + digits.slice(2).replace(/^0/, ""); // +82 10-… 형태
  digits = digits.slice(0, 11);
  // 011 같은 예전 번호는 가운데가 세 자리일 수 있음
  const middleEnd = digits.startsWith("010") || digits.length > 10 ? 7 : 6;
  return [digits.slice(0, 3), digits.slice(3, middleEnd), digits.slice(middleEnd)].filter(Boolean).join("-");
}

// 하이픈을 넣은 뒤에도 커서가 고치던 숫자 옆에 있게 함
function formatPhoneInput(input) {
  const atEnd = input.selectionStart === input.value.length;
  const digitsBefore = input.value.slice(0, input.selectionStart).replace(/\D/g, "").length;
  input.value = formatPhone(input.value);
  if (atEnd) return;
  let position = 0;
  for (let count = 0; count < digitsBefore && position < input.value.length; position++) {
    if (input.value[position] !== "-") count++;
  }
  input.setSelectionRange(position, position);
}

// ---------- 신청 폼 ----------
function addSignupButton(card, event) {
  const button = addElement(card, "button", "card-button", "번개런 신청하기");
  button.type = "button";
  button.addEventListener("click", () => {
    const form = createSignupForm(event);
    button.replaceWith(form);
    form.elements.name.focus();
  });
}

function createSignupForm(event) {
  const form = document.createElement("form");
  form.className = "signup";

  const addField = (label, name, attributes) => {
    const wrapper = addElement(form, "label", "signup-field", label);
    Object.assign(addElement(wrapper, "input"), { name, required: true, ...attributes });
  };
  addField("이름", "name", { maxLength: 20, autocomplete: "name" });
  addField("휴대폰 번호", "phone", { type: "tel", maxLength: 20, autocomplete: "tel", placeholder: "010-1234-5678" });
  form.elements.phone.addEventListener("input", () => formatPhoneInput(form.elements.phone));

  // 자동 프로그램을 거르는 칸. 화면에는 보이지 않음
  const trap = addElement(form, "input", "signup-trap");
  Object.assign(trap, { name: "website", tabIndex: -1, autocomplete: "off" });
  trap.setAttribute("aria-hidden", "true");

  addElement(form, "p", "signup-notice",
    "이름과 휴대폰 번호는 번개런 신청 확인과 연락에만 쓰고, 번개런이 끝나면 다음 날 삭제해요. " +
    "코치만 볼 수 있는 구글 시트에 보관해요. 동의하지 않을 수 있지만, 그러면 신청할 수 없어요.");
  const agree = addElement(form, "label", "signup-agree");
  Object.assign(addElement(agree, "input"), { type: "checkbox", name: "agree", required: true });
  agree.append("개인정보 수집과 이용에 동의해요");

  const submit = addElement(form, "button", "card-button", "신청하기");
  const message = addElement(form, "p", "signup-message");
  message.setAttribute("role", "alert");

  form.addEventListener("submit", async (submitEvent) => {
    submitEvent.preventDefault();
    if (submit.disabled) return;
    message.textContent = "";

    if (!/^01[016789]\d{7,8}$/.test(form.elements.phone.value.replace(/\D/g, ""))) {
      message.textContent = "휴대폰 번호를 확인해 주세요. 예: 010-1234-5678";
      form.elements.phone.focus();
      return;
    }

    submit.disabled = true;
    submit.textContent = "신청하는 중…";
    const answer = await sendSignup({
      date: event.date,
      name: form.elements.name.value,
      phone: form.elements.phone.value,
      agree: form.elements.agree.checked,
      website: form.elements.website.value
    });
    if (answer.capacity !== undefined) {
      signupCounts[event.date] = { count: answer.count, capacity: answer.capacity };
      saveCache("signupCounts", signupCounts);
      renderCalendar(); // 마지막 자리였으면 달력 색도 바뀜
      updateCardCount();
    }

    const doneText = {
      ok: "신청이 완료됐어요. 그날 만나요!",
      duplicate: "이미 신청된 번호예요. 그날 만나요!",
      full: "아쉽게도 방금 정원이 찼어요. 다음 번개런에서 만나요.",
      closed: "지금은 신청을 받지 않는 번개런이에요."
    }[answer.result];
    if (doneText) {
      const done = document.createElement("p");
      done.className = "signup signup-done";
      done.tabIndex = -1;
      done.textContent = doneText;
      form.replaceWith(done);
      done.focus();
      return;
    }

    submit.disabled = false;
    submit.textContent = "신청하기";
    message.textContent = answer.result === "invalid"
      ? "이름과 휴대폰 번호를 다시 확인해 주세요."
      : "신청 결과를 확인하지 못했어요. 잠시 후 다시 눌러 주세요. 같은 번호는 두 번 신청되지 않아요.";
  });
  return form;
}

async function sendSignup(data) {
  try {
    // 머리글을 따로 넣으면 Apps Script가 받지 못하므로 글자 그대로 보냄
    const response = await fetch(SIGNUP_URL, {
      method: "POST",
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(30000)
    });
    return await response.json();
  } catch (error) {
    console.error("신청을 보내지 못함:", error);
    return { result: "error" };
  }
}
