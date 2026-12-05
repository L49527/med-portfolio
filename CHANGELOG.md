# 修正記錄 (Revision History)

較早的修正記錄，最新變更見 README。

### 2026-12-03：v2.15 書籤只讀新增和未完成的表單
- 書籤先把表單明細上每張表單的 e-Portfolio 代碼送給評量展示助手；原分頁回覆哪些表單已經有而且完整，書籤就只讀其餘的表單。
- 表單代碼存在紀錄上，匯出 CSV 時放在最後一欄「表單代碼」，匯入時讀回。代碼不算內容：同一張表單有無代碼仍視為相同，接力對上舊紀錄時會把代碼補到舊紀錄。
- 匯入結果與進度顯示跳過的張數。「匯入資料」→「從 e-Portfolio 直接匯入」新增「下一次書籤匯入時，已完整的表單也重新讀取」，只用一次。
- 書籤程式有變更，需要重新拖曳書籤；舊書籤仍可使用，但不會跳過，新分頁會提示。
- 第一次使用時舊 CSV 沒有代碼，仍會讀完整份清單；完成後請匯出 CSV，下次才會跳過。

### 2026-12-03：v2.14 書籤表單轉交原分頁
- 書籤開出的新分頁讀完 e-Portfolio 後，會尋找同一網址下已有資料的分頁，把表單轉交過去，用 v2.13 的接力規則合併；可以先放 CSV，再用書籤補上缺少的部分。
- 有多個分頁已有資料時，新分頁列出各分頁的學員與筆數讓你選擇，也可選「在這個分頁匯入」。沒有這種分頁，或原分頁 3 秒內沒有回應時，在新分頁匯入。
- 匯入結果同時顯示在兩個分頁。轉交成功且沒有失敗表單時，新分頁 3 秒後自動關閉；有失敗表單時保留新分頁，按「重試失敗的 N 張」後重試結果一樣送到原分頁。
- 資料只在瀏覽器分頁之間傳遞，不寫入瀏覽器儲存空間。瀏覽器不允許網頁切換分頁，需自行切回原分頁。

### 2026-12-03：v2.13 接力匯入與差異選擇
- 在同一分頁先匯入已存的 CSV，再匯入補填後的 HTML／CSV，即可接續整理；反向匯入也不會用空白清除已有內容。
- 使用整理後的「學員＋日期＋類型＋表單標題＋教師」辨識原紀錄；儀器別只在同鍵有多筆時協助區分，不作為識別鍵或內容衝突判準。
- 自動補入原本空白的總分、學生回饋、教師回饋、各站成績、OPA／Milestone 等級、訓練類別／科別及其他文字欄位；更新保留原紀錄及報告勾選。未評的 0 分視為可補入，不會清除已評分數。
- 兩邊都有內容卻不同時，整筆先保留原狀，顯示「接力匯入」差異區，逐欄選擇保留原有或採用本次內容；預設保留原有。對應不唯一時先選原紀錄，亦可略過本次內容或另存為新紀錄。
- 新檔沒有的舊紀錄不會刪除，包含筆試成績。教師／日期／標題變更時，目前無法自動確認是同一表單，會依不同識別新增。
- 尚未處理的匯入版本不納入報告或 CSV；請在重新整理或關閉分頁前處理差異並匯出。資料仍僅存在目前分頁，沒有跨分頁自動接力或 e-Portfolio 增量抓取。

### 2026-12-03：v2.12 未完成判斷
- 「只看未評」改為「只看未完成」，逐筆紀錄與歷次對照表列出缺漏原因；同一筆有多個原因仍只計一次。評鑑報告維持使用全部紀錄。
- DOPS、Mini-CEX、CbD 的學生／學員回饋空白時，即使已有分數仍算未完成；亦辨識其他文字欄位中的「受評者回饋意見」等學生回饋欄位。輔導紀錄與其他類型不要求學生回饋，教師訪談不代替學生回饋。
- EPA 的 OPA 全空、Milestone 的等級全空才算未完成，維持只評 OPA 1 的表單適用性。
- 三科標題含「學期測驗」或「成績總評量表」的累計表不計入未完成筆數；仍顯示「累計表：尚有未評項目」與原有分數、各站缺項，不推定是否到期。
- 本版未變更 CSV 合併規則；同一張表單補填後再次匯入，目前仍可能保留新舊兩筆。

