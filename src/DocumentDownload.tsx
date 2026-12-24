import { useText } from "@/src/Preferences";
import { useState } from "react";
import { Download, FileDown } from "lucide-react";
import type { Entry } from "./records";
// Convert failures use the same strings as documentPdf.ts. Never show
// parser details or a browser's raw exception in the form.
const pdfErrors: Record<string, string> = {
  "원본을 불러올 수 없습니다. 저장 후 새로고침해 주세요.":
    "原本を読み込めません。保存してから再読み込みしてください。",
  "유효한 PDF 원본이 아닙니다.": "有効なPDFではありません。",
  "잠금이 없고 본문이 4MB 이하인 DOCX를 사용하세요.":
    "ロックされておらず、本文が4MB以下のDOCXを選んでください。",
  "본문이 너무 큽니다.": "本文が大きすぎます。",
  "이 문서 형식은 지원하지 않습니다.": "この文書形式はサポートされていません。",
  "DOCX 본문을 읽을 수 없습니다.": "DOCXの本文を読み込めません。",
  "DOCX 형식이 아닙니다.": "DOCX形式ではありません。",
  "숨김 텍스트나 자동 필드가 포함된 문서는 원본 앱에서 PDF로 저장해 주세요.":
    "隠し文字や自動フィールドを含む文書は元のアプリでPDFとして保存してください。",
  "텍스트가 비어 있거나 6만 자를 초과합니다.": "テキストが空か、6万文字を超えています。",
  "글꼴을 불러올 수 없습니다.": "フォントを読み込めません。",
  "40쪽을 초과하는 문서는 원본 앱에서 변환하세요.": "40ページを超える文書は元のアプリで変換してください。",
  "지원하지 않는 문자가 있습니다. 원본 앱에서 PDF로 저장해 주세요.":
    "未対応の文字が含まれています。元のアプリでPDFとして保存してください。",
  "이미지는 2,500만 화소 이하로 등록하세요.": "画像は2,500万画素以下にしてください。",
  "텍스트 파일이 너무 큽니다.": "テキストファイルが大きすぎます。",
};
export function DocumentDownload({ item }: { item: Entry }) {
  const t = useText();
  const [busy, setBusy] = useState<"original" | "pdf" | null>(null),
    [error, warn] = useState("");
  const filename = item.fileName!;
  const ext = filename.split(".").pop()!.toLowerCase();
  const url = "/api/files/" + item.id;
  const careerDoc = item.kind === "resource" && ["이력서", "직무경력서"].includes(item.category || "");
  const supported = ["pdf", "txt", "md", "docx", "jpg", "jpeg", "png"].includes(ext);
  async function download(format: "original" | "pdf") {
    setBusy(format);
    warn("");
    try {
      // Safari can omit same-origin metadata on direct download links.
      const response = await fetch(url, { redirect: "error" });
      if (!response.ok || !response.headers.has("content-disposition"))
        throw Error("원본을 불러올 수 없습니다. 저장 후 새로고침해 주세요.");
      const raw = await response.blob();
      let file = raw;
      if (format === "pdf" && ext === "pdf") {
        if ((await raw.slice(0, 5).text()) !== "%PDF-") throw Error("유효한 PDF 원본이 아닙니다.");
        file = raw.slice(0, raw.size, "application/pdf");
      } else if (format === "pdf") {
        const { convert } = await import("./documentPdf");
        file = await convert(raw, ext);
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = format === "pdf" ? filename.replace(/\.[^.]+$/, "") + ".pdf" : filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch (e) {
      warn(
        e instanceof Error && Object.hasOwn(pdfErrors, e.message)
          ? t(e.message, pdfErrors[e.message])
          : format === "original"
            ? t("원본을 다운로드할 수 없습니다. 다시 시도해 주세요.", "原本をダウンロードできません。もう一度お試しください。")
            : t("변환할 수 없습니다. 원본 파일을 확인해 주세요.", "変換できません。原本を確認してください。"),
      );
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="wide file-actions">
      {careerDoc && <small>{filename}</small>}
      <div className="flex">
        <button
          type="button"
          className="link"
          disabled={!!busy}
          aria-busy={busy === "original"}
          onClick={() => download("original")}
        >
          <Download size={16} aria-hidden />
          {careerDoc ? t("원본 다운로드") : filename}
        </button>
        {careerDoc && supported && (
          <button
            type="button"
            disabled={!!busy}
            aria-busy={busy === "pdf"}
            className="soft"
            onClick={() => download("pdf")}
          >
            <FileDown size={16} aria-hidden />
            {busy === "pdf" ? t("PDF 만드는 중…") : t("PDF 다운로드")}
          </button>
        )}
      </div>
      {careerDoc && !supported && (
        <small>
          {t(
            "이 형식은 원본만 받을 수 있습니다. PDF, DOCX 본문, UTF-8 TXT·MD, JPG·PNG를 지원합니다.",
            "この形式は原本のみダウンロードできます。PDF、DOCXの本文、UTF-8のTXT・MD、JPG・PNGに対応しています。",
          )}
        </small>
      )}
      {careerDoc && ext === "docx" && (
        <small>
          {t(
            "본문 텍스트만 A4로 변환합니다. 표는 글자로 옮기며 사진, 머리말과 원본 서식은 포함하지 않습니다. 제출 전 확인하세요.",
            "本文のテキストのみをA4に変換します。表は文字に変換され、写真、ヘッダー、元の書式は含まれません。提出前に確認してください。",
          )}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
