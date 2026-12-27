# Copilot Auto-Accept 0.3.3 繁中版

安裝後重新載入。若顯示「舊規則」，點一下移除舊版規則，再點 OFF 確認開啟。只對後續的新請求生效。ON 表示 VS Code 已讀回查詢規則，最終決定權仍在 VS Code。

本版以完整指令比對 README.md 查詢，支援以下形式。路徑限相對子目錄，搜尋字串使用單引號。支援可選的 cd 子目錄、foreach 變數 $f、Select-String、Get-Content、Count 統計、簡單行號輸出與部分管線。其他語法、混合寫入或權限要求可能仍需人工確認。

```powershell
foreach($f in 'First\README.md','Second\README.md'){ "$f headings: $((Select-String -Path $f -Pattern '^## ').Count)"; Get-Content $f | Measure-Object }
```

仍支援 Spectra 版本、清單及簡單 decisions 查詢、git status、git status --short、dotnet --version、Get-Location。沒有 PowerShell 輔助程式或背景點擊。

使用者規則可同步，適用共用設定的其他工作區與代理程式，請只在信任的環境使用。點 ON 移除本套件管理且未被修改的規則。OFF 不影響內建規則。解除安裝前先關閉。
