import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Plug } from "lucide-react";
import { usePreferences, useText } from "./Preferences";
import { useSession } from "./Start";
import { request, type RecordError } from "./records";
import { ask } from "./shared/ui/Confirm";
import { Select } from "./shared/ui/Select";
import { Switch } from "./shared/ui/Switch";
import { CopyField } from "./shared/ui/CopyField";
import "./tool-connections.css";

const tools = ["Claude Code", "Codex", "other"] as const;
type Tool = (typeof tools)[number];
type Connection = {
  id: string;
  label: string;
  created: number;
  used: number | null;
  scope: "read" | "write";
  sensitive: boolean;
  expires: number;
};
type Made = Connection & { token: string; tool: Tool };

// AI tools use the planner through /mcp with a token made here.
export function ToolConnections() {
  const { prefs } = usePreferences();
  const { mode } = useSession();
  const access = mode === "access";
  const t = useText();
  const [connections, setConnections] = useState<Connection[]>();
  const [failed, setFailed] = useState(false);
  const [tool, pick] = useState<Tool>("Claude Code");
  const [name, setName] = useState("");
  const [write, setWrite] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [days, setDays] = useState("30");
  const [made, setMade] = useState<Made>();
  const [busy, setBusy] = useState(false);
  const [problem, report] = useState("");
  const section = useRef<HTMLElement>(null);
  const turn = useRef(0);

  async function load() {
    const id = ++turn.current;
    try {
      const list = await request("mcp-tokens");
      if (id !== turn.current) return;
      setConnections(list);
      setFailed(false);
    } catch {
      if (id === turn.current) setFailed(true);
    }
  }
  useEffect(() => {
    void load();
    // The tools may have used their connections in the meantime.
    window.addEventListener("focus", load);
    return () => {
      turn.current++;
      window.removeEventListener("focus", load);
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    report("");
    try {
      const label = tool === "other" ? name : tool;
      const added = await request("mcp-tokens", "POST", JSON.stringify({
        label, scope: write ? "write" : "read", sensitive, days: Number(days),
      }));
      setWrite(false);
      setSensitive(false);
      setDays("30");
      setMade({ ...added, tool });
      setName("");
      void load();
    } catch {
      report(
        t(
          "연결을 만들지 못했습니다. 다시 시도하세요.",
          "接続を作成できませんでした。もう一度お試しください。",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  function hide() {
    setMade(undefined);
    section.current?.focus({ preventScroll: true });
  }
  async function remove({ id, label }: Connection) {
    const answer = await ask({
      title: t(`${label} 연결을 해제할까요?`, `${label} との接続を解除しますか？`),
      message: t(
        "이 도구는 더 이상 플래너 기록을 읽거나 바꿀 수 없습니다. 도구에 등록한 플래너 설정은 그 도구에서 지우세요.",
        "このツールからプランナーの記録を読み取ったり変更したりできなくなります。ツールに登録したプランナーの設定は、そのツールで削除してください。",
      ),
      confirm: t("연결 해제", "接続を解除"),
      danger: true,
    });
    if (answer !== "confirm") return;
    report("");
    try {
      await request("mcp-tokens/" + id, "DELETE");
    } catch (e) {
      // 404: already removed in another window.
      if ((e as RecordError).status !== 404)
        return report(
          t(
            "연결을 해제하지 못했습니다. 다시 시도하세요.",
            "接続を解除できませんでした。もう一度お試しください。",
          ),
        );
    }
    if (made && made.id !== id) section.current?.focus({ preventScroll: true });
    else hide();
    await load();
  }

  const time = (at: number) => new Date(at).toLocaleString(prefs.ja ? "ja-JP" : "ko-KR");
  return (
    <section
      id="tools"
      ref={section}
      tabIndex={-1}
      className="paper tool-connections"
      aria-labelledby="tools-title"
    >
      <h2 className="flex" id="tools-title">
        <Plug size={19} className="setup-icon" aria-hidden />
        {t("외부 AI 도구 연결", "外部AIツールの接続")}
      </h2>
      <p>
        {access
          ? t(
              "Claude Code나 Codex 같은 AI 도구로 플래너 기록을 찾아 읽고, 추가하고, 수정할 수 있습니다. Cloudflare Access 서비스 토큰과 아래에서 만든 연결 토큰을 함께 등록해야 연결됩니다. 웹 브라우저에서 쓰는 ChatGPT와 Claude는 연결할 수 없습니다.",
              "Claude Code や Codex などの AI ツールから、プランナーの記録を検索・閲覧・追加・変更できます。Cloudflare Access のサービストークンと、ここで作成した接続トークンの両方を登録する必要があります。ブラウザーで使う ChatGPT と Claude は接続できません。",
            )
          : t(
              "이 컴퓨터에서 실행하는 Claude Code나 Codex 같은 AI 도구로 플래너 기록을 찾아 읽고, 추가하고, 수정할 수 있습니다. 플래너 서버가 실행되는 동안에만 작동합니다. 웹 브라우저에서 쓰는 ChatGPT와 Claude는 연결할 수 없습니다.",
              "このパソコンで動かす Claude Code や Codex などの AI ツールから、プランナーの記録を検索・閲覧・追加・変更できます。プランナーのサーバーの実行中だけ使えます。ブラウザーで使う ChatGPT と Claude は接続できません。",
            )}
      </p>
      <p>
        {t(
          "기본 권한은 읽기 전용입니다. 연락처와 연봉 항목은 별도로 허용해야 합니다. 메모 등 자유 입력란에 적은 개인정보는 그대로 AI 서비스에 전송될 수 있습니다. 기록 삭제와 첨부 파일·녹음 열기는 허용되지 않습니다.",
          "初期設定は読み取り専用です。連絡先と年収の項目には別途許可が必要です。メモなどの自由記述欄に入力した個人情報はそのまま AI サービスに送信される場合があります。記録の削除や添付ファイルと録音を開くことはできません。",
        )}
      </p>
      {failed && (
        <p role="alert">
          {t("연결 목록을 불러오지 못했습니다.", "接続の一覧を読み込めませんでした。")}{" "}
          <button onClick={load}>{t("다시 시도")}</button>
        </p>
      )}
      {connections?.length ? (
        <ul className="tool-list" aria-label={t("연결한 도구", "接続したツール")}>
          {connections.map((item) => (
            <li className="setting-row" key={item.id}>
              <div>
                <b>{item.label}</b>
                <small>
                  {item.scope === "write" ? t("읽기·쓰기", "読み書き") : t("읽기 전용", "読み取り専用")}
                  {item.sensitive && t(" · 연락처·연봉 포함", " · 連絡先・年収を含む")}
                  {" · "}
                  {item.expires > Date.now()
                    ? t("만료 예정 ", "有効期限 ") + time(item.expires)
                    : t("만료됨", "期限切れ")}
                </small>
                <small>
                  {time(item.created) + t(" 연결", " 接続") + " · "}
                  {item.used
                    ? t("마지막 사용 ", "最終利用 ") + time(item.used)
                    : t("아직 사용하지 않음", "まだ使用されていません")}
                </small>
              </div>
              <button
                className="link"
                aria-label={t(`${item.label} 연결 해제`, `${item.label} の接続を解除`)}
                onClick={() => remove(item)}
              >
                {t("연결 해제", "接続を解除")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        !failed && (
          <p role="status">
            {connections
              ? t("연결한 도구가 없습니다.", "接続したツールはありません。")
              : t("불러오는 중…")}
          </p>
        )
      )}
      {made ? (
        <Instructions key={made.id} made={made} access={access} close={hide} />
      ) : (
        <form className="tool-form" onSubmit={create}>
          <div className="choice-field">
            <small>{t("연결할 도구", "接続するツール")}</small>
            <div
              className="panel-tabs"
              role="group"
              aria-label={t("연결할 도구", "接続するツール")}
            >
              {tools.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tool === value}
                  onClick={() => pick(value)}
                >
                  {value === "other" ? t("다른 도구", "ほかのツール") : value}
                </button>
              ))}
            </div>
          </div>
          {tool === "other" && (
            <label className="choice-field">
              <small>{t("도구 이름", "ツール名")}</small>
              <input
                value={name}
                maxLength={60}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <div className="choice-field">
            <small>{t("유효 기간", "有効期間")}</small>
            <Select
              label={t("유효 기간", "有効期間")}
              options={["7", "30", "90"]}
              optionLabel={value => value + t("일", "日")}
              value={days}
              onChange={setDays}
            />
          </div>
          <div className="tool-permissions">
            <Switch label={t("기록 추가·수정 허용", "記録の追加・編集を許可")} checked={write} set={setWrite} />
            <Switch label={t("연락처·연봉 포함", "連絡先・年収を含める")} checked={sensitive} set={setSensitive} />
          </div>
          <button
            className="primary"
            aria-busy={busy}
            disabled={busy || (tool === "other" && !name.trim())}
          >
            {t("연결 만들기", "接続を作成")}
          </button>
        </form>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}

const cleanHeader = (value: string) => value.trim().replace(/["\\\r\n]/g, "");

// The server keeps only a hash of the token, so these cannot be shown again.
function Instructions({
  made,
  access,
  close,
}: {
  made: Made;
  access: boolean;
  close: () => void;
}) {
  const t = useText();
  const heading = useRef<HTMLHeadingElement>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  useEffect(() => heading.current?.focus(), []);
  const address = location.origin + "/mcp";
  const bearer = "Bearer " + made.token;
  const cfId = cleanHeader(clientId) || "<CF_ACCESS_CLIENT_ID>";
  const cfSecret = cleanHeader(clientSecret) || "<CF_ACCESS_CLIENT_SECRET>";
  const claudeCommand = access
    ? `claude mcp add --transport http --scope user career-planner ${address} --header "Authorization: ${bearer}" --header "CF-Access-Client-Id: ${cfId}" --header "CF-Access-Client-Secret: ${cfSecret}"`
    : `claude mcp add --transport http --scope user career-planner ${address} --header "Authorization: ${bearer}"`;
  const codexHeaders = access
    ? `{ "Authorization" = "${bearer}", "CF-Access-Client-Id" = "${cfId}", "CF-Access-Client-Secret" = "${cfSecret}" }`
    : `{ "Authorization" = "${bearer}" }`;
  const rawHeaders = access
    ? [
        "Authorization: " + bearer,
        "CF-Access-Client-Id: " + cfId,
        "CF-Access-Client-Secret: " + cfSecret,
      ].join("\n")
    : "Authorization: " + bearer;
  const steps: Record<Tool, ReactNode[]> = {
    "Claude Code": [
      <>
        {t(
          "터미널에서 아래 명령을 실행하세요. 모든 프로젝트에서 플래너를 사용할 수 있게 됩니다.",
          "ターミナルで次のコマンドを実行します。すべてのプロジェクトでプランナーを使えるようになります。",
        )}
        <CopyField value={claudeCommand} label={t("명령 복사", "コマンドをコピー")} />
        <p>
          {t("전에 등록한 적이 있으면 먼저 ", "以前に登録したことがある場合は、先に ")}
          <code>claude mcp remove career-planner</code>
          {t("를 실행하세요.", " を実行します。")}
        </p>
      </>,
      <>
        <code>claude mcp list</code>
        {t("를 실행해 ", " を実行し、")}
        <code>career-planner</code>
        {t("가 Connected로 표시되는지 확인하세요.", " が Connected と表示されることを確認します。")}
      </>,
    ],
    Codex: [
      <>
        <code>~/.codex/config.toml</code>
        {t(
          " 파일 끝에 아래 내용을 붙여 넣으세요. 파일이 없으면 새로 만드세요.",
          " の末尾に次の内容を貼り付けます。ファイルがなければ作成します。",
        )}
        <CopyField
          value={[
            "[mcp_servers.career-planner]",
            `url = "${address}"`,
            `http_headers = ${codexHeaders}`,
          ].join("\n")}
          label={t("설정 복사", "設定をコピー")}
        />
        <p>
          {t("파일에 이미 ", "ファイルにすでに ")}
          <code>[mcp_servers.career-planner]</code>
          {t(
            " 항목이 있으면 그 부분을 바꾸세요. 같은 항목이 두 개 있으면 Codex가 시작되지 않습니다.",
            " がある場合は、その部分を置き換えます。同じ項目が2つあると Codex が起動しません。",
          )}
        </p>
      </>,
      <>
        {t("Codex를 다시 시작한 뒤 ", "Codex を再起動し、")}
        <code>/mcp</code>
        {t("를 입력해 ", " と入力して ")}
        <code>career-planner</code>
        {t(
          "가 보이는지 확인하세요. ChatGPT 데스크톱 앱과 IDE 확장도 같은 파일을 사용합니다.",
          " が表示されることを確認します。ChatGPT デスクトップアプリと IDE 拡張も同じファイルを使います。",
        )}
      </>,
    ],
    other: [
      <>
        {t(
          "도구의 MCP 서버 설정에 아래 주소를 추가하세요. 전송 방식은 Streamable HTTP입니다.",
          "ツールの MCP サーバー設定に次のアドレスを追加します。通信方式は Streamable HTTP です。",
        )}
        <CopyField value={address} label={t("주소 복사", "アドレスをコピー")} />
      </>,
      <>
        {t(
          "같은 설정에 아래 요청 헤더를 추가하세요.",
          "同じ設定に次のリクエストヘッダーを追加します。",
        )}
        <CopyField value={rawHeaders} label={t("헤더 복사", "ヘッダーをコピー")} />
      </>,
    ],
  };
  const last = t(
    "도구를 새로 시작하고 “플래너에서 이번 주 일정을 알려 줘”처럼 요청해 보세요.",
    "ツールを起動し直して、「プランナーで今週の予定を教えて」のように頼んでみてください。",
  );
  return (
    <div className="setup">
      <h3 ref={heading} tabIndex={-1}>
        {t(`${made.label} 연결 방법`, `${made.label} の接続方法`)}
      </h3>
      <p>
        {t(
          "아래 내용에는 플래너에 접근하는 토큰이 들어 있습니다. 지금만 볼 수 있으니 설정을 마친 뒤 ‘완료’를 누르고, 다른 사람과 공유하지 마세요.",
          "以下にはプランナーにアクセスするためのトークンが含まれています。今しか表示されないため、設定を終えてから「完了」を押してください。ほかの人とは共有しないでください。",
        )}
      </p>
      {access && (
        <div className="access-service-fields">
          <p>
            {t(
              "Cloudflare Zero Trust의 Service Auth 정책에 등록한 서비스 토큰 값을 아래에 입력하면 복사할 명령에 함께 들어갑니다(이 브라우저에서만 조합하며 서버로 보내지 않습니다). 비워 두면 붙여 넣은 뒤 직접 바꾸세요.",
              "Cloudflare Zero Trust の Service Auth ポリシーに登録したサービストークンの値を入力すると、コピーする設定に反映されます（このブラウザー内だけで組み立てられ、サーバーには送信されません）。空欄のままコピーして後から置き換えることもできます。",
            )}
          </p>
          <div className="access-service-inputs">
            <label className="choice-field">
              <small>CF-Access-Client-Id</small>
              <input
                value={clientId}
                placeholder="<CF_ACCESS_CLIENT_ID>"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setClientId(e.target.value)}
              />
            </label>
            <label className="choice-field">
              <small>CF-Access-Client-Secret</small>
              <input
                type="password"
                value={clientSecret}
                placeholder="<CF_ACCESS_CLIENT_SECRET>"
                autoComplete="off"
                onChange={(e) => setClientSecret(e.target.value)}
              />
            </label>
          </div>
        </div>
      )}
      <ol>
        {[...steps[made.tool], last].map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
      <button className="primary" onClick={close}>
        {t("완료", "完了")}
      </button>
    </div>
  );
}
