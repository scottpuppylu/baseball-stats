# 給 AI 助手

先讀 [README.md](README.md)，它就是交接提示。下面只列最容易出錯的事。

- 回覆和文件用繁體中文（台灣用語），講白話。程式碼、檔名、提交訊息可以用英文。
- 跑預覽：`node tests/ui-preview-server.cjs`。單元測試：`npm run test:unit`。完整測試：`npm test`。
- 不碰 `data` 分支；不印出、不複製 `index.html` 裡的憑證；不 force push；不在正式站寫入任何東西。
- 說「做好了」之前要真的打開看過、測試跑過。模擬手機的結果要寫明是模擬。
- 看到一個問題，就把全站同類的一起修。
- 每次推送都要重蓋版本號、寫 `changelog.js`、更新 `ROADMAP`；文件和程式不符時，當場一起改。
