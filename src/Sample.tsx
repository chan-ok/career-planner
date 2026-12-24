import { useState } from "react";
import { boardColumn } from "./stages.js";
import "./sample.css";
import { Lightbulb, Maximize2, X } from "lucide-react";
import { usePreferences, useText } from "./Preferences";

type Kind =
  | "home"
  | "event"
  | "profile"
  | "directory"
  | "job"
  | "interview"
  | "resource";

function useExample() {
  const t = useText();
  return {
    home: {
      title: t(
        "오늘 할 일을 시간순으로 확인하세요",
        "今日の予定を時間順に確認",
      ),
      text: t(
        "달력에서 날짜를 고르고 일정 옆 +를 눌러 면접이나 과제를 등록하세요.",
        "日付を選び、予定の横の＋から面接や課題を登録します。",
      ),
      tip: t(
        "마친 일은 왼쪽 원을 눌러 체크하세요. ‘완료 숨기기’로 남은 일만 볼 수 있어요.",
        "左の丸で完了にします。「完了を非表示」で残りの予定だけを確認できます。",
      ),
      alt: t(
        "포트폴리오 점검은 완료했고 10시 30분 면접과 16시 과제가 남은 일정표",
        "資料の確認は完了し、10時30分の面接と16時の課題提出が残った予定表",
      ),
    },
    event: {
      title: t(
        "이번 주 면접과 공고 마감을 한눈에",
        "今週の面接と応募締切を一覧で確認",
      ),
      text: t(
        "‘주간’을 선택하면 같은 날의 면접과 과제를 시간순으로 볼 수 있어요. 마감일을 입력한 공고도 함께 표시됩니다.",
        "「週間」にすると面接と課題を時間順に確認できます。締切日を設定した求人も表示されます。",
      ),
      tip: t(
        "날짜를 선택한 뒤 ‘일정 추가’를 누르면 그 날짜가 미리 입력돼요.",
        "日付を選んでから「予定 追加」を押すと、その日付が入力されます。",
      ),
      alt: t(
        "수요일의 면접과 과제, 금요일의 공고 마감이 표시된 주간 일정",
        "水曜日の面接と課題、金曜日の応募締切を表示した週間予定",
      ),
    },
    profile: {
      title: t(
        "구체적인 경험을 면접 답변으로 준비하세요",
        "経験を面接の回答に活かす",
      ),
      text: t(
        "‘분석 추가’에서 강점이나 경험을 고르고, 어떤 문제를 어떻게 해결했는지 적어 보세요.",
        "「分析 追加」で強みや経験を選び、どんな課題をどう解決したかを書きます。",
      ),
      tip: t(
        "‘업무를 개선했다’보다 ‘보고서 작성 시간을 2시간에서 30분으로 줄였다’처럼 결과를 남겨 보세요.",
        "「業務を改善した」よりも「報告書作成を2時間から30分に短縮した」と書くと成果が伝わります。",
      ),
      alt: t(
        "반복 업무 개선과 팀의 의견 조율 경험을 정리한 자기분석 카드 두 장",
        "業務改善とチームの意見調整を記録した自己分析カード2枚",
      ),
    },
    directory: {
      title: t(
        "한 기업에 지원한 여러 직무를 모아 보세요",
        "同じ企業の求人をまとめて確認",
      ),
      text: t(
        "기업 정보를 저장하고 기업명 옆 +를 누르면, 기업명이 입력된 공고 작성 화면이 열립니다.",
        "「企業を追加」で企業を保存し、企業名の横の＋を押すと、企業名が入力された求人登録画面が開きます。",
      ),
      tip: t(
        "같은 기업이라도 직무마다 공고를 따로 등록하면 전형 단계를 각각 관리할 수 있어요.",
        "同じ企業でも職種別に求人を登録すると、選考段階を個別に管理できます。",
      ),
      alt: t(
        "한 기업 아래 검토 중인 디자인 공고와 2차 면접 예정인 기획 공고를 묶은 목록",
        "同じ企業のデザイナーと企画職の求人をまとめた一覧",
      ),
    },
    job: {
      title: t(
        "공고가 지원 단계별 카드로 정리돼요",
        "求人を選考段階ごとに整理",
      ),
      text: t(
        "‘공고 추가’로 첫 카드를 만들어 보세요. 면접 차수와 상태를 입력하면 ‘2차 면접 · 예정’처럼 카드에 표시됩니다.",
        "「求人 追加」でカードを作成します。面接の種類と状況を登録すると「2次面接・予定」のように表示されます。",
      ),
      tip: t(
        "카드 아래 단계 메뉴에서 보이지 않는 회차도 바로 고를 수 있어요. 좁은 화면에서는 ‘단계별 목록’을 켜세요.",
        "カード下部のメニューから非表示の面接も選べます。狭い画面では「段階別リスト」をオンにしてください。",
      ),
      alt: t(
        "검토 중인 디자이너 공고와 2차 면접 예정인 기획 공고",
        "検討中の求人と、選考中の2次面接予定のカード",
      ),
    },
    interview: {
      title: t(
        "면접관의 목소리를 듣고 직접 답하세요",
        "質問を聞いて自分の声で答えましょう",
      ),
      text: t(
        "AI 질문이 끝나면 ‘답변 시작’을 눌러 말하세요. ‘답변 마치기’를 누르면 면접관이 답변을 바탕으로 다음 질문을 준비합니다.",
        "AIの質問が終わったら「回答を開始」を押して話します。「回答を終了」で次の質問に進みます。",
      ),
      tip: t(
        "마이크 권한을 허용하세요. 녹음은 최대 2분이며 카메라는 선택 사항입니다.",
        "マイクを許可してください。録音は最長2分でカメラは任意です。",
      ),
      alt: t(
        "세 면접관과 내가 보이는 화상 면접 화면과 답변 녹음 버튼",
        "面接官3人と自分の画面、録音の操作ボタン",
      ),
    },
    playback: {
      title: t(
        "면접이 끝나면 문답과 피드백을 확인하세요",
        "終了後にやり取りとフィードバックを確認",
      ),
      text: t(
        "질문과 음성 답변의 전사본, AI의 개선 제안을 확인하고 필요한 경우에만 ‘기록 저장’을 누르세요.",
        "質問、回答の文字起こし、AIの改善提案を確認し、必要な場合だけ「記録を保存」を押します。",
      ),
      tip: t(
        "답변 녹음도 함께 저장하면 기록에서 질문마다 다시 들을 수 있습니다. 원하지 않으면 저장 전에 체크를 해제하세요.",
        "録音も保存すると、記録から質問ごとに聞き直せます。不要な場合は保存前にチェックを外してください。",
      ),
      alt: t(
        "면접 문답과 피드백을 보여 주는 회고 화면",
        "面接のやり取りとフィードバックを確認する画面",
      ),
    },
    resource: {
      title: t(
        "지원 서류를 저장하고 PDF로 받으세요",
        "応募書類を保存してPDFで取得",
      ),
      text: t(
        "‘자료 추가’에서 이력서나 직무경력서를 고르고 파일을 첨부하세요. 저장한 자료를 다시 열면 원본과 PDF 다운로드 버튼이 나타납니다.",
        "「資料 追加」で履歴書か職務経歴書を選び、ファイルを添付します。保存した資料を開いて原本やPDFを取得できます。",
      ),
      tip: t(
        "PDF 변환은 TXT·MD·DOCX·JPG·PNG를 지원해요. DOCX는 본문만 변환되므로 서식이 중요하면 PDF 원본을 등록하세요.",
        "TXT・MD・DOCX・JPG・PNGをPDFに変換できます。DOCXは本文のみのため、書式を保つにはPDFを登録してください。",
      ),
      alt: t(
        "직무경력서 텍스트 파일을 저장한 뒤 원본과 PDF를 받을 수 있는 화면",
        "職務経歴書のテキストファイルを原本とPDFで取得できる画面",
      ),
    },
  };
}

