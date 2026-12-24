import { validLink } from "../../record-input.js";
import { ExternalLink as ExternalLinkIcon } from "lucide-react";
import { useText } from "@/src/Preferences";

export function ExternalLink({
  href,
  children,
  context,
}: {
  href: string;
  children: string;
  context?: string;
}) {
  const t = useText();
  if (!validLink(href)) return null;
  const hint = t("새 탭에서 열기", "新しいタブで開く");
  return (
    <a
      className="link external-link"
      href={href.trim()}
      target="_blank"
      rel="noopener noreferrer"
      title={hint}
      aria-label={[children, context, hint].filter(Boolean).join(" · ")}
    >
      {children}
      <ExternalLinkIcon size={15} aria-hidden />
    </a>
  );
}
