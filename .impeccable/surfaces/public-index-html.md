---
version: 1
slug: "public-index-html"
primary_target: "public/index.html"
related_targets: []
---

# Surface: 前台抽經文（public/index.html）

Scope: 前台全流程（首頁 → 離岸划船 → 下網 → 經文卡，及關閉／測試模式狀態）。Visitor mode: Experience。
Audience/job: 跨年禱告會現場會眾（含長輩），手機上領受一則祝福經文並保存分享。
Constraints: 無聲，經文出現時輕震；首頁一眼看懂怎麼抽；不卡通、字大對比足、裝飾不蓋過經文；抽完不能等太久。
Feedback (2026-11-30): 需求方認為舊版划船像「飛彈發射」（尖頭發光小船由下往上衝、準星狀目標圈、往上噴的金色粒子）。同裝置改為可重抽、結果完全不保存。
Unresolved: 12 月教會設計組將出主視覺，屆時以此為參考重新設計；配色集中在 css/theme.css。無保存後「前台關閉時抽過的人仍看得到經文」與 LINE 轉外部瀏覽器沿用同一則的行為需重新定義。

## Direction contract

THESIS: 「進到水深之處」是往外、往遠，不是往上：從船尾看出去，岸邊燈火在身後變小，小船沿著水面金光駛向地平線，到了深處才撒網。拒絕由下往上衝的俯視構圖。

OWN-WORLD: 沿用夜海世界：上方深藍夜空與海平線上的破曉金暈，下方由近而遠漸深的海，水面一條金色光路從地平線延伸到船；遠近透視的海浪線；船尾視角的木色小船、金色描邊、船頭奶白燈籠；左下角岸邊暖色小燈。經文卡、金色膠囊按鈕、宋體不變。

STORY: 首頁按啟航 → 鏡頭在船後方，岸邊燈火在近處 → 按住（或點一下）往前划，船沿光路變小、岸燈遠去、海變深、HUD 階段字 → 抵達地平線前停下，從船邊撒網、魚群在船周圍發光 → 金光 → 經文卡。每次進站或按「再抽一次」都重新隨機。

FIRST VIEWPORT（划船幕）: 上 40% 夜空，海平線約在 38% 高，正中破曉金暈與「水深之處」字樣；金色光路從地平線往下展開到畫面底；船尾視角小船起始在 60% 高、約 130px 寬，每划一段往上移並縮小，最終約 40px；左下岸燈；頂端 HUD；底部提示膠囊。

FORM: 自選三方向中的 A（第 3 名，THE ROLL 領先牌），seed:a89d374b1f984b4f（roll 為 degraded，無 challenger）。

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