function Illustration({ view, alt }: { view: Kind | "playback"; alt: string }) {
  const { prefs } = usePreferences();
  const t = useText();
  if (view === "interview" || view === "playback") {
    return <img src={`/examples/${prefs.ja ? "ja" : "ko"}/${view}.webp`} alt={alt} />;
  }
  const company = t("새봄", "若葉");
  const process = "2차 면접";
  const second = boardColumn({ phase: "면접", process });
  const examples = {
    home: [
      ["✓", t("포트폴리오 점검", "資料の確認")],
      ["10:30", t("기술 면접", "技術面接")],
      ["16:00", t("과제 제출", "課題提出")],
    ],
    event: [
      [t("수 10:30", "水 10:30"), t("면접")],
      [t("수 16:00", "水 16:00"), t("과제")],
      [t("금 17:00", "金 17:00"), t("공고 마감")],
    ],
    job: [
      [t("검토중"), company, t("디자이너", "デザイナー")],
      [t(second), company, t("서비스 기획", "サービス企画"), t(process) + " · " + t("예정")],
    ],
    directory: [
      [company, t("공고 2건", "求人2件")],
      [t("검토중"), t("디자이너", "デザイナー")],
      [t(process), t("서비스 기획", "サービス企画"), t("예정")],
    ],
    profile: [
      [t("강점"), t("반복 업무 개선", "業務改善")],
      [t("경험"), t("팀의 의견 조율", "チームの意見調整")],
    ],
    resource: [[t("직무경력서"), "career.txt", t("원본 다운로드"), t("PDF 다운로드")]],
  };
  return (
    <span role="img" aria-label={alt} className="sample-rows" data-sample={view}>
      {examples[view].map(([label, name, ...lines]) => (
        <span key={label}>
          <strong>{label}</strong>
          <b>{name}</b>
          {lines.map((line) => <small key={line}>{line}</small>)}
        </span>
      ))}
    </span>
  );
}

