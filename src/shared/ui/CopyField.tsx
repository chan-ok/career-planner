import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useText } from "@/src/Preferences";
import "./copy-field.css";

// Text to paste into another app. `label` says what the button copies.
export function CopyField({ value, label }: { value: string; label: string }) {
  const t = useText();
  const [copied, set] = useState<"ok" | "fail">();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      set("ok");
    } catch {
      set("fail");
    }
  }
  return (
    <>
      <div className="copy-field">
        <code>{value}</code>
        <button type="button" className="link" onClick={copy}>
          {copied === "ok" ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
          {copied === "ok" ? t("복사됨", "コピー済み") : label}
        </button>
      </div>
      {copied === "fail" && (
        <small role="status">
          {t("내용을 직접 선택해 복사하세요.", "内容を選択してコピーしてください。")}
        </small>
      )}
    </>
  );
}
