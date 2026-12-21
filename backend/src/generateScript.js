import { readFile } from "node:fs/promises";
import OpenAI from "openai";

const promptUrl = new URL("./prompts/podcast.md", import.meta.url);

export async function generateScript(articles, options = {}) {
  if (!Array.isArray(articles) || articles.length < 1 || articles.length > 5) {
    throw new Error("Provide between 1 and 5 articles.");
  }
  for (const [index, article] of articles.entries()) {
    if (!article.title || !article.url || !article.content) {
      throw new Error(`Article ${index + 1} needs title, url and content.`);
    }
  }
  const client = options.client ?? new OpenAI({ maxRetries: 0 });
  const prompt = await readFile(promptUrl, "utf8");
  const inputArticles = articles.map((article, index) => ({
    id: `article-${index + 1}`,
    title: article.title,
    url: article.url,
    content: article.content,
  }));
  const response = await client.responses.create({
    model: options.model ?? process.env.OPENAI_MODEL ?? "gpt-6.2-sol",
    reasoning: { effort: "medium" },
    prompt_cache_options: { mode: "explicit" },
    input: [
      { role: "system", content: prompt },
      { role: "user", content: `Create an episode from these articles:\n${JSON.stringify(inputArticles)}` },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "podcast_script",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["title", "turns"],
          properties: {
            title: { type: "string" },
            turns: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["speaker", "text", "sourceIds", "deliveryTag"],
                properties: {
                  speaker: { type: "string", enum: ["HOST", "EXPERT"] },
                  text: { type: "string" },
                  deliveryTag: {
                    type: "string",
                    enum: ["", "curious", "thoughtful", "surprised", "concerned", "chuckles"],
                  },
                  sourceIds: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: inputArticles.map(article => article.id),
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!response.output_text) {
    throw new Error("The model returned no script text.");
  }
  const script = JSON.parse(response.output_text);
  const words = script.turns.map(turn => turn.text).join(" ").trim().split(/\s+/).filter(Boolean).length;

  return { ...script, wordCount: words, estimatedMinutes: Math.round((words / 150) * 10) / 10 };
}
