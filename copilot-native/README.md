# Copilot Auto-Accept 0.3.2 繁中版

安裝 VSIX 後重新載入。點狀態列 OFF，確認「開啟」。若沿用舊版 ON 或待檢查，先點一次移除舊規則，再開啟。請在信任的本機資料夾使用。

ON 表示 VS Code 已讀回使用者規則。支援 Spectra 版本、清單及簡單 decisions 查詢、部分清單篩選、git status、git status --short、dotnet --version、Get-Location。可請 Copilot 在終端機單獨執行 dotnet --version 測試。已顯示的卡片、變數呼叫、寫入或混合命令仍可能要求人工確認。由 VS Code 決定是否核准。沒有 PowerShell 輔助程式、背景點擊或掛鉤。

這些規則可能同步至其他電腦，適用共用設定的其他視窗與代理程式。請先確認命令來源可信。點 ON 移除本套件管理且仍為 true 的規則。OFF 不影響 VS Code 內建規則。解除安裝前請先關閉。若公司停用終端機自動核准，請沿用人工確認。
