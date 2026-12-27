# GitHub Copilot Auto-Accept 0.3.4 繁中測試版

適用 Windows 桌面版 VS Code 與 Copilot Chat，支援繁體中文和英文介面。使用 Windows UI Automation 操作目前視窗的終端機確認卡片，與命令內容無關。

1. 在擴充功能面板點 **… → 從 VSIX 安裝…**，選取 0.3.4 並重新載入。
2. 點右下角 **Copilot Auto-Accept: OFF**，選 **開啟**。
3. 保持 VS Code 在前景，可用一項無副作用的終端機查詢驗證。若 Copilot 顯示一般終端機卡片，新版會操作「允許一次」。ON 後面的數字是已送出操作的次數。
4. 再點狀態列即可關閉。關閉或重新載入後會回到 OFF。

第一次開啟會清除本套件記錄且仍維持原值的 0.3.1–0.3.3 查詢規則。「全部允許」、多筆確認、沙箱外執行及其他工具的確認仍由你處理。若輔助程式無法啟動，請看狀態列提示或 **輸出 → Copilot Auto-Accept**。

輔助程式使用 Windows 的 .NET Framework 4.8 和標準使用者權限。專案包含輔助程式原始碼，執行 `npm run package` 可用 .NET SDK 和 VSCE 重建套件。