### 2026-12-01：v2.11 DOPS 部位與學前／學後拆開
- DOPS 部位細項圖只放部位；沒有部位表單的儀器，學中訓練表單顯示為「學中」一組。學前、學後只出現在「DOPS 學前／學後對比」圖。只有學前／學後表單的儀器（例如 Special、心導管）不再另畫部位圖。
- 歷次對照表與總覽表中，學前／學後的項目名稱為「CT 學前／學後」，學中為「Mammo 學中」。

### 2026-12-01：v2.10 DOPS 學前／學中／學後分組
- DOPS 學前、學中、學後訓練表單不是部位，部位細項圖中原本被冠上儀器名（例如「一般診斷攝影-第一季」、「CT」）；改為統一顯示「學前／學中／學後」。歷次對照表與總覽表中的項目也改為「CT 學前／學中／學後」這類名稱。

### 2026-12-01：v2.9 評鑑報告依科別分段
- 學員輪過兩個以上科別時，評鑑報告的圖表依科別分段（影像醫學科、放射腫瘤科、核子醫學科，依實習先後），每段有科別標題，圖表標題為「【學員・科別】…」；列印時每個科別從新的一頁開始。
- 「心導管室」併入影像醫學科；資料中的「放射治療科」顯示為「放射腫瘤科」。沒有任何圖表的科別不顯示標題。
- 只在一個科別實習的學員，報告維持原樣。
- 修正：心得報告等無分數表單若實際有分數（例如核子醫學科心得報告 90 分），卡片照常顯示分數；只有空白時才不標未評。

### 2026-12-01：v2.8 EPA 總圖依科別分開
- 「EPA 各儀器最近一次信賴等級」改為每個科別一張（影像醫學科、放射腫瘤科、核子醫學科），依實習先後排列；資料中的「放射治療科」在圖表標題顯示為「放射腫瘤科」。

### 2026-12-01：v2.7 放射治療細項名稱
- 放射腫瘤科的 DOPS／Mini-CEX／CbD 在圖表、對照表與總覽中依儀器別顯示（放射治療、放射治療計畫），不再顯示為標題開頭的「輔大醫院放射腫瘤科」。

### 2026-12-01：v2.6 PGY 表單未評修正
- 跨領域課程訓練學習紀錄表本來就沒有分數，不再標示未評，也不會被「只看未評」篩出。
- 卡片右上角的「未評」標籤改回紅字（原本被分數區的灰色字樣式蓋掉）。

### 2026-12-01：v2.5 只看未評
- 篩選列新增「只看未評」按鈕，旁邊數字是目前篩選範圍內的未評筆數；按下後逐筆紀錄與歷次對照表只留下總分未評、有站別未評，或 EPA／Milestone 完全沒有等級的紀錄，再按一次恢復。
- 可與訓練別、評量類型、儀器別、學員篩選搭配。評鑑報告不受影響，一律使用全部紀錄。
- EPA 只評 OPA 1 的站、案例數 Case Log、全人照護紀錄表、心得報告不算未評。

### 2026-12-01：v2.4 無分數表單不標未評
- 案例數 Case Log、全人照護教育紀錄表、心得報告本來就沒有分數，卡片與報表不再標示「未評」。

### 2026-12-01：v2.3 未評標示、平均分與儀器別修正
- 「未評」改為紅底標籤，卡片的各站成績與總分、比較表、總覽表（「N 筆未評」）、回饋追蹤報表都會標示。
- 分數 0 視為尚未評分，不列入平均與圖表。學期測驗總分只平均已評分的站（例：18.3 → 82.2），舊 CSV 匯入時也會重算。
- 骨質密度不再被歸為乳房攝影，改為獨立的 BMD；舊 CSV 匯入時依內容自動修正。
- 放射治療科 EPA 依活動名稱判定儀器別（放射治療、模擬攝影、模具製作、放射治療計畫、放射治療品保），不再誤標為 Mammo／Angio／MRI／CT；一般攝影 EPA 統一為 X-ray。
- EPA 只評過一次的儀器不再各畫一張趨勢圖，改併入「EPA 各儀器最近一次信賴等級」（依實習日期排列）；只評 OPA 1 的站不留空位。

