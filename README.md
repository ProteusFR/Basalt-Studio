# Basalt Studio 1.0.5

**Basalt Studio** is a Windows desktop app for running large language models on your own PC. You can install the engine, download a model and start chatting without using the command line.

[Basalt](https://github.com/jesdga95/basalt) is the inference engine that runs the models and generates replies. Studio uses Basalt 0.10.0, optimized for NVIDIA Blackwell GPUs. It supports quantized models, which use less memory, and can offload parts of supported models to system RAM when they don’t fit entirely in GPU memory.

Basalt Studio adapts the interface from [Strata](https://github.com/Niko1221/Strata). You can adjust context length and memory settings, track generation speed in tokens per second, and monitor GPU usage as you chat.

The built-in server offers OpenAI- and Anthropic-compatible APIs. You can connect tools such as Claude Code to a local model, or make several models available through one address and let Basalt load them on demand.

**[Download the Windows installer](https://github.com/ProteusFR/Basalt-Studio/releases/download/v1.0.5/Basalt-Studio-1.0.5-Setup.exe)** · [Portable ZIP and checksums](https://github.com/ProteusFR/Basalt-Studio/releases/tag/v1.0.5) · [Installation guide](#install)

Basalt Studio runs on Windows 10 or 11 x64 and requires an NVIDIA Blackwell GPU with compute capability 12.0 and driver branch 580 or newer. The first launch downloads the engine separately.

## New in 1.0.5

### Adjustable RAM guard

Hover over **RAM guard** or focus the field to see how the threshold works. Open **Models → Library → RAM guard** and enter the system RAM to keep free in MiB. The default is **2048**. Choose **Refresh API** after active requests finish, or start the API as usual. The value is saved and applies to all served models.

For example, with 1506 MiB free, a 1024 MiB guard would be below the available memory. Lowering the threshold leaves less headroom for Windows and may cause slowdowns. **0 disables protection** and can cause the computer to freeze under memory pressure. Use **Reset to 2048 MiB** to restore the default.

This controls Basalt’s `ram-reserve-mib` setting for system memory. GPU memory (VRAM) is separate. Refresh briefly restarts the server on the same port with the same key.

## Earlier changes in 1.0.4

On the **Models** page, change **Context**, **KV cache** or **Vision** while the API is running, then click **Refresh API** next to Vision. **Undo changes** returns the controls to their running values. When the API is off, use Load or Start API as usual.

Basalt reads these options at startup. Studio restarts the server for you on the same port, with the same API key, model IDs and chat selection. If a model was loaded, Studio starts loading it again. An idle server remains on demand. Context and KV apply across the served models. Vision stays assigned to the original primary pack, even if an external client has switched models.

Finish active requests before refreshing. Clients may need to retry during the restart, and in-memory engine caches are cleared. Saved chats and model files remain in place. If Basalt exits during startup with the new options, Studio tries the previous settings. Check Monitor for any model-specific errors.

## Earlier changes in 1.0.3

- **Start the API without loading a model.** In Models, check API beside one or more local packs and choose **Start API**. Monitor shows the URL, key and IDs as soon as the server is available. You can also start the API from Monitor after choosing packs. Basalt checks the files at startup and loads weights on the first inference request. Auto context still runs the GPU memory planner. When Vision is enabled, it applies to the first checked model in library order.
- **See what is loaded.** Monitor, the sidebar and the library follow the live Basalt server, including switches triggered by external clients. On demand means the pack is registered and currently unloaded. The first request or a switch can take time.
- **Keep chat independent.** For example, when Studio chat uses A and an Anthropic client requests B, Studio shows B loaded and A on demand. The next Studio message still goes to A unless you select B in the chat dropdown. Selecting a model for chat does not load it.
- **Free GPU memory.** In Monitor choose Unload beside the loaded model to keep serving requests. Stop API shuts down the whole server. Wait for active requests to finish before unloading.
- Very fast streamed replies now keep their complete text even when the last tokens reach the interface late.

## Earlier changes in 1.0.2

Close Studio and run the installer to upgrade. Existing chat and model files stay in place. Stop the local server to change the set of models, port, authentication or API defaults.

- **Models → Context → Auto** runs Basalt's GPU memory planner for each selected pack and KV format. It rounds down to a power of two that fits on GPU, up to 1M tokens. If experts must be offloaded it caps the planned size at 32K. If the planner is unavailable Studio uses 8K and records this in Monitor. A plan estimates what can fit at launch. Other GPU activity can change the result. New profiles start on Auto. Existing profiles keep their context selection.
- **Models → API** lets you check additional packs, or choose Select all. Click Load on the model you want in Studio chat. Monitor lists the IDs and current load states. The server lists multiple models and switches weights on demand on the same GPU. Allow time for loading when switching. The models share your GPU and KV settings. When using Load, Vision applies to that model. For multiple GPU IDs Studio uses Basalt's peer mode.
- **Settings → Local server → API key** offers a fresh session key (default), a generated reusable key with copy and replace actions, or no key. The saved key is protected by Windows for your user account. Studio passes keys through a temporary file during startup. No-key mode still listens only on 127.0.0.1. Anyone running software on the PC could use the server and model controls in this mode.
- **Settings → API defaults** controls thinking level, thinking token budget, answer reserve, temperature, Top P, Top K, Min P, repetition penalty and seed. Basalt applies these when a request omits them. Each model determines its supported reasoning levels. Studio chat can override temperature and effort separately.
- Copy buttons in chat and Monitor now use the native desktop clipboard. Message copying preserves the original Markdown.

### Using the local API

Copy the base URL and key in Monitor. Send the key as a bearer token in the Authorization header unless you disabled authentication. GET /v1/models returns IDs, context lengths and supported reasoning efforts. Use the exact ID as the model field for POST /v1/chat/completions. With one model the ID remains basalt. With several, Studio derives IDs from filenames. For example, with a model named Example.basalt among several packs, a request body could be

    {"model":"Example","messages":[{"role":"user","content":"Hello"}],"reasoning_effort":"low","reasoning_budget_tokens":1024,"temperature":0.5}

## Earlier changes in 1.0.1

- Close Studio and run the new installer to update. The engine, chat history and preferences use the same locations as 1.0.0.
- Chat shows live engine speed in tokens per second. Completed replies show Basalt’s reported decode speed. When only token counts are available, “overall” includes the time spent processing the prompt.
- Choose **Models → Change folder**. Studio rescans the folder and subfolders at startup and when you switch folders. Use the refresh button after adding files outside Studio. External imports stay listed as Imported. When upgrading, old entries outside the last selected folder count as imports. Removing an entry hides it until you import it again.
- Choose **Download models** to browse the catalog or paste a public Hugging Face model link and select **Find packs**. You can also enter an owner/repository name. Link downloads support single-file .basalt packs at the repository root with a published SHA-256 checksum. Confirm the size and destination to start. Downloaded packs appear in the library automatically.

## Install

1. Use Windows 10 or 11 x64 with an NVIDIA Blackwell GPU reporting compute capability 12.0, a current NVIDIA driver from branch 580 or newer, and enough VRAM and RAM for the chosen pack. Basalt's minimum Windows version is 10 1903. An RTX 50-series desktop card is an example of this GPU generation. AMD, Intel, older NVIDIA GPUs and CPU-only systems cannot run this engine.
2. Run **Basalt-Studio-1.0.5-Setup.exe**. It installs for your account and creates Start menu and desktop shortcuts. Alternatively, extract the entire app ZIP and run **Basalt Studio.exe** inside the extracted folder. Keep the adjacent files together. Both builds are unsigned. Windows may show an unknown-publisher warning.
3. Open Studio and choose **Install engine**. Allow about 600 MB of downloads and 2 GiB free for setup. Studio installs Basalt, CUDA 13 cuBLAS and uv locally, then uv sets up Python 3.13 and Basalt’s locked packages. No separate developer tools, CUDA toolkit or Python installation is needed. The NVIDIA graphics driver must already be installed. The app shows Basalt’s diagnostics after setup.
4. Choose **Models → Import .basalt** or use **Models → Discover**. Check the model card and hardware requirements before choosing Download. The smallest listed pack uses about 13.4 GiB on disk. A pack’s file size does not tell you how much memory it needs. With a split pack, put every part in the same folder and import part 01. Strata packs and raw GGUF files require separate conversion to a Basalt pack.
5. In **Library**, start with Auto context, automatic KV cache and Vision off. For chat, click **Load** and wait for Model loaded. For API use, check the packs and choose **Start API**. Press Enter to send a message or Shift+Enter for a line break. Use New chat or Ctrl+N for another conversation. Search with Ctrl+F.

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

- **ProteusFR** directed the project and tested Basalt Studio on Windows.
- **[OpenAI Codex](https://github.com/codex)** helped implement the desktop app, integrate Basalt, write tests and package Windows releases.

## Credits and licenses

Basalt Studio is licensed under the [MIT License](LICENSE). Third-party components retain their own licenses.

- [Strata](https://github.com/Niko1221/Strata) by Niko1221 and contributors provides the original interface components. [MIT license](licenses/Strata.txt)
- [Basalt](https://github.com/jesdga95/basalt) by Jesús Gulfo provides the inference engine. [MIT license](licenses/Basalt.txt)

See the [version and attribution notices](licenses/NOTICE.txt) and [dependency licenses](licenses/Dependencies.txt). Each model has its own terms.
