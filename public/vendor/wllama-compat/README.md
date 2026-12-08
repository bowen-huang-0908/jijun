# wllama-compat（本地自架）

- 來源：npm `@wllama/wllama-compat@3.5.1`（https://github.com/ngxson/wllama），授權 MIT，作者 Xuan Son NGUYEN。
- 版本須與 `src/vendor/wllama/index.js` 內 `WasmCompatFromCDN` 指向的版本一致（目前 3.5.1）。
- 用途：瀏覽器缺少 WebAssembly JSPI 或 Memory64（iPhone Safari）時，wllama 改用此相容版
  （Asyncify、wasm32）。由 `src/js/aiService.js` 的 `_getCompatConfig()` 載入並另存快取以支援離線。
- 檔案未經修改；`dist.integrity` = sha512-eWFeyLmAgshNsT4eti7El4F0Iip1/Gt/vn5thAhezFoRS8vkC2YjXRMAGmwHRttTWz+7u21f1Me/A70La1TgyA==
