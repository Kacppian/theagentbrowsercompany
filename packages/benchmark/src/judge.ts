import Anthropic from "@anthropic-ai/sdk";

export interface JudgeResult {
  score: number; // 0-3
  reasoning: string;
}

const JUDGE_PROMPT = `You are an impartial answer quality judge. You will be given a question and an answer produced by a system that has REAL-TIME browser access — it actually navigates to live websites and extracts current data. The answers reflect what is currently on the page at the time of execution.

Score the answer on a 0-3 scale:

0 = Wrong, no answer, or completely irrelevant
1 = Partially correct (has some relevant info but missing key parts or contains errors)
2 = Correct (answers the question accurately and plausibly)
3 = Correct with good detail (accurate, well-presented, and thorough)

Important: Do NOT penalize answers for containing real-time data (e.g. current HN posts, live search results). The system has actual browser access. Judge whether the answer format and content are reasonable for the question asked.

Respond with ONLY valid JSON (no markdown, no explanation):
{"score": <0-3>, "reasoning": "<brief explanation>"}`;

export class Judge {
  private client: Anthropic;
  private model: string;

  constructor(options?: { apiKey?: string; model?: string }) {
    this.client = new Anthropic({ apiKey: options?.apiKey });
    this.model = options?.model ?? "claude-haiku-4-5-20251001";
  }

  async score(question: string, answer: string): Promise<JudgeResult> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 200,
      messages: [
        {
          role: "user",
          content: `${JUDGE_PROMPT}

Question: "${question}"

Answer: "${answer.slice(0, 2000)}"`,
        },
      ],
    });

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";
    try {
      const parsed = JSON.parse(stripMarkdownFences(text));
      return {
        score: Math.min(3, Math.max(0, Math.round(parsed.score))),
        reasoning: parsed.reasoning ?? "",
      };
    } catch {
      return { score: 0, reasoning: "Failed to parse judge response" };
    }
  }
}

function stripMarkdownFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  return match ? match[1].trim() : trimmed;
}
