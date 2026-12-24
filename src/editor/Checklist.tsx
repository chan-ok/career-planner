import { ChevronDown } from "lucide-react";
import type { Entry } from "../records";
import { useText } from "../Preferences";
import { Checkbox } from "../shared/ui/Checkbox";
import { checklist, progress, toggle } from "../checklist.js";

function PracticeGuide() {
  const t = useText();
  return (
    <details>
      <summary>
        {t("일본어 답변 연습 방법", "日本語での回答練習の方法")}
        <ChevronDown size={16} aria-hidden />
      </summary>
      <ol>
        <li>
          {t(
            "대본을 늘리지 말고, 사례 3~4개에서 보여줄 판단과 행동을 키워드로 적으세요.",
            "台本を増やすより、3〜4件の事例で示す判断と行動をキーワードで書き出します。",
          )}
        </li>
        <li>
          {t(
            "결론 → 이유 → 사례 → 배운 점 순으로 소리 내어 말하고 녹음을 들으세요.",
            "結論→理由→事例→学んだことの順に声に出して話し、録音を聞きます。",
          )}
        </li>
        <li>
          {t(
            "쉬운 표현으로 1분 안팎이면 충분합니다. 숫자와 대안은 꼬리질문에서 설명하세요.",
            "やさしい表現で1分ほどが目安です。数値や他の案は深掘り質問で説明します。",
          )}
        </li>
        <li>
          {t("생각할 시간이 필요하면 이렇게 말한 뒤 결론부터 답하세요.", "考える時間が必要なときは、次のように伝えてから結論を述べます。")}{" "}
          <span lang="ja">少し考えるお時間をいただいてもよろしいでしょうか。</span>
        </li>
      </ol>
    </details>
  );
}

export function Checklist({ draft, update }: { draft: Entry; update: (fields: Partial<Entry>) => void }) {
  const t = useText();
  const { done, total } = progress(draft);
  return (
    <details className="checklist">
      <summary>
        {t("준비 체크리스트", "準備チェックリスト")}
        <small>
          {done}/{total}
        </small>
        <ChevronDown size={16} aria-hidden />
      </summary>
      <small>
        {t(
          "단계마다 항목이 다릅니다. 단계를 바꿔도 이전 체크는 남습니다.",
          "項目は段階ごとに異なります。段階を変えても以前のチェックは残ります。",
        )}
      </small>
      {checklist(draft).map((group) => (
        <fieldset key={group.ko}>
          <legend>{t(group.ko, group.ja)}</legend>
          {group.items.map(({ id, ko, ja }) => (
            <label key={id}>
              <Checkbox
                checked={!!draft.checks?.includes(id)}
                onChange={(e) => update({ checks: toggle(draft.checks, id, e.currentTarget.checked) })}
              />
              <span>{t(ko, ja)}</span>
            </label>
          ))}
          {group.items.some(({ id }) => id.endsWith(".out-loud")) && <PracticeGuide />}
        </fieldset>
      ))}
    </details>
  );
}
