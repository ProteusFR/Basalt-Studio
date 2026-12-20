# Basalt Studio

![Windows x64](https://img.shields.io/badge/Windows-x64-2266aa) ![NVIDIA Blackwell](https://img.shields.io/badge/NVIDIA-Blackwell-527700) ![Basalt 0.10.0](https://img.shields.io/badge/Basalt-0.10.0-006857) [![MIT](https://img.shields.io/badge/license-MIT-555555)](LICENSE)

**Basalt Studio** is a Windows desktop app for running large language models on your own PC. You can install the engine, download a model and start chatting without using the command line.

**[Download the Windows installer](https://github.com/ProteusFR/Basalt-Studio/releases/download/v1.0.5/Basalt-Studio-1.0.5-Setup.exe)** · [Portable ZIP and checksums](https://github.com/ProteusFR/Basalt-Studio/releases/tag/v1.0.5) · [Installation guide](#install) · [Changelog](CHANGELOG.md)

## Before you download

| Requirement | What you need |
| --- | --- |
| Windows | Windows 10 version 1903 or later, or Windows 11, x64 |
| GPU | NVIDIA Blackwell with compute capability 12.0, such as a desktop RTX 50 series |
| Driver | NVIDIA branch 580 or newer |
| Disk space | 2 GiB for engine setup, plus at least 13.4 GiB for the smallest catalog model |

RTX 30 and 40 series, AMD, Intel and CPU-only systems cannot run this engine. Check the model card for RAM and VRAM requirements.

## Inside Studio

![Local chat with a JavaScript example and generation speed](docs/screenshots/chat.png)

| Find and configure models | Run a local server |
| --- | --- |
| [![Download catalog](docs/screenshots/list.png)](docs/screenshots/list.png) | [![Monitor with two API models](docs/screenshots/monitor.png)](docs/screenshots/monitor.png) |
| [![Library with context and RAM controls](docs/screenshots/library.png)](docs/screenshots/library.png) | [![API defaults](docs/screenshots/defaults.png)](docs/screenshots/defaults.png) |

These screenshots use sample conversations and simulated hardware readings. Click a thumbnail to enlarge it.

## How it works

[Basalt](https://github.com/jesdga95/basalt) is the inference engine that runs the models and generates replies. Studio uses Basalt 0.10.0, optimized for NVIDIA Blackwell GPUs. It supports quantized models, which use less memory, and can offload parts of supported models to system RAM when they don’t fit entirely in GPU memory.

Basalt Studio adapts the interface from [Strata](https://github.com/Niko1221/Strata). You can adjust context length and memory settings, track generation speed in tokens per second, and monitor GPU usage as you chat.

The built-in server offers OpenAI- and Anthropic-compatible APIs. You can connect tools such as Claude Code to a local model, or make several models available through one address and let Basalt load them on demand.

This independent project is unaffiliated with the Basalt and Strata teams.

## Install

1. Run **Basalt-Studio-1.0.5-Setup.exe**. It installs for your account and creates Start menu and desktop shortcuts. Alternatively, extract the entire app ZIP and run **Basalt Studio.exe** inside the extracted folder. Keep the adjacent files together. Both builds are unsigned. Windows may show an unknown-publisher warning.
2. Open Studio and choose **Install engine**. Allow about 600 MB of downloads and 2 GiB free for setup. Studio installs Basalt, CUDA 13 cuBLAS and uv locally, then uv sets up Python 3.13 and Basalt’s locked packages. No separate developer tools, CUDA toolkit or Python installation is needed. The NVIDIA graphics driver must already be installed. The app shows Basalt’s diagnostics after setup.
3. Choose **Models → Import .basalt** or use **Models → Discover**. Check the model card and hardware requirements before choosing Download. The smallest listed pack uses about 13.4 GiB on disk. A pack’s file size does not tell you how much memory it needs. With a split pack, put every part in the same folder and import part 01. Strata packs and raw GGUF files require separate conversion to a Basalt pack.
4. In **Library**, start with Auto context, automatic KV cache and Vision off. For chat, click **Load** and wait for Model loaded. For API use, check the packs and choose **Start API**. Press Enter to send a message or Shift+Enter for a line break. Use New chat or Ctrl+N for another conversation. Search with Ctrl+F.

## Using the local API

[Connect Claude Code on Windows](docs/claude-code.md) · [API security and privacy](SECURITY.md)

Copy the base URL and key in Monitor. Send the key as a bearer token in the Authorization header unless you disabled authentication. GET /v1/models returns IDs, context lengths and supported reasoning efforts. Use the exact ID as the model field for POST /v1/chat/completions. With one model the ID remains basalt. With several, Studio derives IDs from filenames. For example, with a model named Example.basalt among several packs, a request body could be

    {"model":"Example","messages":[{"role":"user","content":"Hello"}],"reasoning_effort":"low","reasoning_budget_tokens":1024,"temperature":0.5}

## Local data and the server

- Studio listens only on 127.0.0.1. While the API runs, **Monitor** shows the OpenAI API URL and lets you copy the active key and model IDs. The default base URL is `http://127.0.0.1:8080/v1`. Basalt also provides its native Anthropic endpoint. Keep the key private. Stop the server to end the session.
- The model folder defaults to `%USERPROFILE%\Basalt Models`. Change it under Models or Download models. Existing files stay where they are. Paused downloads resume by choosing the same pack and folder again. A server that does not honor ranges may restart a transfer. The app verifies the full SHA-256 digest before making a download available. Local imports check the pack header, length and split parts. Import only files you trust.
- Settings, runtime files, the current server configuration and chats live in `%LOCALAPPDATA%\Basalt Studio`. Chats and attached images are saved as plain JSON on this PC. Select the trash icon by a chat to delete it. Removing a library entry leaves the model on disk.
- At installation and model download time Studio contacts package hosts including GitHub, NVIDIA, PyPI and Hugging Face. Internet is required for these steps. No hosted inference service or account is required.
- To remove the desktop program, use Windows Installed apps or delete the extracted ZIP folder. Model files, runtime and chats stay on disk. To reclaim that space, back up anything you want to keep, close Studio and remove the relevant data folders separately.

## Troubleshooting

- If the compatibility check is inconclusive, update the NVIDIA driver and run **Settings → Run diagnostics**. An unavailable port can be changed under Settings while the server is stopped. Use **Repair installation** to re-fetch missing engine files.
- If a load fails, check **Monitor → Engine log**. Stop the model, reduce context, disable vision or select a smaller compatible pack. Optional KV formats, vision and multiple GPUs depend on the exact model. For multiple GPUs enter comma-separated NVIDIA device numbers, primary first.
- See the [Basalt model guides](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/models/index.md) and [platform documentation](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/platforms.md).

## Build and verification

Use Node.js 24.12 or newer and npm. From this source directory run `npm ci`, `npm test` and `npm run package`. The packaging script uses curl and downloads checksum-pinned Electron and NSIS archives. The tested build host is Linux x64. Output goes in release/. This app does not depend on either upstream git checkout to build.

For the scripted user interface tests run `npm run test:ui` with CHROMIUM set to the Chromium executable. Tests use controlled device and response data. To check the actual desktop bridge, first run `npm run build` then `ELECTRON=/path/to/electron node tests/electron.mjs` on Linux. For optional integration tests set BASALT_TEST_ROOT to an unpacked Linux x64 Basalt 0.10.0 release with its uv environment, and BASALT_ARCHIVES to a folder containing the three original Windows archives named Basalt.zip, cuBLAS.zip and uv.zip. The service test runs the upstream scripted engine without weights. With those variables unset the two integration tests are skipped.

## Contributors

[Contributing guide](CONTRIBUTING.md) · [Verification notes](VERIFICATION.md)

- **ProteusFR** directed the project and tested Basalt Studio on Windows.
- **[OpenAI Codex](https://github.com/codex)** helped implement the desktop app, integrate Basalt, write tests and package Windows releases.

## Credits and licenses

Basalt Studio is licensed under the [MIT License](LICENSE). Third-party components retain their own licenses.

- [Strata](https://github.com/Niko1221/Strata) by Niko1221 and contributors provides the original interface components. [MIT license](licenses/Strata.txt)
- [Basalt](https://github.com/jesdga95/basalt) by Jesús Gulfo provides the inference engine. [MIT license](licenses/Basalt.txt)

See the [version and attribution notices](licenses/NOTICE.txt) and [dependency licenses](licenses/Dependencies.txt). Each model has its own terms.
