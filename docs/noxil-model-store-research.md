# Noxil local-model stack research (2026-12-02)

Grounded notes behind the model store + local engine design. Sources at the bottom.

## Hugging Face Hub API (model catalog source)
- Open REST endpoints, no key required for public model search/list/download metadata; a free HF token (stored via `noxil.keys.save` id `huggingface`) raises rate limits and is required for gated models (license acceptance).
- Rate limits are per 5-minute windows in three buckets (Hub APIs / Resolvers=downloads / Pages); resolver (download) limits are the highest. 429 + `RateLimit` headers signal throttling. So: search/browse sparingly, cache catalog results in the store, downloads are the cheap bucket.
- Model listing supports search, author, tags (e.g. `gguf`), sort by downloads/likes, and full-text — enough for a curated, ranked catalog. Full OpenAPI: https://huggingface.co/.well-known/openapi.md.
- Datasets: OUT of scope (user decision 46610044). No Inference Providers dependency: models are downloaded and run locally.

## Runtime support matrix (honest)

| Type | Engine | Status | Hardware |
| --- | --- | --- | --- |
| Text (GGUF) | llama.cpp embedded (server mode) | VIABLE, mature | CPU everywhere; CUDA (NVIDIA) and Vulkan (cross-vendor, incl. AMD/Intel/Adreno) backends; Vulkan competitive with CUDA on mid GPUs |
| Image | stable-diffusion.cpp | VIABLE | CPU/CUDA/Vulkan/ROCm backends; one binary covers SD1.5/SDXL/SD3/Flux-family checkpoints (GGUF/safetensors) |
| Audio TTS | Piper (ONNX) | VIABLE on CPU | Fast, small voices, no cloning |
| Audio voice clone | XTTS v2-class (PyTorch) | HEAVY | Needs Python runtime + GPU for practical speed; package as optional advanced engine, flag honestly |
| Video | Wan2.1 / LTX-Video / HunyuanVideo (PyTorch/diffusers) | HEAVY/LIMITED | 12-24+ GB VRAM for usable quality; short clips only; mark experimental with hardware gate |

Formats and bundling (user decision 46623683):
- Every store entry is tagged `{format, engine}`: text=GGUF/llama.cpp; image=SafeTensors (primary) or GGUF (where the checkpoint exists in both) / stable-diffusion.cpp; audio-voice=Piper ONNX voices or XTTS-class weights / their engine; video=diffusers-format weights / video engine.
- Engines are bundled with the app as base installs (llama.cpp, stable-diffusion.cpp, Piper), so anything downloaded from the store runs directly with no manual runtime setup. XTTS-class voice cloning and video engines stay optional downloads because of their Python/heavy footprint.
- The store only lists models whose format a bundled engine can run; the format+engine tag is what makes "download -> run" a closed loop.

Design consequences:
1. Engines are first-class router drivers (user decision 46619622): each engine registers in the provider registry with its capability (text/image/audio/video) and health status; routing, fallback and costTier=0 apply uniformly.
2. Hardware probe (46615669): CPU model/cores, RAM, GPU vendor + VRAM, Vulkan driver presence, CUDA driver presence. Picks llama.cpp backend (CUDA > Vulkan > CPU) and feeds store ranking (fit score per model quant vs RAM/VRAM).
3. Settings API: full llama.cpp parameter passthrough (46616652) — context size, threads, GPU layers, temperature, top-p/top-k, min-p, repeat penalty, mirotstat, seed, batch size, etc. — validated per engine, not a reduced subset.
4. Video and voice-clone engines are honesty-gated: listed in the store with a hardware requirement badge, marked experimental where the runtime is not self-contained.

## Connectors research
- Higgsfield (open.higgsfield.ai): paid API, per-second video ($0.038-$0.154/s) and per-image ($0.063+) pricing across models (Genjutsu, Seedance, Wan, Kling families). Key-based. Supports: video gen, image gen. No free tier seen. Connector = API-key + paid usage; must show pricing honestly in UI.
- Vercel: REST API with scoped access tokens (vercel.com/docs/rest-api). Supports: list/manage projects, deployments, env vars, domains. Token scopes per team. Connector = token + project/deployment status and actions.
- Supabase, Firebase, Cloudflare, GitHub, Linear, Google Drive, Telegram: per earlier connector catalog work.

## Sources
- https://huggingface.co/docs/hub/api, https://huggingface.co/docs/hub/main/rate-limits, https://huggingface.co/.well-known/openapi.md
- https://github.com/leejet/stable-diffusion.cpp (+ docs/guides/backend.md)
- https://github.com/ggml-org/llama.cpp docs/build.md; Vulkan vs CUDA discussions (ggml-org#23109)
- https://www.promptquorum.com/power-local-llm/elevenlabs-vs-local-tts-piper-xtts, https://hardnumbers.dev/articles/3-local-tts-models-piper-vs-kokoro-vs-xtts-v2
- https://github.com/Wan-Video/Wan2.1, https://github.com/Runware/LTX-Video, localairigs.com VRAM guide
- https://open.higgsfield.ai/pricing, https://vercel.com/docs/rest-api/getting-started
