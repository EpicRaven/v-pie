/** Model providers V-Pie can run agents on.
 *  - anthropic: native Messages API (prompt caching, MCP connector, refusal fallback, effort)
 *  - openai: any OpenAI-compatible Chat Completions API with tool calling (most providers, and local servers)
 *  - anthropic-compatible: a gateway that speaks the Anthropic Messages API at another base URL
 *  Base URLs are each provider's documented OpenAI-compatible endpoint; you can edit them when adding one. */
export type ProviderKind = "anthropic" | "openai" | "anthropic-compatible";
export interface Preset {
  id: string; name: string; kind: ProviderKind; group: "Frontier labs" | "Fast inference" | "Routers & hubs" | "Cloud" | "Run locally" | "Custom";
  baseUrl: string; keyUrl?: string; needsKey: boolean; note?: string;
  /** api.openai.com wants max_completion_tokens; most compatible servers take max_tokens. */
  tokensParam?: "max_tokens" | "max_completion_tokens";
}

export const PRESETS: Preset[] = [
  { id: "anthropic", name: "Anthropic", kind: "anthropic", group: "Frontier labs", baseUrl: "https://api.anthropic.com", keyUrl: "https://console.anthropic.com/settings/keys", needsKey: true,
    note: "Native: prompt caching, MCP connectors, refusal fallback and effort levels." },
  { id: "openai", name: "OpenAI", kind: "openai", group: "Frontier labs", baseUrl: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys", needsKey: true, tokensParam: "max_completion_tokens" },
  { id: "gemini", name: "Google Gemini", kind: "openai", group: "Frontier labs", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyUrl: "https://aistudio.google.com/apikey", needsKey: true },
  { id: "xai", name: "xAI (Grok)", kind: "openai", group: "Frontier labs", baseUrl: "https://api.x.ai/v1", keyUrl: "https://console.x.ai/", needsKey: true },
  { id: "mistral", name: "Mistral", kind: "openai", group: "Frontier labs", baseUrl: "https://api.mistral.ai/v1", keyUrl: "https://console.mistral.ai/api-keys", needsKey: true },
  { id: "deepseek", name: "DeepSeek", kind: "openai", group: "Frontier labs", baseUrl: "https://api.deepseek.com/v1", keyUrl: "https://platform.deepseek.com/api_keys", needsKey: true },
  { id: "moonshot", name: "Moonshot (Kimi)", kind: "openai", group: "Frontier labs", baseUrl: "https://api.moonshot.ai/v1", keyUrl: "https://platform.moonshot.ai/console/api-keys", needsKey: true },
  { id: "qwen", name: "Alibaba Qwen", kind: "openai", group: "Frontier labs", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", keyUrl: "https://modelstudio.console.alibabacloud.com/", needsKey: true },
  { id: "zai", name: "Z.ai (GLM)", kind: "openai", group: "Frontier labs", baseUrl: "https://api.z.ai/api/paas/v4", keyUrl: "https://z.ai/manage-apikey/apikey-list", needsKey: true },
  { id: "cohere", name: "Cohere", kind: "openai", group: "Frontier labs", baseUrl: "https://api.cohere.ai/compatibility/v1", keyUrl: "https://dashboard.cohere.com/api-keys", needsKey: true },
  { id: "meta", name: "Meta Llama API", kind: "openai", group: "Frontier labs", baseUrl: "https://api.llama.com/compat/v1", keyUrl: "https://llama.developer.meta.com/", needsKey: true },
  { id: "minimax", name: "MiniMax", kind: "openai", group: "Frontier labs", baseUrl: "https://api.minimax.io/v1", keyUrl: "https://www.minimax.io/platform", needsKey: true },
  { id: "tencent", name: "Tencent Hunyuan", kind: "openai", group: "Frontier labs", baseUrl: "https://api.hunyuan.cloud.tencent.com/v1", keyUrl: "https://console.cloud.tencent.com/hunyuan/api-key", needsKey: true },
  { id: "reka", name: "Reka", kind: "openai", group: "Frontier labs", baseUrl: "https://api.reka.ai/v1", keyUrl: "https://platform.reka.ai/", needsKey: true },
  { id: "inception", name: "Inception (Mercury)", kind: "openai", group: "Frontier labs", baseUrl: "https://api.inceptionlabs.ai/v1", keyUrl: "https://platform.inceptionlabs.ai/", needsKey: true },
  { id: "perplexity", name: "Perplexity", kind: "openai", group: "Frontier labs", baseUrl: "https://api.perplexity.ai", keyUrl: "https://www.perplexity.ai/settings/api", needsKey: true,
    note: "Search-grounded answers; tool calling is limited, so it suits research agents more than builders." },

  { id: "groq", name: "Groq", kind: "openai", group: "Fast inference", baseUrl: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys", needsKey: true },
  { id: "cerebras", name: "Cerebras", kind: "openai", group: "Fast inference", baseUrl: "https://api.cerebras.ai/v1", keyUrl: "https://cloud.cerebras.ai/", needsKey: true },
  { id: "sambanova", name: "SambaNova", kind: "openai", group: "Fast inference", baseUrl: "https://api.sambanova.ai/v1", keyUrl: "https://cloud.sambanova.ai/apis", needsKey: true },
  { id: "together", name: "Together AI", kind: "openai", group: "Fast inference", baseUrl: "https://api.together.xyz/v1", keyUrl: "https://api.together.ai/settings/api-keys", needsKey: true },
  { id: "fireworks", name: "Fireworks AI", kind: "openai", group: "Fast inference", baseUrl: "https://api.fireworks.ai/inference/v1", keyUrl: "https://fireworks.ai/account/api-keys", needsKey: true },
  { id: "deepinfra", name: "DeepInfra", kind: "openai", group: "Fast inference", baseUrl: "https://api.deepinfra.com/v1/openai", keyUrl: "https://deepinfra.com/dash/api_keys", needsKey: true },
  { id: "nebius", name: "Nebius AI Studio", kind: "openai", group: "Fast inference", baseUrl: "https://api.studio.nebius.com/v1", keyUrl: "https://studio.nebius.com/settings/api-keys", needsKey: true },
  { id: "novita", name: "Novita AI", kind: "openai", group: "Fast inference", baseUrl: "https://api.novita.ai/v3/openai", keyUrl: "https://novita.ai/settings/key-management", needsKey: true },

  { id: "wafer", name: "Wafer", kind: "openai", group: "Fast inference", baseUrl: "https://pass.wafer.ai/v1", keyUrl: "https://wafer.ai/", needsKey: true,
    note: "Fast GLM and other open models. Base URL comes from a third-party listing; check Wafer's dashboard if model listing fails." },
  { id: "wally", name: "Wally (RunAnywhere)", kind: "openai", group: "Fast inference", baseUrl: "https://inference.runanywhere.ai/v1", keyUrl: "https://runanywhere.ai/", needsKey: true },
  { id: "openrouter", name: "OpenRouter", kind: "openai", group: "Routers & hubs", baseUrl: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", needsKey: true,
    note: "One key for hundreds of models from many providers." },
  { id: "huggingface", name: "Hugging Face", kind: "openai", group: "Routers & hubs", baseUrl: "https://router.huggingface.co/v1", keyUrl: "https://huggingface.co/settings/tokens", needsKey: true },
  { id: "experiential", name: "Experiential Labs", kind: "openai", group: "Routers & hubs", baseUrl: "https://api.experientiallabs.ai/v1", keyUrl: "https://platform.experientiallabs.ai/", needsKey: true,
    note: "One OpenAI-compatible key for models from OpenAI, Google, Anthropic, Z.ai, Qwen, DeepSeek and others. If model listing fails, check the base URL in their docs." },
  { id: "adaption", name: "Adaption Labs", kind: "openai", group: "Routers & hubs", baseUrl: "https://api.prod.adaptionlabs.ai/api/v1", needsKey: true,
    note: "OpenAI-compatible endpoint. Rate limits are strict: on a 429, V-Pie pauses the squad and resumes after the wait the provider asks for." },
  { id: "vercel", name: "Vercel AI Gateway", kind: "openai", group: "Routers & hubs", baseUrl: "https://ai-gateway.vercel.sh/v1", keyUrl: "https://vercel.com/dashboard/ai-gateway", needsKey: true,
    note: "Models are named provider/model, e.g. particle/particle-1." },
  { id: "llmgateway", name: "LLM Gateway", kind: "openai", group: "Routers & hubs", baseUrl: "https://api.llmgateway.io/v1", keyUrl: "https://llmgateway.io/", needsKey: true,
    note: "Prefix a model with greenference/ to pin it to Greenference's solar-powered EU datacenters." },
  { id: "nvidia", name: "NVIDIA NIM", kind: "openai", group: "Routers & hubs", baseUrl: "https://integrate.api.nvidia.com/v1", keyUrl: "https://build.nvidia.com/", needsKey: true },

  { id: "azure", name: "Azure OpenAI", kind: "openai", group: "Cloud", baseUrl: "https://YOUR-RESOURCE.openai.azure.com/openai/v1", keyUrl: "https://portal.azure.com/", needsKey: true,
    note: "Replace YOUR-RESOURCE with your resource name. Model ids are your deployment names." },
  { id: "bedrock", name: "Amazon Bedrock", kind: "openai", group: "Cloud", baseUrl: "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1", keyUrl: "https://console.aws.amazon.com/bedrock/home#/api-keys", needsKey: true,
    note: "Uses Bedrock's OpenAI-compatible endpoint with a Bedrock API key. Change us-east-1 to your region. Claude on Bedrock: add its model ids by hand." },
  { id: "vertex", name: "Google Vertex AI", kind: "openai", group: "Cloud", baseUrl: "https://us-central1-aiplatform.googleapis.com/v1/projects/YOUR-PROJECT/locations/us-central1/endpoints/openapi", keyUrl: "https://console.cloud.google.com/vertex-ai", needsKey: true,
    note: "Replace YOUR-PROJECT (and the region). The key is an access token from `gcloud auth print-access-token`; it expires after an hour." },
  { id: "cloudflare", name: "Cloudflare Workers AI", kind: "openai", group: "Cloud", baseUrl: "https://api.cloudflare.com/client/v4/accounts/YOUR-ACCOUNT-ID/ai/v1", keyUrl: "https://dash.cloudflare.com/profile/api-tokens", needsKey: true,
    note: "Replace YOUR-ACCOUNT-ID with your Cloudflare account id." },

  { id: "ollama", name: "Ollama", kind: "openai", group: "Run locally", baseUrl: "http://localhost:11434/v1", needsKey: false, note: "Free, on your computer. Pick a model that supports tool calling (e.g. qwen3, llama3.1)." },
  { id: "lmstudio", name: "LM Studio", kind: "openai", group: "Run locally", baseUrl: "http://localhost:1234/v1", needsKey: false, note: "Start the local server in LM Studio first." },
  { id: "vllm", name: "vLLM / llama.cpp / LocalAI", kind: "openai", group: "Run locally", baseUrl: "http://localhost:8000/v1", needsKey: false, note: "Any server with an OpenAI-compatible /v1 API." },

  { id: "custom-openai", name: "Custom (OpenAI-compatible)", kind: "openai", group: "Custom", baseUrl: "https://", needsKey: false, note: "Any endpoint that implements /chat/completions with tool calling." },
  { id: "custom-anthropic", name: "Custom (Anthropic-compatible)", kind: "anthropic-compatible", group: "Custom", baseUrl: "https://", needsKey: false, note: "A gateway or provider that speaks the Anthropic Messages API." },
];
export const presetOf = (id: string) => PRESETS.find((p) => p.id === id);