export function Sample({ kind, onStart }: { kind: Kind; onStart?: () => void }) {
  const t = useText();
  const [replay, setReplay] = useState(false);
  const [zoom, setZoom] = useState(false);
  const interview = kind === "interview";
  const view = interview && replay ? "playback" : kind;
  const { title, text, tip, alt } = useExample()[view];
  const action = {
    home: t("첫 일정 추가", "最初の予定を追加"),
    event: t("첫 일정 추가", "最初の予定を追加"),
    job: t("첫 공고 추가", "最初の求人を追加"),
    directory: t("첫 기업 추가", "最初の企業を追加"),
    profile: t("첫 분석 추가", "最初の自己分析を追加"),
    interview: t("면접 연습 준비", "面接練習を準備"),
    resource: t("첫 자료 추가", "最初の資料を追加"),
  }[kind];
  return (
    <section
      className="paper first-steps"
      aria-label={t("사용 예시", "使い方の例")}
      data-example={kind}
    >
      <div className="first-step">
        <h3>{title}</h3>
        {onStart && <button type="button" className="soft" onClick={onStart}>{action}</button>}
      </div>
      <details key={kind}>
        <summary>{t("읽기 전용 예시 보기", "閲覧用の例を表示")}</summary>
        <div className="example" data-example={kind}>
          <div className="example-copy">
            <span className="example-label">{t("예시 화면", "画面例")}</span>
            {interview && (
              <div className="example-steps" role="group" aria-label={t("연습 단계", "練習の流れ")}>
                <button type="button" aria-pressed={!replay} onClick={() => setReplay(false)}>
                  1. {t("답변 녹음", "回答を録音")}
                </button>
                <button type="button" aria-pressed={replay} onClick={() => setReplay(true)}>
                  2. {t("면접 회고", "振り返り")}
                </button>
              </div>
            )}
            <div aria-live="polite">
              <p>{text}</p>
              <p className="example-tip">
                <strong><Lightbulb size={15} aria-hidden /> TIP</strong>{" "}{tip}
              </p>
            </div>
          </div>
          <button type="button" className="example-shot" onClick={() => setZoom(true)}
            aria-label={t("예시 화면 크게 보기", "画面例を拡大")}>
            <Illustration view={view} alt={alt} />
            <span><Maximize2 size={14} aria-hidden /> {t("크게 보기", "拡大")}</span>
          </button>
        </div>
      </details>
      {zoom && (
        <dialog
          ref={(el) => { if (el && !el.open) el.showModal(); }}
          className="example-zoom"
          aria-label={title}
          onClose={() => setZoom(false)}
        >
          <div className="bar">
            <b>{t("예시 화면", "画面例")}</b>
            <button type="button" className="icon-button" aria-label={t("닫기")}
              onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
              <X size={20} />
            </button>
          </div>
          <Illustration view={view} alt={alt} />
        </dialog>
      )}
    </section>
  );
}
