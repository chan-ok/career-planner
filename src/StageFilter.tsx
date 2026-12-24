import { useText } from "./Preferences";
import { stageFilters } from "./stages.js";
import { Select } from "./shared/ui/Select";

export function StageFilter({ value, onChange }: {
  value: string;
  onChange: (filter: string) => void;
}) {
  const t = useText();
  return (
    <Select
      label="지원 단계 필터"
      options={stageFilters}
      value={value}
      optionLabel={(stage) => stage === "결과 대기"
        ? t("결과 대기 모아 보기", "結果待ちをまとめて表示")
        : t(stage || "전체")}
      onChange={onChange}
    />
  );
}
