import { useText } from "@/src/Preferences";

import { Dialog } from "@base-ui/react/dialog";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Settings,
  BookOpen,
  ClipboardList,
  CalendarCheck2,
  Menu,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  X,
} from "lucide-react";
import { AccountPopover } from "./account-popover";
import { deskTitle } from "@/src/shared/config/wording";
import {
  workspaceGroupTitles,
  workspacePath,
  type WorkspaceGroup,
} from "@/src/shared/config/workspace-navigation";

const icons = {
  home: CalendarCheck2,
  documents: UserRound,
  applications: ClipboardList,
  interviews: MessageSquareText,
  references: BookOpen,
  settings: Settings,
} satisfies Record<WorkspaceGroup, typeof CalendarCheck2>;
const groups = Object.keys(workspaceGroupTitles) as WorkspaceGroup[];
const sidebarPreferenceKey = "career-desk-sidebar";
function readCollapsed() {
  try {
    return localStorage.getItem(sidebarPreferenceKey) === "collapsed";
  } catch {
    return false;
  }
}

type Navigate = (
  event: MouseEvent<HTMLAnchorElement>,
  group: WorkspaceGroup,
) => void;

function Brand({ navigate }: { navigate: Navigate }) {
  const t = useText();
  return (
    <a
      href={workspacePath("home")}
      className="brand"
      aria-label={t(deskTitle)}
      onClick={(event) => navigate(event, "home")}
    >
      <img
        className="brand-symbol"
        src="/mark.svg?v=23j"
        width="36"
        height="36"
        alt=""
      />
      <span className="brand-name">{t(deskTitle)}</span>
    </a>
  );
}

function SidebarContent({
  group,
  navigate,
  control,
  id,
  remaining = 0,
}: {
  group: WorkspaceGroup;
  navigate: Navigate;
  control: ReactNode;
  id?: string;
  remaining?: number;
}) {
  const t = useText();
  return (
    <>
      <div className="sidebar-head">
        <Brand navigate={navigate} />
        {control}
      </div>
      <nav id={id} className="sidebar-nav" aria-label={t("워크스페이스")}>
        {groups.map((key) => {
          const Icon = icons[key];
          const label = t(workspaceGroupTitles[key]);
          return (
            <a
              key={key}
              href={workspacePath(key)}
              className="nav-item"
              aria-current={key === group ? "page" : undefined}
              aria-label={label}
              title={label}
              onClick={(event) => navigate(event, key)}
            >
              <Icon size={19} strokeWidth={1.8} aria-hidden />
              <span className="nav-name">{label}</span>
              {key === "home" && remaining > 0 && (
                <span className="remaining-today" aria-hidden>
                  {remaining}
                </span>
              )}
            </a>
          );
        })}
      </nav>
      <div className="sidebar-bottom">
        <AccountPopover key={group} />
      </div>
    </>
  );
}

export function WorkspaceSidebar({
  group,
  onNavigate,
  remaining,
}: {
  remaining: number;
  group: WorkspaceGroup;
  onNavigate: (group: WorkspaceGroup) => void;
}) {
  const t = useText();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const tabletTrigger = useRef<HTMLButtonElement>(null);
  const desktopToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const syncCollapsed = (event: StorageEvent) => {
      if (event.key === sidebarPreferenceKey || event.key === null)
        setCollapsed(readCollapsed());
    };
    const laptop = window.matchMedia("(min-width: 1024px)");
    const closeDrawer = () => setDrawerOpen(false);
    const resize = () => {
      if (laptop.matches) closeDrawer();
    };
    laptop.addEventListener("change", resize);
    window.addEventListener("popstate", closeDrawer);
    window.addEventListener("storage", syncCollapsed);
    return () => {
      laptop.removeEventListener("change", resize);
      window.removeEventListener("popstate", closeDrawer);
      window.removeEventListener("storage", syncCollapsed);
    };
  }, []);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(
        sidebarPreferenceKey,
        next ? "collapsed" : "expanded",
      );
    } catch {}
  }

  function navigate(
    event: MouseEvent<HTMLAnchorElement>,
    target: WorkspaceGroup,
  ) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    setDrawerOpen(false);
    if (target !== group) onNavigate(target);
  }

  const toggleLabel = collapsed ? t("사이드바 펼치기") : t("사이드바 접기");
  const drawerLabel = t("사이드 메뉴 열기");

  return (
    <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
      <a
        className="skip-to-workspace"
        href="#workspace"
        onClick={(event) => {
          // A hash-only navigation would also change the legacy workspace route.
          event.preventDefault();
          document.getElementById("workspace")?.focus();
        }}
      >
        {t("본문으로 건너뛰기", "本文へ移動")}
      </a>
      <aside className="sidebar" data-collapsed={collapsed || undefined}>
        <SidebarContent
          id="workspace-navigation"
          remaining={remaining}
          group={group}
          navigate={navigate}
          control={
            <>
              <Dialog.Trigger
                className="icon-button sidebar-open"
                ref={tabletTrigger}
                title={drawerLabel}
                aria-label={drawerLabel}
              >
                <PanelLeftOpen size={20} aria-hidden />
              </Dialog.Trigger>
              <button
                className="icon-button sidebar-toggle"
                ref={desktopToggle}
                type="button"
                title={toggleLabel}
                aria-label={toggleLabel}
                aria-controls="workspace-navigation"
                aria-expanded={!collapsed}
                onClick={toggleSidebar}
              >
                {collapsed ? (
                  <PanelLeftOpen size={19} aria-hidden />
                ) : (
                  <PanelLeftClose size={19} aria-hidden />
                )}
              </button>
            </>
          }
        />
      </aside>
      <header className="mobile-workspace-bar">
        <Dialog.Trigger
          className="icon-button"
          ref={mobileTrigger}
          aria-label={drawerLabel}
        >
          <Menu size={22} aria-hidden />
        </Dialog.Trigger>
        <Brand navigate={navigate} />
      </header>
      <Dialog.Portal>
        <Dialog.Backdrop className="dialog-backdrop" />
        <Dialog.Popup
          className="navigation-drawer"
          aria-label={t("사이드 메뉴")}
          initialFocus={closeButton}
          finalFocus={() =>
            [
              mobileTrigger.current,
              tabletTrigger.current,
              desktopToggle.current,
            ].find((button) => button?.getClientRects().length) ?? null
          }
        >
          <div className="navigation-drawer-inner">
            <SidebarContent
              remaining={remaining}
              group={group}
              navigate={navigate}
              control={
                <Dialog.Close
                  className="icon-button"
                  ref={closeButton}
                  aria-label={t("사이드 메뉴 닫기")}
                >
                  <X size={22} aria-hidden />
                </Dialog.Close>
              }
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