### 2026-11-14：v2.2 趨勢圖圖例與快取
- Milestone／EPA 趨勢圖的圖例改為對齊的表格（顏色、項目、第 1 次 → 最近一次），寬時放在圖右側、窄時放在圖下方，每項一行。
- 網頁載入程式檔時加上版本號（`?v=`），改版後瀏覽器會直接載入新程式。

### 2026-11-14：v2.1 匯入結果與圖表修正
- e-Portfolio 書籤：讀取時顯示失敗數；結果保留到按「關閉」；可只重試失敗的表單；「查看明細」列出略過的重複表單與失敗原因（逾時、e-Portfolio 回應錯誤、不是評量表／登入過期）；同一張表單在列表出現多次時只讀取一次。**需重新加入書籤。**
- 一般檔案匯入也會顯示重複與失敗明細。
- 基礎課程等項目多、名稱長的長條圖改為橫向，標籤不再重疊；只考一次的項目不再留空位。
- Milestone／EPA 趨勢圖的圖例寫出每一項第 1 次與最近一次的等級（例如「病人照護核心 L1.8 → L4」），起點標籤不再壓到座標軸或互相重疊。

### 2026-11-12：v2.0 評鑑報告可讀性與介面整理
- 程式結構：讀取資料的 parser.js、legacy-html-parser.js、portfolio-import.js 合併為 `import.js`，畫面為 `app.js`。HTML 表單直接轉成紀錄，不再先轉成 CSV。
- 表單上所有文字欄位都會保留並顯示（例如導師意見、訪談記錄、導師回應、臨床指導教師評估與回饋、主要診斷/問題）；匯出 CSV 新增「其他文字欄位」一欄，匯入時會還原。
- 逐筆紀錄改為寬螢幕兩欄的卡片，分數在右上角，回饋分區顯示，超過 4 行可展開。
- 歷次對照表重新設計：每個項目（類型＋儀器／部位）一張表，欄位為第 1、2…次（含日期與教師），列出分數與前一次的差異、評量內容、表現良好、建議加強、學員回饋；上方可跳到各評量類型；只評量過一次的項目不列入。
- 模式改名為「逐筆紀錄／歷次對照表／評鑑報告」。評鑑報告依序為封面、評量總覽、圖表、回饋與改善追蹤、文字紀錄，畫面與列印內容一致。
- 圖表保留「第 N 次」並加上日期，每根長條或每個點標示分數；圖下方不另加文字，各項第 1 次、最近一次與變化集中在「評量總覽」。
- 雷達圖保留歷次結果：第 1 次為灰色虛線，最近一次為粗線填色，並另附歷次趨勢折線圖。
- 報告配色改為適合醫院文件的沉穩色系：依次數比較的圖用青綠色由淺到深（越深越新，最近一次加深框線），黑白影印也分得出先後；依儀器比較的圖，每個儀器在整份報告中固定一個顏色。
- EPA 改為每個儀器一張「信賴等級歷次趨勢」，最後一張「各儀器最近一次信賴等級」長條圖；拿掉只有三個軸的雷達圖。學習滿意度合併成一張圖。
- 一份報告只放一位學員：新增「學員」篩選；選取多位學員時不允許列印。
- 頂端改成分段式模式切換，目前模式一眼可辨；「列印」移到評鑑報告工具列並改名「列印報告」，頂端只留「匯出 CSV」。
- 篩選列以「學員」為第一欄，只有一位學員時自動選取；評鑑報告固定依日期排列，因此該模式不顯示排序按鈕。
- 評鑑報告工具列可勾選「報告內容」：評量總覽、圖表、回饋與改善追蹤、導師輔導紀錄（雙向溝通紀錄表）、其他文字紀錄。畫面與列印一致，封面一律列出。
- 「展示模式」只顯示報告本身（含封面），供現場給評鑑委員看；按 Esc 或「結束展示」恢復。
- 移除左側匯入區：匯入、e-Portfolio 書籤、換下一位學員、清空資料都收在頂端「匯入資料」選單；整個視窗都能拖放匯入；頂端顯示目前資料（如「王小明 · 165 筆」）。
- 列印為 A4 橫向、12mm 邊界、頁尾頁碼，圖表字級 16px。
- 修正：缺分數不再當成 0 分；DOPS「其他項目」會畫進圖表；同儀器多筆學前／學後取最新一次。
- 空白畫面提供「選擇檔案／選擇資料夾」按鈕；清空全部資料移到側欄底部；卡片刪除鈕常駐顯示。
- Chart.js 固定為 4.4.1；manifest 與主畫面圖示改用本機 logo.png（512px）。
- 匯出 CSV 時，以 = + - @ 開頭的文字前面加上 '，避免 Excel 當成公式執行。
- 以真實 PGY／UGY 資料檢核後修正：
  - HTML 評量表的「教師回饋意見-建議加強項目」原本被歸為一般教師回饋，「建議加強」因此一律空白；現在正確讀入，回饋追蹤頁才有內容。
  - Milestone 依儀器（輪訓站）分開畫，不再把不同站的結果混成同一條線。
  - 實習總評量表依表單名稱分組，不同表單不會被當成第 1、2 次比較。
  - 總覽與回饋追蹤頁的 DOPS 項目加上儀器（例如「CT 胸腹部」「MRI 胸腹部」）。
  - 只有一次分數的項目合併成一張橫向長條圖，不再一項佔一頁。
  - 線條超過 3 條的成長曲線不在點上標數字，分數看下一張「細項成績對照」；每組超過 3 根的長條只標分數、不標日期。
  - 「學員」篩選只有在匯入資料含兩位以上學員時才出現；只有一位時自動選取並隱藏。
  - 原始表單中過長的小數（如 80.83333129882812）顯示到小數第一位。

