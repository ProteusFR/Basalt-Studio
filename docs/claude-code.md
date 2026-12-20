# Use Claude Code with a local Basalt model

These steps assume Claude Code is already installed on Windows. The client can read files and run tools, so start in a test folder and review permission prompts. Inference goes to Basalt. The client and any extensions may still contact other services.

## Start the server

1. In Studio, select **Models → Library**. Check **API** for a model and choose **Start API**. Keep the default session key enabled.
2. Open **Monitor**. Note the port and copy the exact model ID. With a single model the ID is usually `basalt`.
3. Open a fresh PowerShell window. Use the server root below for the Anthropic endpoint. Leave off the OpenAI URL's trailing `/v1`. Change 8080 if your port differs.

```powershell
$env:ANTHROPIC_BASE_URL = 'http://127.0.0.1:8080'
$env:ANTHROPIC_MODEL = Read-Host 'Model ID from Monitor'
```

Choose **Copy API key** in Monitor. Run the following in the same window and paste the Studio key when prompted. Use only a local Studio key. This avoids putting the key in command history.

```powershell
$secret = Read-Host 'Studio API key' -AsSecureString
$env:ANTHROPIC_AUTH_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
Remove-Item Env:ANTHROPIC_API_KEY -ErrorAction SilentlyContinue
$headers = @{ Authorization = "Bearer $env:ANTHROPIC_AUTH_TOKEN" }
(Invoke-RestMethod "$env:ANTHROPIC_BASE_URL/v1/models" -Headers $headers).data.id
```

Confirm your model ID appears. Clear your clipboard, then launch the client.

```powershell
claude --model $env:ANTHROPIC_MODEL
```

Try a short question first. In Monitor, the requested model should change from **On demand** to **Loaded**. Tool support depends on the model, client and engine versions.

## Troubleshooting

- **Connection refused** — Check that Studio is running and the port matches Monitor.
- **401** — Copy the current session key after stopping and restarting the server. Refresh API preserves the key.
- **Unknown model** — Check the model ID again after changing the selected packs. Some client features may request a different model.
- **Slow first reply** — Basalt loads the weights on the first request and can switch models between requests. Try loading the model in Studio first.

Close this PowerShell window when finished. The variables apply to this process and its children. Treat them as sensitive and never post terminal dumps or keys in issues.
