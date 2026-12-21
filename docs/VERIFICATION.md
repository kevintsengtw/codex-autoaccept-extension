# Verification — 2026-10-08

- `npm run check`: passed with checkJs enabled and VS Code 1.96 API types.
- `npm test`: 15 tests, including real xterm ANSI processing, mocked shell-execution lifecycle, dry run, switching OFF while evaluation is pending, end/close cancellation, RPC decisions, malformed settings, and patch restoration/hash checks.
- `npm run package`: produced `codex-autoaccept-0.1.0.vsix`. Bundle has no native PTY dependency and includes GUI runtime and third-party license notice.
- `npm audit --omit=dev`: zero runtime dependency advisories. Development packaging dependency `@vscode/vsce` has six transitive high advisories involving braces/secretlint; `npm audit fix` found no resolved upgrade in the installed version range. These dependencies are not included in the VSIX.
- Read-only compatibility check: loaded installed `openai.chatgpt 26.1002.51308` bundle, verified a unique adapter anchor and parsed the modified source with `vm.Script`. The installed bundle was not changed.
- User-provided reference reviewed: varfmx/claude-code-auto-accept, commit `9e38ba1a974db9754f6519e42e6e5e7c7d46800b`, `src/extension.ts`.

Not performed: installing the VSIX into the user's normal VS Code profile, altering the installed Codex extension, authenticated live GUI/CLI approvals, enterprise MDM/policy validation, Windows/remote-host end-to-end tests. Unit/mock tests do not establish those outcomes. GUI compatibility is tied to the observed bundle layout; terminal recognition is tied to the official English approval menu.


## 0.1.1 — status toggle fix

19 unit/lifecycle tests passed, including missing configuration notifications, invalid unrelated settings, failed write/retry and serialized rapid clicks. checkJs passed. A real VS Code Extension Host was launched with separate temporary user-data/extensions directories: the toggle command saved true then false in actual user settings, did the same with an invalid terminalRows value, and returned to false after two rapid clicks. The normal user profile was not changed by this test. Test runner: test/vscode/run.cjs. Real host testing verifies command/config persistence; status text rendering is additionally checked in unit tests. The exact trigger in the user's reported Windows environment remains unobserved.


## User-reported company Windows GUI verification — 2026-10-09

The user confirmed VS Code GUI auto-accept works with Codex Auto-Accept 0.1.1 and official openai.chatgpt 26.1002.51308, including the Traditional Chinese “允許一次” prompt. The initial ON-but-no-approval result was resolved by executing Install / Repair Codex GUI Integration and reloading. This is user-reported live verification; it does not establish VS Code integrated-terminal CLI or Windows Terminal CLI results. Those remain pending. Earlier “Not performed” entries describe the original build-time scope.

## VS Code GUI compatibility fix for 0.1.2 — 2026-11-23

- The 0.1.1 patcher rejected the Codex 26.1117.31558 and 26.1117.41037 bundles when the minifier renamed the request variable. 0.1.2 matched the request route and passed syntax, installation, repeat installation, and byte-for-byte restoration checks on copies of macOS arm64 bundles 26.1111.21308, 26.1117.31558, and 26.1117.41037.
- An isolated VS Code 1.147.0 Extension Host ran Install / Repair and loaded the patched Codex 26.1117.41037 extension on the next launch. With a simulated app-server, ON sent one `accept` for each of two command requests and one file-change request. The denied command, permission request, and command sent after toggling OFF received no automatic response.
- All 21 unit and lifecycle tests passed, along with `npm run check` and VSIX packaging. The regular user profile and installed extension bundles were left untouched.
- The repository VSIX includes the updated README. Its manifest and compiled JavaScript match the package used for the Extension Host test. The package checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

### Company computer follow-up — 2026-11-23

After installing Auto-Accept 0.1.2 on the company computer with VS Code 1.147.0 and Codex 26.1117.41037, the user reported seeing no confirmation dialogs during use so far. This is a preliminary observation from regular use. Individual approval requests and responses were outside the scope of the report.

### Codex update follow-up — 2026-11-24