### 2026-11-10：整合 e-Portfolio 匯入
- HTML 評量表及筆試查詢 CSV 沿用原匯出助手的讀取規則，原有評量 CSV 繼續使用既有解析器。
- 筆試缺漏分數保留空白。匯入成功提示約 4 秒後收起，失敗時保留檔名直到手動關閉。
- 同組僅一筆有效分數時，評鑑報告用單一直立長條顯示分數和日期。學前／學後圖表沿用既有呈現。

### 2026-11-09：成果展選取、匯入與報告修正
- 「全不選」保留空選取；刪除、清空與再次匯入同步更新選取狀態。
- 重複匯入時比對解析後完整內容（排除隨機 ID 與衍生 HTML），跳過相同紀錄；內容不同仍保留。
- 匯入後顯示新增、重複及失敗檔案數；資料僅存在目前頁面，重新整理仍需重新匯入。
- 封面姓名、筆數與評量資料涵蓋期間依目前篩選及勾選紀錄產生；不再擴展成整月或推定受訓期間。
- 實習總評量表、輔導紀錄、單站評量及其他無圖表類型，以文字紀錄納入成果展與列印；缺少結果標示「未提供」。
- 新增總評量、輔導與單站篩選按鈕；長篇紀錄可跨頁列印。
- 修正 CSV 空引號欄位被誤讀成引號字元的問題，保留正常逸出引號內容。



### 2026-04-22: 整合「筆試成績」功能 (Integration of Written Test Scores)
- **新增筆試成績支援**：系統可解析 CSV 中的「筆試成績」類型。為保持介面簡潔，筆試卡片僅顯示基本資訊與分數，不顯示回饋欄位。
  **Added Written Test Score Support**: The system parses "Written Test Score" from CSV. To keep the UI clean, test cards only display basic info and scores, excluding feedback fields.
