# Noxil DeepSeek Provider

Official Noxil provider plugin for DeepSeek models and web search.

Select `tools.web.search.provider: "deepseek"` to search with any model. Search
uses `DEEPSEEK_API_KEY`, a plugin search key, or the configured model-provider key
while that provider and its models use DeepSeek's API; see the setup documentation
for credential precedence and query limits.

Install from Noxil:

```bash
noxil plugins install @noxil/deepseek-provider
noxil gateway restart
```

See <https://docs.noxil.invalid/providers/deepseek> for setup and configuration.