- The reported Codex version was 26.1120.41423. The Marketplace catalog returned 26.51120.41243 for this release date. Verification below applies to that published build.
- The Windows x64 and macOS arm64 packages for 26.51120.41243 contained byte-identical extension JavaScript. On copies of both bundles, 0.1.2 passed installation, repeat installation, and byte-for-byte restoration.
- In an isolated macOS VS Code 1.147.0 Extension Host with a simulated app-server, 0.1.2 was ON before GUI integration and left the command request pending. After running Install / Repair and reopening the host, it sent one `accept` per eligible command or file-change request. The denied command, permission request, and command sent after switching OFF received no automatic response.

### 0.1.3 — automatic GUI integration on startup after a Codex update

- Tested the packaged 0.1.3 VSIX in an isolated macOS VS Code 1.147.0 profile with Auto-Accept ON. An existing 26.1117.41037 installation with the 0.1.2 patch still sent single approvals.
- Installed the official 26.51120.41243 VSIX into the same profile through the VS Code CLI. On the first launch after the update, 0.1.3 installed the integration during startup. With a simulated app-server, it sent one `accept` for each eligible request without a manual repair command or a second reload. Denied commands, permission requests, and commands after switching OFF received no automatic approval.
- All 24 unit and lifecycle tests passed, including reload status when an extension entry point is already loaded, error status for unsupported bundles, and manual mode after explicitly restoring the original bundle. Type checking and the VSIX checksum passed.

### Company computer verification for 0.1.3 — 2026-11-24

In a follow-up to the Codex update report, the user confirmed that Auto-Accept 0.1.3 successfully auto-approved Codex GUI requests on their company computer.

The repository VSIX was rebuilt with the updated README and verified to contain the same manifest and compiled JavaScript as the tested package. Its checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

## 0.1.4 — detect a stale extension host and repair same-path replacement — 2026-11-25

- The local macOS Codex 26.1120.41243 and 26.1120.50957 builds contain byte-identical extension JavaScript and bundled Codex executables. The official Marketplace Windows x64 package 26.51120.50957 contains the same extension JavaScript. The patched request route is compatible with these copies.
- In VS Code 1.147.0 with the exact local Codex 26.1120.50957 build and a simulated app-server, the packaged 0.1.3 worked on a clean start. To reproduce the failure, the host first loaded the unpatched bundle and a separate patch operation then updated the files on disk. 0.1.3 logged “already installed” and left an eligible command request pending.
- With packaged 0.1.4 in the same scenario, the host logged that it needed a reload. Reopening the same profile restored one-time command and file-change approvals. On a separate 0.1.4 cold start, the integration loaded automatically, recovered after the bundle at the same path was replaced with its verified original bytes, and continued approving eligible requests once.
- 30 unit and lifecycle tests, TypeScript checking, and the 0.1.4 VSIX checksum passed. The running-host tests used macOS.

### Company computer verification for 0.1.4 — 2026-11-25

The user confirmed that Auto-Accept 0.1.4 worked on their company computer. The repository VSIX was rebuilt with the updated README. Its manifest and compiled JavaScript match the verified package, and its checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

## 0.1.5 — integrate at module load — 2026-12-10

- The installed macOS Codex 26.1204.51411 entry point matched the official Marketplace Windows x64 package 26.51204.51411 byte for byte. The bundled Codex CLI identified itself as 0.176.0-alpha.10. Its generated app-server schema retained the standard one-time command and file-change decisions.
- An isolated VS Code 1.150.0 Extension Host ran both VSIX versions with a simulated app-server. 0.1.4 approved ordinary requests on a clean profile. In a separate test, the new official entry point replaced the previous build while an older Auto-Accept backup remained in the directory. 0.1.4 logged a hash conflict and left the requests pending.
- 0.1.5 approved eligible requests once with the same older backup in place, with a clean installation, and with a verified 0.1.4 patch still on disk. Each test compared the official entry point byte for byte. Turning OFF returned the next command to manual approval.
- Modern Extension Hosts use Node's [synchronous module load hook](https://nodejs.org/api/module.html#synchronous-customization-hooks) for the registered Codex entry point. Older Extension Hosts retain the disk integration. The 32 unit and lifecycle tests and TypeScript checking passed.

