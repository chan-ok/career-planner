import { Popover } from "@base-ui/react/popover";
import { ChevronsUpDown, UserRound } from "lucide-react";
import { useText } from "@/src/Preferences";
import { Logout, useSession } from "@/src/Start";
import { ThemePicker } from "./theme-picker";

export function AccountPopover() {
  const t = useText();
  const { mode, email } = useSession();
  const access = mode === "access";
  const name = access ? t("내 계정", "マイアカウント") : t("로컬 사용자", "ローカルユーザー");
  const detail = access
    ? email || "Cloudflare Access"
    : t("이 기기의 세션", "この端末のセッション");
  const menu = t("계정 메뉴", "アカウントメニュー");
  return (
    <Popover.Root>
      <Popover.Trigger
        className="account-trigger"
        aria-label={`${menu} · ${name}`}
        title={menu}
      >
        <span className="account-avatar">
          <UserRound size={19} aria-hidden />
        </span>
        <span className="account-identity">
          <b>{name}</b>
          <small>{detail}</small>
        </span>
        <ChevronsUpDown className="account-chevron" size={16} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="account-positioner"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={10}
        >
          <Popover.Popup className="account-popup" aria-label={menu}>
            <div className="account-appearance">
              <b>{t("화면 모드")}</b>
              <ThemePicker />
            </div>
            <div className="account-actions">
              <Logout />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
