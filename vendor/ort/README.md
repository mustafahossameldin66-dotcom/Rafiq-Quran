# onnxruntime-web 1.31.1 (wasm build)

Vendored for phase 9 (auto tasmee'), so the model runs fully offline after the first load.
Source: npm `onnxruntime-web@1.31.1` → `dist/ort.wasm.min.js`, `dist/ort-wasm-simd-threaded.mjs`, `dist/ort-wasm-simd-threaded.wasm`.
License: MIT, Copyright (c) Microsoft Corporation — https://github.com/microsoft/onnxruntime/blob/main/LICENSE (the npm package ships no LICENSE file; add the text here before publishing).

Note: version 1.20.1 can't run the Hisnlabs/tajweed-v2 int8 model (missing ConvInteger kernel). Use ≥ 1.31.
The service worker caches these files in the `rafiq-tasmee-v1` cache (cache-first). js/tasmee.js stores them in the same cache when the model is downloaded.