### Company computer verification for 0.1.5 — 2026-12-10

The user confirmed that Auto-Accept 0.1.5 worked after installing the VSIX on their company computer. The repository VSIX was rebuilt with the updated README. Its manifests and compiled JavaScript match the tested package. The updated checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

## 0.1.6 — recover when Codex loads before the integration — 2026-12-14

- The macOS Codex 26.1209.41427 entry point and the official Marketplace Windows x64 package 26.51209.41427 entry point matched byte for byte. The Codex CLI 0.177.4 generated the same command and file-change approval schemas as the previous build. The 0.1.5 VSIX passed standard simulated approvals on a clean VS Code 1.150.0 profile.
- In a separate macOS VS Code 1.150.0 profile, a test-only manifest dependency forced Codex 26.1209.41427 to load first. The unpatched host left eligible requests pending and showed GUI RELOAD under both 0.1.5 and 0.1.6. With the 0.1.6 disk repair prepared before the next launch, the same startup order reached GUI READY and returned one acceptance per eligible command or file request.
- The regular 0.1.6 startup continued to use the in-memory integration. The tests also left commands with missing text, explicit human checkpoints, and terminal input approvals unanswered. Turning OFF left the next eligible command pending. The 35 tests, TypeScript check, and VSIX checksum passed.

### Company computer verification for 0.1.6 — 2026-12-14

The user reported that Auto-Accept resumed working with Codex 26.1209.41427 after selecting **Repair on Disk and Reload** in 0.1.6 and reloading VS Code.

The repository VSIX includes the updated README. Its manifests and compiled JavaScript match the tested package. Its checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

## 0.1.7 — automatic repair after Codex updates — 2026-12-14

- An isolated macOS VS Code 1.150.0 profile ran the packaged 0.1.7 extension with Codex 26.1204.51411 and a simulated app-server. While the older version was still running, the VS Code CLI installed a local update fixture containing the official Codex 26.1209.41427 manifest and entry point. 0.1.7 detected the new registration, verified and backed up the new entry point, and prepared its integration automatically.
- On the next launch of the same profile, a test-only dependency forced the update to load before Auto-Accept. The running host reported GUI READY and accepted each eligible simulated command or file-change request once. The explicit human checkpoint and the request after switching OFF stayed manual.
- A separate launch started with the same update's original entry point on disk and forced Codex to load first again. 0.1.7 repaired the entry point automatically and reported that a reload was needed while the window and pending request remained open.
- 38 unit and lifecycle tests, TypeScript checking, and the VSIX SHA-256 check passed.

### User follow-up for 0.1.7 — 2026-12-15

The user reported that 0.1.7 auto-approved most requests in regular use. A few Python command requests still prompted for manual confirmation. The report did not include the GUI decision reason or cover another Codex update after installing 0.1.7.

The repository VSIX includes the updated README. Its manifests and compiled JavaScript match the tested package. Its checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

## 0.1.8 — Codex 26.1215.41732 compatibility

- Auto-Accept 0.1.7 rejected the original 26.1215.41732 bundle. Codex added a replay branch for submitted user input and separated ordinary responses from responses containing user answers. 0.1.8 verifies both new branches and applies the integration after the replay check.
- The macOS 26.1215.41732 and official Marketplace Windows x64 26.51215.41732 entry points matched byte for byte. On a copy of the Windows entry point, disk installation, repeated installation, in-memory integration, and byte-for-byte restore passed.
- Two isolated VS Code 1.151.1 profiles exercised the packaged runtime with a simulated app-server. Both in-memory integration and a disk repair with Codex forced to load first sent one acceptance per eligible command or file-change request. The explicit human checkpoint and the request after switching OFF remained pending.
- All 39 tests, type checking, and the 0.1.8 VSIX checksum passed.

### Company computer verification for 0.1.8

The user confirmed that **Repair on Disk and Reload** completed successfully in Auto-Accept 0.1.8 with Codex 26.1215.41732. Automatic approvals resumed after reloading VS Code.

The repository VSIX includes the updated README. Its manifests and compiled JavaScript match the tested package. Its checksum is listed in [SHA256SUMS](../artifacts/SHA256SUMS).

## 自動相容性測試

