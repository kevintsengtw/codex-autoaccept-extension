# GitHub Copilot Auto-Accept（繁體中文測試版）

**[下載 copilot-autoaccept-0.1.0.vsix](https://github.com/kevintsengtw/codex-autoaccept-extension/raw/refs/heads/main/artifacts/copilot-autoaccept-0.1.0.vsix)** · [核對 SHA-256](../artifacts/SHA256SUMS)

獨立的非官方 VS Code 擴充套件 `local-tools.copilot-autoaccept`。第一次安裝預設 OFF。使用 VS Code 內建終端機與檔案編輯規則，不修改 Codex、Copilot 或 VS Code 程式檔。套件不連網，也不讀取聊天內容、帳號或權杖。

## 在個人和公司電腦各測一次

1. 在擴充功能面板的「…」選「從 VSIX 安裝…」，選取 `copilot-autoaccept-0.1.0.vsix`。適用桌面版 VS Code 1.104 以上，建議先使用 1.151.1。公司若限制安裝，請依公司流程辦理。
2. 點右下角 **Copilot 核准 OFF** → **環境與公司政策診斷**。也可按 F1 搜尋 `Copilot Auto-Accept`。先比較兩台電腦的版本、工作區信任、Agent、終端機規則、工具限制與新工作階段預設權限。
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