- **新增分析圖表**：在「成果展」模式中，新增「筆試成績分析」直方圖，依類別（如 CT, MRI, 基礎課程）呈現。
  **Added Analysis Chart**: In "Exhibition" mode, a "Written Test Score Analysis" bar chart has been added, presented by category (e.g., CT, MRI, Basic Course).
- **介面優化**：為筆試成績卡片設定了專屬的靛藍色 (Indigo) 主題與評分顯示邏輯。
  **UI Optimization**: Set a dedicated Indigo theme and score display logic for written test score cards.

### 2026-04-22: 優化列印模式時間顯示 (Optimization of Print Mode Time Display)
- **更新受訓時間顯示**：將報告封面原本的「列印日期」與「列印時間」移除，改為根據匯入資料自動計算的「受訓時間」。日期範圍會自動擴展至完整月份（最早月份 1 日至最晚月份最後一日），以符合一般受訓週期。
  **Updated Training Period Display**: Replaced "Print Date" and "Print Time" on the report cover with an automatically calculated "Training Period". The date range now automatically expands to full months (from the 1st of the earliest month to the last day of the latest month) to align with standard training cycles.

### 2026-04-22: 修改報告標題 (Update Report Title)
- **更新報告名稱**：將列印模式封面標題由「醫學教育成果展示報告」修改為「醫事放射師PGY成果展示報告」，以更精確地反映放射師 PGY 受訓性質。
  **Updated Report Title**: Changed the report cover title from "Medical Education Assessment Report" to "Medical Radiologist PGY Assessment Report" to accurately reflect the nature of radiologist PGY training.

### 2026-04-22: 優化筆試成績圖表呈現 (Optimization of Written Test Score Chart)
- **重整圖表結構**：將「筆試成績：學前 vs 學後」圖表的 X 軸調整為以「儀器」分組，並將「學前」與「學後」設為不同顏色的資料集，使對比更清晰。
  **Reorganized Chart Structure**: Adjusted the X-axis of the "Written Test Score: Pre vs Post" chart to group by "Instrument", and set "Pre" and "Post" as datasets with different colors for clearer comparison.

### 2026-04-22: DOPS 部位互比與筆試邏輯套用 (DOPS Part Comparison & Application of Written Test Logic)
- **優化解析邏輯**：更新部位提取規則，優先從表單標題中識別「胸腹部」、「頭頸部」等細項部位，不再僅以大項儀器名稱（如 CT）進行分組。
  **Optimized Parsing Logic**: Updated part extraction rules to prioritize identifying sub-items like "Chest/Abdomen" and "Head/Neck" from form titles, rather than grouping solely by broad instrument names (e.g., CT).
- **新增部位對照長條圖**：為 DOPS、Mini-CEX 及 CbD 新增「部位細項成績分析」長條圖，套用與筆試成績相同的對照邏輯，讓不同細項間的表現一目了然。
  **Added Part Comparison Bar Chart**: Introduced "Part Sub-item Score Analysis" bar charts for DOPS, Mini-CEX, and CbD, applying the same comparison logic as written test scores to visualize performance across different sub-items clearly.
- **同步更新折線圖**：受惠於解析邏輯優化，DOPS 成長曲線折線圖現在會自動根據部位分線顯示，呈現更精確的部位互比趨勢。
  **Synchronized Line Charts**: Benefiting from optimized parsing logic, DOPS growth curve line charts now automatically display separate lines based on parts, showing more precise part comparison trends.

---

## 功能概述 (Features)
- 支援批次匯入 ePortfolio 匯出的 CSV 檔案。
  Supports batch import of CSV files exported from ePortfolio.
- 自動識別多種評量類型：DOPS, Mini-CEX, CbD, EPA, Milestone, 筆試成績。
  Automatically identifies various assessment types: DOPS, Mini-CEX, CbD, EPA, Milestone, Written Test Scores.
- 提供卡片檢視、成長互比、成果展圖表三種模式。
  Provides three modes: Card View, Growth Comparison, and Exhibition Charts.
- 支援列印功能，產出供教學成果整理與評鑑準備使用的報告。
  Supports printing functionality to produce reports for teaching reviews and accreditation preparation.
