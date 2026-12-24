import { useState, type RefObject } from "react";
import { Select } from "./shared/ui/Select";
import { useText } from "./Preferences";
import type { Entry } from "./records";
import { assessments, outcomes, phases, reasons, rounds, stages, stageSnapshot } from "./stages.js";
import { jobFields } from "./editor/model";

export type ContinueWith = "schedule" | "next-round" | { review: Entry };
type Props = {
  draft: Entry;
  rows: Entry[];
  original: Entry;
  dialog: RefObject<HTMLDialogElement | null>;
  update: (data: Partial<Entry>) => void;
  proceed: (action: ContinueWith) => void;
  scheduled: boolean;
};

export function StageFields({ rows, draft, original, dialog, update, proceed, scheduled }: Props) {
  const t = useText();
  const { stage, phase, process, outcome } = draft;
  const [reviewId, setReviewId] = useState("");
  const others = rows.filter(
    (row) =>
      row.id !== draft.id &&
      row.kind === "job" &&
      row.stage !== "종료" &&
      row.outcome !== "탈락" &&
      row.offerDecision !== "거절",
  );
  const review = others.find((row) => row.id === reviewId);
  const previous = original.previousStage;
  const restoring = original.stage === "종료";
  const nextRound = rounds[rounds.indexOf(process || "") + 1];
  const previousName =
    previous &&
    [previous.process || previous.phase || previous.stage, previous.outcome || previous.offerDecision]
      .map((value) => value && t(value))
      .filter(Boolean)
      .join(" · ");
  return (
    <section className="stage-fields" aria-label={t("지원 단계")} data-editor="status">
      {restoring && (
        <div className="editor-hint">
          <p>
            {previous
              ? t(
                  "종료 전 상태를 복구하거나 아래에서 다른 단계를 선택하세요.",
                  "終了前の状態に戻すか、下で別の段階を選んでください。",
                )
              : t(
                  "종료 전 기록이 없습니다. 복구할 단계를 직접 선택하세요.",
                  "終了前の記録がありません。戻す段階を選んでください。",
                )}
          </p>
          {previous && (
            <button type="button" className="soft" onClick={() => update(stageSnapshot(previous))}>
              {t("종료 전 상태로 복구 · " + previousName, previousName + "に戻す")}
            </button>
          )}
          {stage !== "종료" && (
            <p>{t("저장하면 종료 사유가 해제됩니다.", "保存すると終了理由が解除されます。")}</p>
          )}
        </div>
      )}
      <Select
        dialog={dialog}
        label="지원 단계"
        name="stage"
        value={stage}
        options={stages}
        onChange={(value) => {
          const rejected = value === "종료" && outcome === "탈락";
          update(jobFields(original.stage === value ? original : {
            stage: value,
            outcome: rejected ? "탈락" : undefined,
          }));
        }}
      />
      {stage === "전형 진행" && (
        <>
          <Select
            dialog={dialog}
            label="전형 상세"
            name="phase"
            value={phase}
            options={phases}
            onChange={(value) =>
              update(
                jobFields(
                  original.stage === stage && original.phase === value ? original : { stage, phase: value },
                ),
              )
            }
          />
          {phase === "역량 평가" && (
            <Select
              dialog={dialog}
              label="평가 과정"
              name="process"
              value={process}
              options={assessments}
              onChange={(value) => update({ process: value })}
            />
          )}
          {phase === "면접" && (
            <>
              <Select
                dialog={dialog}
                label="면접 차수"
                name="process"
                value={process}
                options={rounds}
                onChange={(value) =>
                  update({
                    process: value,
                    outcome:
                      original.phase === "면접" && original.process === value
                        ? original.outcome
                        : outcomes[0],
                  })
                }
              />
              <Select
                dialog={dialog}
                label="면접 상태"
                name="outcome"
                value={outcome}
                options={outcomes}
                onChange={(value) => update({ outcome: value })}
              />
              {(outcome === "일정조정중" || outcome === "예정") && (
                <div className="editor-hint">
                  <p>
                    {t("면접일은 공고 마감일과 별도로 관리합니다.", "面接日と応募締切は別々に管理します。")}
                  </p>
                  <button type="button" className="soft" onClick={() => proceed("schedule")}>
                    {scheduled
                      ? t("공고 저장 후 면접 일정 수정", "求人を保存して面接予定を編集")
                      : t("공고 저장 후 면접 일정 추가", "求人を保存して面接予定を追加")}
                  </button>
                </div>
              )}
              {outcome === "탈락" && (
                <div className="editor-hint">
                  <p>
                    {t(
                      "지금 저장하면 이 차수의 결과만 기록합니다.",
                      "そのまま保存するとこの面接の結果だけが記録されます。",
                    )}
                  </p>
                  <button
                    type="button"
                    className="soft"
                    onClick={() => update(jobFields({ stage: "종료", outcome: "탈락" }))}
                  >
                    {t("종료 사유도 탈락으로 설정", "終了理由も不合格に設定")}
                  </button>
                </div>
              )}
              {outcome === "통과" && nextRound && (
                <button type="button" className="soft" onClick={() => proceed("next-round")}>
                  {t("통과 저장 후 " + t(nextRound) + " 준비", "通過を保存して" + t(nextRound) + "を準備")}
                </button>
              )}
            </>
          )}
        </>
      )}
      {stage === "종료" && (
        <Select
          dialog={dialog}
          label="종료 사유"
          name="outcome"
          value={outcome}
          options={reasons}
          onChange={(value) => update({ outcome: value })}
        />
      )}
      {stage === "내정" && (
        <>
          <Select
            dialog={dialog}
            label={t("내정 결정", "内定への回答")}
            name="offerDecision"
            value={draft.offerDecision || ""}
            options={["", "검토 중", "승낙", "거절"]}
            optionLabel={(v) =>
              v === "승낙"
                ? t("승낙", "承諾")
                : v === "거절"
                  ? t("거절", "辞退")
                  : v
                    ? t("검토 중", "検討中")
                    : t("미지정", "未指定")
            }
            onChange={(value) => update({ offerDecision: (value || undefined) as Entry["offerDecision"] })}
          />
          <label>
            {t("내정 회신 기한", "内定への回答期限")}
            <input
              name="offerDate"
              type="date"
              value={draft.offerDate || ""}
              onChange={(e) => update({ offerDate: e.currentTarget.value || undefined })}
            />
          </label>
          <small>
            {t(
              "회신 기한은 공고 마감일과 다릅니다. 다른 지원은 그대로 유지됩니다.",
              "回答期限は応募締切とは別です。他の応募は変更されません。",
            )}
          </small>
          {draft.offerDecision === "승낙" && others.length > 0 && (
            <div className="editor-hint">
              <Select
                dialog={dialog}
                label={t("다음으로 검토할 지원", "次に確認する応募")}
                options={["", ...others.map((row) => row.id!)]}
                value={review?.id || ""}
                optionLabel={(id) => {
                  const related = others.find((row) => row.id === id);
                  return related
                    ? [related.company, related.title].filter(Boolean).join(" · ")
                    : t("선택 안 함", "選択しない");
                }}
                onChange={setReviewId}
              />
              {review && (
                <button type="button" className="soft" onClick={() => proceed({ review })}>
                  {t("내정 저장 후 선택한 지원 검토", "内定を保存して選んだ応募を確認")}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
