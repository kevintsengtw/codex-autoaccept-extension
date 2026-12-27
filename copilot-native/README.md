# GitHub Copilot Auto-Accept 0.3.4 繁中測試版

**[直接下載 copilot-autoaccept-0.3.5.vsix](https://github.com/kevintsengtw/codex-autoaccept-extension/raw/refs/heads/main/artifacts/copilot-autoaccept-0.3.5.vsix)** · [查看 SHA-256 校驗碼](../artifacts/SHA256SUMS)

這是 GitHub Copilot Chat 的獨立 VS Code 擴充功能。開啟後，透過 Windows UI Automation 操作目前視窗中一般終端機確認卡片的「允許一次」。辨識依據是畫面上的卡片和按鈕，啟用與停用都只在目前視窗生效。

## 適用環境

- Windows 桌面版 VS Code 1.104.0 以上，搭配 GitHub Copilot Chat。
- 受信任的本機 VS Code 視窗，支援繁體中文和英文介面。
- 輔助程式隨 VSIX 安裝，使用 .NET Framework 4.8 和目前使用者的權限。安裝和使用全程可在 VS Code 介面完成。

## 安裝與升級

1. 下載上方的 `copilot-autoaccept-0.3.5.vsix`。
2. 在 VS Code 開啟左側 **擴充功能**，點面板右上角的 **… → 從 VSIX 安裝…**。
3. 選取下載的檔案。安裝完成後按 **重新載入**，並在擴充功能詳細資料中確認版本為 **0.3.5**。
4. 點右下角的 **Copilot Auto-Accept: OFF**，然後選 **開啟**。再點一下狀態列即可停止。重新載入後預設為 OFF。

可從舊版直接升級。0.3.5 的 ON／OFF 只控制 Windows 輔助程式的執行。

## 測試「允許一次」

1. 在受信任的測試資料夾開啟 Copilot Chat，將 **Copilot Auto-Accept** 切到 ON，並讓這個 VS Code 視窗保持在前景。
2. 請 Copilot 在終端機執行一項你已確認無副作用的查詢。測試需要出現含有 **「允許一次」** 的一般終端機卡片。若 Copilot 直接執行，這次無法驗證套件是否操作過按鈕。
3. 手離滑鼠，等待卡片自動收起，並在終端機確認該次命令確實繼續執行且出現預期輸出。這兩項都發生才算通過。狀態列的 ON 表示開關已開啟。
4. 點狀態列切回 OFF。下一張需要人工確認的卡片應保留，等你點選。

「全部允許」、同時有多筆確認、沙箱外執行及其他工具的卡片都保留原有操作流程。

## 0.3.4 的漏判與 0.3.5 診斷

公司 Windows 的繁中 VS Code 實測仍須手動按 0.3.4 的「允許一次」。本機檢查確認 0.3.4 的 VSIX 內含 Windows EXE，也重現了卡片與按鈕辨識的漏判。舊版只搜尋確認輪播，標題必須有冒號，按鈕無障礙名稱必須完全等於「允許一次」。VS Code 也會使用聊天確認容器、問號標題，且可能在按鈕無障礙名稱附上快捷鍵。0.3.5 支援這些介面形式，重驗同一張卡片和按鈕後才送出 Invoke。

0.3.4 當時的輸出紀錄未取得，還無法確認公司電腦在上述哪一步停住。0.3.5 每次啟用時都可在狀態列提示或 **檢視 → 輸出 → Copilot Auto-Accept** 看到最後到達的階段。

| 階段 | 訊息含義 |
| --- | --- |
| S01／S02 | 正在啟動／輔助程式已回應。若回到 OFF，可在輸出頻道查看啟動錯誤碼。 |
| W01–W04 | 正在辨識前景 VS Code 視窗與這個開關的狀態列標記。 |
| C01–C06 | 視窗已辨識。正在等待卡片，或已找到需要人工處理的卡片。 |
| B01–B03 | 卡片已辨識。請核對「允許一次」按鈕、啟用狀態或 Invoke 支援。 |
| A01–A05 | 已進入按鈕重驗或操作。A04 表示 Invoke 已返回，驗收結果請查看終端機。 |

若找不到右下角開關，請確認擴充功能已啟用、資料夾受信任，且 **檢視 → 外觀** 中的狀態列可見。回報時只需提供版本、階段及錯誤碼。

## 原始碼與驗證

本目錄包含擴充功能與測試，`helper/` 內是 Windows 輔助程式的 C# 原始碼。使用 .NET SDK 和 VSCE 執行 `npm run package` 可在 `artifacts/` 重建安裝檔。可用 `npm test` 及 `dotnet run --project test/CardTests.csproj` 執行輔助程式通訊和卡片辨識測試。

0.3.5 的自動化測試涵蓋繁中／英文卡片、帶快捷鍵的無障礙名稱、連續操作、視窗切換與 Invoke 失敗。**公司 Windows 上的真實卡片仍待驗收。**