`npm run test:compatibility` 會查詢官方 `openai.chatgpt` 正式版，分別追蹤 macOS 主機架構與 Windows x64。第一次為每個平台測試最新正式版，之後測試每個首次發現的版本。測試只擷取官方套件的 manifest 和 extension-host bundle 到暫存目錄。

- macOS 本機測試會為每個平台的官方 bundle 使用兩組隔離的 VS Code 設定檔。記憶體整合案例檢查原始檔的完整性。磁碟修復案例驗證重複修復的結果，再開啟新的 VS Code extension host 並讓 Codex 優先載入，最後確認還原後與原始檔逐位元組一致。
- 兩案皆用模擬後端確認命令和檔案變更各獲得一次核准，人工確認和 OFF 案例保持待確認。通知按鈕及重載命令的連接另由 `npm test` 驗證。Windows 桌面端和公司管理設定需在 Windows 環境驗收。
- `pass` 和 `fail` 結果儲存在 `.compatibility/marketplace.json`。指令回傳 `0` 表示通過或沒有新版，`1` 表示測試失敗，`2` 表示監控或測試環境有問題。未取得的套件或未完成的測試會在下次重試。

可用 `npm run test:compatibility -- "/path/to/pristine-codex-extension"` 重測既有 macOS 版。指定的目錄需有原始 `package.json` 與 `out/extension.js`。測試會複製檔案並保留原安裝。

首輪驗證使用 Auto-Accept 0.1.8、Marketplace Codex 26.1215.41732 和 macOS VS Code 1.151.1。macOS arm64 與 Windows x64 套件都通過 Auto-Accept 及磁碟修復重啟測試。另以 Auto-Accept 0.1.7 重測同版 Codex，確認兩個案例都回報相容性失敗。

### GitHub Actions 的 Windows 驗證

Mac 上原本每兩小時執行的本機排程已暫停。定期檢查改由 GitHub 託管的 Windows x64 runner 負責，Mac 上仍可手動執行相容性測試。

- [Windows 工作流程](https://github.com/kevintsengtw/codex-autoaccept-extension/actions/workflows/codex-compatibility.yml) 每兩小時在 GitHub 託管的 `windows-2025` runner 查詢 Windows x64 正式版。有待測版本時，下載正式版 VS Code 並啟動兩組獨立的 Windows extension host。命令與檔案核准經由本機模擬後端測試；**Repair on Disk and Reload** 的通知動作另由單元測試驗證，磁碟修復、重新啟動和還原則在 Windows 主機上驗證。
- 工作流程快取保存已測版本與結果，測試失敗也會保存已確認的結果。工作流程摘要會列出 Codex、Auto-Accept、VS Code 版本和失敗階段。測試環境錯誤會標記失敗，待測版本留給下次排程重試。手動按 **Run workflow** 可強制重測最新版本。
- 排程通知會送給設定排程的 GitHub 帳號，收取方式依該帳號的 [Actions 通知設定](https://github.com/settings/notifications)。GitHub 可能在公開儲存庫連續 60 天無活動後停用排程，可從 Actions 重新啟用。 [GitHub 排程通知說明](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs) · [GitHub 排程規則](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

2026-12-21 在 GitHub 託管的 Windows x64 runner 上，以 VS Code 1.151.1、Codex 26.1215.41732 和 Auto-Accept 0.1.8 完成首輪驗證。Auto-Accept、磁碟修復重啟、備份還原及修復通知動作測試均通過，已測版本也成功寫入快取。[Windows 驗證結果](https://github.com/kevintsengtw/codex-autoaccept-extension/actions/runs/50742803482)

後續用與排程相同的非強制模式執行，工作流程讀回同一份快取並回報 `no-new-version`。[快取驗證結果](https://github.com/kevintsengtw/codex-autoaccept-extension/actions/runs/50743121464)

2026-12-21 06:40 UTC，GitHub 首次以 `schedule` 事件自動觸發工作流程。執行成功，讀回首輪 Windows 驗證的快取並回報 `no-new-version`，因此沿用已測版本的結果。[首次自動排程結果](https://github.com/kevintsengtw/codex-autoaccept-extension/actions/runs/50744886771)
