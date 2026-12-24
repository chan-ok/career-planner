import { useText } from "@/src/Preferences";

import { RadioGroup } from "@base-ui/react/radio-group";
import { Radio } from "@base-ui/react/radio";
import { Monitor, Moon, Sun } from "lucide-react";
import { setTheme, useTheme, type Theme } from "@/src/shared/lib/theme";

const themeOptions = [
  { value: "system", label: "시스템", name: "시스템 설정", Icon: Monitor },
  { value: "light", label: "라이트", name: "라이트 모드", Icon: Sun },
  { value: "dark", label: "다크", name: "다크 모드", Icon: Moon },
] as const;

export function ThemePicker() {
  const t = useText();
  const theme = useTheme();
  return (
    <RadioGroup
      className="theme-picker"
      aria-label={t("화면 모드")}
      value={theme}
      onValueChange={(value) => setTheme(value as Theme)}
    >
      {themeOptions.map(({ value, label, name, Icon }) => (
        <Radio.Root
          key={value}
          value={value}
          className="theme-choice"
          title={t(name)}
          aria-label={t(name)}
        >
          <Icon size={15} aria-hidden />
          <span>{t(label)}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
