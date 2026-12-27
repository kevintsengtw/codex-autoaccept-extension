# GitHub Copilot Auto-Accept 0.3.4 繁中測試版

**[直接下載 copilot-autoaccept-0.3.4.vsix](https://github.com/kevintsengtw/codex-autoaccept-extension/raw/refs/heads/main/artifacts/copilot-autoaccept-0.3.4.vsix)** · [查看 SHA-256 校驗碼](../artifacts/SHA256SUMS)

這是 GitHub Copilot Chat 的獨立 VS Code 擴充功能。開啟後，透過 Windows UI Automation 操作目前視窗中一般終端機確認卡片的「允許一次」。辨識依據是畫面上的卡片和按鈕，無須選取指令規則。

## 適用環境

- Windows 桌面版 VS Code 1.104.0 以上，搭配 GitHub Copilot Chat。
- 受信任的本機 VS Code 視窗，支援繁體中文和英文介面。
- 輔助程式隨 VSIX 安裝，使用 .NET Framework 4.8 和目前使用者的權限。安裝和使用全程可在 VS Code 介面完成。

## 安裝與升級

1. 下載上方的 `copilot-autoaccept-0.3.4.vsix`。
2. 在 VS Code 開啟左側 **擴充功能**，點面板右上角的 **… → 從 VSIX 安裝…**。
3. 選取下載的檔案。安裝完成後按 **重新載入**，並在擴充功能詳細資料中確認版本為 **0.3.4**。
4. 點右下角的 **Copilot Auto-Accept: OFF**，然後選 **開啟**。再點一下狀態列即可停止。重新載入後預設為 OFF。

可從舊版直接升級。第一次開啟 0.3.4 時，套件會清除它先前加入、仍保留原值的查詢規則。你自行新增或修改過的規則會保留。

## 測試「允許一次」

1. 在受信任的測試資料夾開啟 Copilot Chat，將 **Copilot Auto-Accept** 切到 ON，並讓這個 VS Code 視窗保持在前景。
2. 請 Copilot 在終端機執行一項你已確認無副作用的查詢。測試需要出現含有 **「允許一次」** 的一般終端機卡片。若 Copilot 直接執行，這次無法驗證套件是否操作過按鈕。
3. 當卡片收起且狀態列計數增加時，查看終端機輸出確認命令結果。計數代表已送出的按鈕操作，命令是否成功須查看終端機。
4. 點狀態列切回 OFF。下一張需要人工確認的卡片應保留，等你點選。

「全部允許」、同時有多筆確認、沙箱外執行及其他工具的卡片都保留原有操作流程。

## 碰到問題時

| 畫面 | 可以檢查的項目 |
| --- | --- |
| 找不到右下角開關 | 確認已啟用擴充功能、目前資料夾受信任，並在 **檢視 → 外觀** 確認狀態列可見。也可在命令選擇區搜尋 **Copilot Auto-Accept: 切換終端機單次核准**。 |
| 顯示 ON，但卡片仍在 | 確認 VS Code 在前景，將滑鼠移到狀態列的 **Copilot Auto-Accept** 查看目前狀態。若提示需要人工處理，請使用卡片上的按鈕。 |
| 開啟後回到 OFF | 開啟 **檢視 → 輸出**，在右上方下拉選單選 **Copilot Auto-Accept**，查看輔助程式的啟動或結束訊息。回報時提供版本、提示和錯誤碼即可。 |

## 原始碼與驗證

本目錄包含擴充功能與測試，`helper/` 內是 Windows 輔助程式的 C# 原始碼。使用 .NET SDK 和 VSCE 執行 `npm run package` 可重建安裝檔。

0.3.4 已通過卡片辨識、連續操作、切換視窗及舊規則清理測試，也已確認套件可在繁中 VS Code 載入。Windows 上實際操作 Copilot 卡片的結果仍待實機驗證。
