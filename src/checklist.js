// Preparation checklist of a posting. A record stores only the ids of checked
// items, so the texts can be reworded. Never reuse an id for another meaning.
import { assessments, rounds } from "./stages.js";

/** @typedef {{ id: string, ko: string, ja: string }} Item */
/** @typedef {{ ko: string, ja: string, items: Item[] }} Group */
/** @typedef {{ stage?: string, phase?: string, process?: string, outcome?: string, checks?: string[] }} Job */

const schedule = [
  ["route", "지원 채널과 안내 메일을 확인했다.", "応募経路と案内メールを確認した。"],
  [
    "deadline",
    "서류·과제 마감과 면접 시간을 캘린더에 기록했다.",
    "書類・課題の締切と面接時間をカレンダーに記録した。",
  ],
  ["format", "전형 순서와 제출물을 확인했다.", "選考の流れと提出物を確認した。"],
  [
    "setup",
    "면접 링크 또는 장소와 당일 준비물을 확인했다.",
    "面接のリンクまたは場所と当日の持ち物を確認した。",
  ],
];
const documents = [
  ["summary", "첫 문장에서 직무와 맞는 경험이 드러난다.", "最初の一文から職務に合う経験が伝わる。"],
  [
    "evidence",
    "내 행동·판단 이유·결과를 구분했고 수치의 근거를 확인했다.",
    "自分の行動・判断の理由・結果を分けて書き、数値の根拠を確認した。",
  ],
  [
    "motivation",
    "지원 동기에 실제 계기, 회사의 확인된 사실, 입사 후 기여가 이어진다.",
    "志望動機で、実際のきっかけ・確認した企業の事実・入社後の貢献がつながっている。",
  ],
  ["submitted", "제출할 버전과 지원 답변을 다시 확인했다.", "提出する書類と応募時の回答を見直した。"],
];
const interview = [
  ["axes", "내 판단과 행동을 보여주는 사례 3~4개를 골랐다.", "自分の判断と行動を示す事例を3〜4件選んだ。"],
  [
    "out-loud",
    "키워드만 보고 쉬운 일본어로 1분 안팎 말한 뒤 녹음을 들었다.",
    "キーワードだけを見てやさしい日本語で1分ほど話し、録音を聞いた。",
  ],
  [
    "followups",
    "왜 그렇게 했는지, 다른 안은 무엇이었는지, 결과를 어떻게 검증했는지 답할 수 있다.",
    "なぜそうしたか、他の案は何だったか、結果をどう検証したかを答えられる。",
  ],
  [
    "company",
    "제출 서류를 다시 읽고, 유사 기업과 비교해 이 회사에 지원한 이유를 설명할 수 있다.",
    "提出書類を読み直し、似た企業と比べてこの会社を志望する理由を説明できる。",
  ],
];
const tests = [
  [
    "test-name",
    "안내문에서 적성검사·코딩테스트·과제의 종류를 확인했다.",
    "案内文で適性検査・コーディングテスト・課題の種類を確認した。",
  ],
  [
    "test-rules",
    "응시 방식, 시간, 허용 도구와 제출 조건을 확인했다.",
    "受験方法・時間・使えるツール・提出条件を確認した。",
  ],
  [
    "test-practice",
    "실제 형식에 맞춰 시간을 재고 한 번 연습했다.",
    "本番の形式に合わせて時間を計り、一度練習した。",
  ],
  ["test-ready", "응시 기한과 필요한 환경을 확인했다.", "受験期限と必要な環境を確認した。"],
];
const considering = [
  ["requirements", "필수 요건과 내 경력을 비교했다.", "必須要件と自分の経歴を比べた。"],
  ["conditions", "근무 조건을 확인했다.", "勤務条件を確認した。"],
  ["decision", "지원 여부를 정했다.", "応募するかどうかを決めた。"],
];
const applied = [
  ["copy", "제출본을 확인했다.", "提出した書類を確認した。"],
  ["result-date", "결과 안내일을 기록했다.", "結果の連絡予定日を記録した。"],
  ["next", "다음 전형을 확인했다.", "次の選考を確認した。"],
];
const waiting = [
  ["notes", "질문과 답변을 정리했다.", "質問と回答を整理した。"],
  ["reply-date", "예상 회신일을 확인했다.", "返信の予定日を確認した。"],
  ["follow-up", "후속 연락을 준비했다.", "フォローの連絡を準備した。"],
];
const offer = [
  ["conditions", "제안 조건을 비교했다.", "提示された条件を比べた。"],
  ["dates", "입사일과 회신 기한을 확인했다.", "入社日と回答期限を確認した。"],
  ["answer", "수락 또는 거절 의사를 전달했다.", "承諾または辞退の意思を伝えた。"],
];
const closed = [
  ["result", "결과를 기록했다.", "結果を記録した。"],
  ["review", "전형을 회고했다.", "選考を振り返った。"],
  ["lessons", "다음 지원에 반영할 점을 정리했다.", "次の応募に生かす点を整理した。"],
];

/** @param {string} scope @param {string} ko @param {string} ja @param {string[][]} items @returns {Group} */
const group = (scope, ko, ja, items) => ({
  ko,
  ja,
  items: items.map(([id, ko, ja]) => ({ id: scope + "." + id, ko, ja })),
});

// Follows `rounds` and `assessments` one to one. Each round starts fresh, so
// checks made for the first interview never count for the second one.
const roundIds = ["casual", "first", "second", "third", "fourth", "fifth", "final"];
const assessmentIds = ["coding", "aptitude", "assignment"];
/** @param {string} prefix @param {string[]} known @param {string[]} ids @param {string} [value] */
const scoped = (prefix, known, ids, value) => prefix + "-" + (ids[known.indexOf(value ?? "")] ?? "unknown");

/** Items for the posting's current status. @param {Job} job @returns {Group[]} */
export function checklist(job) {
  if (job.stage === "내정") return [group("offer", "내정 확인", "内定の確認", offer)];
  if (job.stage === "종료") return [group("closed", "지원 마무리", "応募の振り返り", closed)];
  if (job.stage !== "전형 진행")
    return [
      group("considering", "지원 검토", "応募の検討", considering),
      group("documents", "지원 서류", "応募書類", documents),
    ];
  const dates = (/** @type {string} */ scope) => group(scope, "전형 일정", "選考の日程", schedule);
  if (job.phase === "면접") {
    if (job.outcome === "결과 대기")
      return [group(scoped("waiting", rounds, roundIds, job.process), "면접 후 정리", "面接後の整理", waiting)];
    const scope = scoped("interview", rounds, roundIds, job.process);
    return [group(scope, "면접 준비", "面接準備", interview), dates(scope)];
  }
  if (job.phase === "역량 평가") {
    const scope = scoped("tests", assessments, assessmentIds, job.process);
    return [group(scope, "평가 준비", "試験・課題の準備", tests), dates(scope)];
  }
  return [group("applied", "제출 후 확인", "提出後の確認", applied), dates("applied")];
}

/** @param {Job} job */
export function progress(job) {
  const items = checklist(job).flatMap((group) => group.items);
  return { done: items.filter(({ id }) => job.checks?.includes(id)).length, total: items.length };
}

/** @param {string[] | undefined} checks @param {string} id @param {boolean} on */
export function toggle(checks = [], id, on) {
  const next = checks.filter((check) => check !== id);
  if (on) next.push(id);
  return next.length ? next : undefined;
}
