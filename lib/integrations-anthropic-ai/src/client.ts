import Anthropic from "@anthropic-ai/sdk";

const baseURL = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
const apiKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;

if (!baseURL || !apiKey) {
  throw new Error("تكامل Anthropic غير مهيأ على الخادم.");
}

export const anthropic = new Anthropic({ apiKey, baseURL });
