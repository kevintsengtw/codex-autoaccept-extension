# GitHub Copilot Auto-Accept（繁體中文測試版）

**[下載 copilot-autoaccept-0.2.0.vsix](https://github.com/kevintsengtw/codex-autoaccept-extension/raw/refs/heads/main/artifacts/copilot-autoaccept-0.2.0.vsix)** · [核對 SHA-256](../artifacts/SHA256SUMS)

獨立的非官方 VS Code 擴充套件 `local-tools.copilot-autoaccept`。第一次安裝預設 OFF。使用 VS Code 內建終端機與檔案編輯規則，不修改 Codex、Copilot 或 VS Code 程式檔。工作階段模式會在本機處理 Copilot 交給掛鉤的事件。不外傳資料，不保存聊天或命令內容。

## 在公司 Windows 電腦安裝

1. 下載上方的 VSIX。若要核對檔案，在下載資料夾開啟 PowerShell 執行 `Get-FileHash .\copilot-autoaccept-0.2.0.vsix -Algorithm SHA256`，與上方 SHA-256 清單的同名項目比對。
2. 在 VS Code 按 `Ctrl+Shift+X`，點擴充功能面板的「…」→「從 VSIX 安裝…」。選擇下載的檔案並重新載入視窗。
3. 確認狀態列版本為 **0.2.0**。請先依下節測試預覽模式。若公司限制安裝或使用掛鉤，請依公司流程辦理。

已在 macOS 繁中 VS Code 1.151.1 驗證套件載入、測試掛鉤清理與設定還原。工作階段核准使用模擬事件測試，公司 Windows 與實際 Copilot 工作階段仍待驗證。

## 0.2.0 工作階段自動核准（實驗功能）

這個模式使用 [Copilot 掛鉤](https://code.visualstudio.com/docs/agent-customization/hooks) 的 userPromptSubmitted 和 preToolUse 事件。只處理綁定後的新 Bash 和 PowerShell 呼叫。VS Code 的 acceptTool 會作用於當下的確認卡片，無法指定唯一的請求 ID，因此本版不代按按鈕。正在等待的提示仍須人工處理。

**只在你願意讓代理程式連續執行終端機命令，且組織允許時使用。** 可包含多行腳本、寫檔及對外操作。部分常見高風險字詞、沙箱例外請求或未知事件會交回原流程。文字檢查無法辨識間接呼叫或所有副作用。工作目錄比對不會限制命令能存取的路徑。掛鉤回傳允許後，實際處理仍取決於 Copilot 版本和政策。沒有掛鉤決策時，原本已設定的核准仍可能生效。

1. 舊版若已開啟規則，先關閉規則以便分辨測試結果。從 VSIX 安裝 0.2.0 並重新載入，開啟單一信任的本機測試資料夾。請使用新版 VS Code 的 Copilot 工作階段、手動權限和可信的 Node.js 18 以上。舊 Local 工作階段的掛鉤格式不同。公司若限制自訂掛鉤或要求逐次審閱，請勿啟用。
2. 點右下角 **Copilot OFF ｜ 規則 OFF · 0.2.0**。先查看「環境與公司政策診斷」，再選「工作階段預覽（不核准）」。如果找不到常用位置的 Node.js，請選擇已安裝的 node.exe 或 node。
3. 閱讀說明後按「啟動預覽」，複製綁定提示詞。在新的 Copilot 聊天貼上後送出。每次啟動的代碼都不同，只貼到要測試的那一個聊天。預設測試指令為 git status。
4. 狀態列由「預覽 待綁定」切至「預覽 0」表示已收到該資料夾的綁定事件。計數增加表示收到可處理的工具請求。這時仍可能出現確認提示。若一直待綁定，請用 /hooks 核對使用者掛鉤、執行環境、事件格式和工作目錄。請勿以畫面無提示推斷已生效。
5. 點「立即停止工作階段」。要正式測試時，選「啟動單一工作階段自動核准」，用新的代碼重新綁定。在同一聊天分別請它執行 git status 和一段不寫檔的多行 PowerShell。另一個聊天不應增加計數。自動計數代表套件做出的允許決策，無法證實最終執行結果。操作紀錄可從狀態列選單查看。
6. 點「立即停止工作階段」或 F1 搜尋同名命令。30 分鐘後也會停止。已經送出的核准無法撤回。規則 ON 和工作階段開關相互獨立，測試後請確認兩者都為 OFF。

### 掛鉤範圍與清理

啟動時暫時建立 `~/.copilot/hooks/local-tools-copilot-autoaccept-vscode.json`。設定 COPILOT_HOME 時改用該目錄下的 hooks。這是使用者層級的掛鉤，同一個使用者環境一次只開一個視窗。其他使用該目錄的 Copilot 工作階段也可能啟動本機掛鉤子程序。若 Node.js 無法執行，Copilot 可能將掛鉤錯誤視為拒絕，請立即停止測試。

子程序在本機檢查事件資料，經本機管道傳送綁定代碼、雜湊識別值與判斷結果。只有綁定的工作階段及相同工作目錄能收到允許。不要公開掛鉤檔、代碼或完整原生政策報告。停止時只移除本次建立且未被改動的設定。擴充套件儲存區保留無狀態的掛鉤程式，讓已快取的舊請求回到原流程。若 VS Code 異常退出，請先確認所有視窗均已停止，再核對並移除上面指定的殘留 JSON 檔，勿刪除整個 hooks 目錄。重新啟動不會自行恢復授權。

## 0.1.2 測試 Windows 固定路徑

若 PowerShell 找不到 spectra，請先查看「環境與公司政策診斷」中的 Spectra 固定路徑。檔案不存在時，請先確認實際安裝位置。確認檔案可信後，切 OFF 再開啟，勾選「Spectra 固定路徑查詢（Windows）」。另可勾選「Spectra 查詢與 PowerShell 清單」處理管線中的 Select-Object。兩組規則預設都不勾選。

選「測試 Spectra 固定路徑（複製提示詞）」並貼至新聊天。先測試單一命令 `& "$env:LOCALAPPDATA\Spectra\spectra.exe" list`。規則涵蓋相同路徑的版本、清單與簡單 decisions 查詢，不會授權任意變數指向的程式。含變數賦值的命令在 VS Code 1.151.1 的 PowerShell 核准流程中仍須確認。狀態列會顯示套件版本。套件不更動 PATH、不執行 Spectra。

## 0.1.1 新增 Spectra 查詢規則

從 0.1.0 升級時，先核對目前的勾選項目，再切 OFF。安裝新版本並重新載入，點「Copilot OFF ｜ 規則 OFF」→「開啟並選取規則」，勾選「Spectra 查詢與 PowerShell 清單」以及要保留的項目，確認後再測試新請求。預設不會增加任何權限。

這組規則分別比對 `spectra --version`、`spectra list`、簡單關鍵字的 `spectra decisions "關鍵字" --json`（限英數開頭與英數、空白、點、底線、連字號），以及 PowerShell 的 Select-Object -First、列出 docs/spectra/changes 下單一子目錄與取得 FullName。各規則也能單獨生效。只在信任目前使用的 Spectra 和 PowerShell 命令來源時勾選。

先測試單一 `spectra list`，再測試組合命令。已顯示的提示請自行審閱。若單一命令通過而組合仍詢問，可請 Agent 拆開執行，找出需要確認的部分。「查看本套件管理的規則」列出本套件寫入的設定鍵，不代表即時命中結果。

## 測試傳統規則模式

1. 在擴充功能面板的「…」選「從 VSIX 安裝…」，選取 `copilot-autoaccept-0.2.0.vsix`。適用桌面版 VS Code 1.104 以上，建議先使用 1.151.1。公司若限制安裝，請依公司流程辦理。
2. 點右下角 **Copilot OFF ｜ 規則 OFF** → **環境與公司政策診斷**。也可按 F1 搜尋 `Copilot Auto-Accept`。先比較兩台電腦的版本、工作區信任、Agent、終端機規則、工具限制與新工作階段預設權限。
3. 選 **開啟 VS Code 原生政策診斷** 查看政策來源。較舊版本會開啟設定的 `@policy` 篩選。自製摘要僅顯示有效值，無法證實某個值由公司強制指定。原生報告可能含有帳號、公司及本機路徑，請勿直接外傳。摘要可自行另存，套件不會上傳。
4. 在信任的本機測試資料夾開新的 **Copilot** 工作階段，選「手動權限」。請它「只執行一次 dotnet --version 並回報版本」，記下 OFF 時有沒有詢問。也可以選已安裝的 node 或 npm。避免選擇一律允許。
5. 先選 **預覽規則**，勾選同一條命令並按 Enter。確認後選 **開啟並選取規則**，勾選同一項，再按「加入規則」。在新工作階段重複測試。若 VS Code 另有首次同意提示，請自行審閱。
6. 選 **關閉並移除規則**，再開新工作階段複測。若三次都沒詢問，可能是執行階段、沙箱、預設或其他已儲存的核准先行放行，不能據此證明有命中。若三次都詢問，檢查是否有額外參數、衝突規則、公司限制或遠端工作階段。測試會使用 Copilot 額度。
7. 檔案測試可選 `**/copilot-autoaccept-test.txt`，請 Agent 在測試資料夾用編輯工具修改該檔。一般文字檔可能原本就能編輯。檔案規則只影響支援此機制的編輯前確認，無法代按「保留」或控制終端機寫檔。

## 開關範圍與移除

- ON 表示規則已寫入並讀回。OFF 只表示此套件未管理規則。預覽僅檢查設定與同名衝突，操作紀錄只記載規則變動與錯誤，無法取得每次核准結果。
- 規則寫入使用者設定，適用於共用該設定的工作區及其他使用相同設定的 Agent。設定同步可能複製規則到其他電腦，套件的管理紀錄只留在本機。建議使用獨立且未同步的測試設定檔。設定可能跨視窗生效，請一次只在一個視窗操作。
- **停用或解除安裝前先切 OFF**。重新啟動、停用或解除安裝不會自動撤回使用者設定。若顯示「待檢查」，仍可從選單關閉。若操作中斷或設定已同步，請在每台受影響的電腦檢查使用者設定中的 `chat.tools.terminal.autoApprove` 及 `chat.tools.edits.autoApprove`，只移除測試時加入的項目。保留其他設定及原有管理政策。
- 不會啟用全域自動核准、不自動按按鈕。若發現工具明確限制，本測試版保守地暫停新增規則。無法處理雲端、遠端 Agent、沙箱外執行、MCP 授權、問答或程式碼補全。遇到明確禁止的操作仍由原政策決定。
- 只選信任的命令。VS Code 可能逐段判斷複合命令。建置和測試能執行專案程式碼，即使命令名稱固定也有風險。任何同名檔案都可能符合檔案規則，專案檔的修改也可能影響後續建置。

## 自訂候選項目

在使用者設定中加入下例。新選項需手動勾選才生效。若已開啟，先關閉再重選。

```json
{
  "copilotAutoAccept.testCommands": ["dotnet test App.Tests.csproj", "npm run check"],
  "copilotAutoAccept.fileNames": ["Sample.cs", "notes.md"]
}
```

命令只接受簡單的 dotnet build、dotnet test 與 npm run 格式。檔名不含路徑、空白或萬用字元。若需要保留人工確認，可在 VS Code 內建規則中設為 false。相同的設定鍵不會被本套件覆寫。

[VS Code 核准規則](https://code.visualstudio.com/docs/agents/run/approvals) · [編輯前確認](https://code.visualstudio.com/docs/agents/run/review-code-edits) · [企業政策](https://code.visualstudio.com/docs/enterprise/policies)

## 建置

在儲存庫根目錄安裝開發相依套件後執行 `npm --prefix copilot test` 和 `npm --prefix copilot run package`。VSIX 沒有外部執行期相依套件。
