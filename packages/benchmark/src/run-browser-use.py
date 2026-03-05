#!/usr/bin/env python3
"""
Run benchmark tasks using Browser Use (baseline competitor).
Requires: pip install browser-use
"""

import asyncio
import json
import os
import sys
import time
from pathlib import Path

# Browser Use imports
try:
    from browser_use import Agent as BrowserUseAgent
except ImportError:
    print("Install dependencies: pip install browser-use")
    raise

TASKS = [
    {
        "id": "wiki-population",
        "prompt": "Find the population of Tokyo on Wikipedia. Return just the population number.",
    },
    {
        "id": "hn-top-post",
        "prompt": "Go to news.ycombinator.com and tell me the title of the #1 post on the front page.",
    },
    {
        "id": "github-most-starred",
        "prompt": "Find the most starred Python repository on GitHub. Return the repo name and star count.",
    },
    {
        "id": "wiki-ml-paragraph",
        "prompt": "Search Wikipedia for 'machine learning' and extract the first paragraph of the article.",
    },
    {
        "id": "hn-high-score",
        "prompt": "Go to news.ycombinator.com and find all posts on the front page with more than 100 points. List their titles and point counts.",
    },
]

# Fair mode uses the same questions but tracks tokens
FAIR_TASKS = [
    {
        "id": "wiki-population",
        "prompt": "What is the population of Tokyo? Find this on Wikipedia and give a direct answer.",
    },
    {
        "id": "hn-top-post",
        "prompt": "What is the #1 post on Hacker News right now? Go to news.ycombinator.com and tell me.",
    },
    {
        "id": "github-most-starred",
        "prompt": "What is the most starred Python repository on GitHub? Give me the name and star count.",
    },
    {
        "id": "wiki-ml-paragraph",
        "prompt": "Search Wikipedia for 'machine learning' and give me the first paragraph of the article.",
    },
    {
        "id": "hn-high-score",
        "prompt": "What posts on the Hacker News front page have more than 100 points? List their titles and scores. Go to news.ycombinator.com.",
    },
]


def create_llm():
    """Create the LLM based on available API keys."""
    bu_api_key = os.environ.get("BROWSER_USE_API_KEY")
    anthropic_api_key = os.environ.get("ANTHROPIC_API_KEY")

    if bu_api_key:
        from browser_use.llm import ChatBrowserUse
        print("Using ChatBrowserUse (Browser Use Cloud) with bu-latest")
        return ChatBrowserUse(
            model="bu-latest",
            api_key=bu_api_key,
        )
    elif anthropic_api_key:
        from browser_use.llm import ChatAnthropic
        print("Using ChatAnthropic (direct Anthropic API)")
        return ChatAnthropic(
            model="claude-sonnet-4-20250514",
            api_key=anthropic_api_key,
        )
    else:
        print("Set BROWSER_USE_API_KEY or ANTHROPIC_API_KEY environment variable")
        return None


def estimate_tokens(text: str) -> int:
    """Rough token estimate: ~4 chars per token for English text."""
    return len(text) // 4 if text else 0


async def run_task(task: dict, llm, track_tokens: bool = False, max_steps: int = 30) -> dict:
    start = time.time()
    errors = []
    answer = None
    steps_count = 0
    success = False
    input_tokens = 0
    output_tokens = 0

    try:
        # Use cloud browser when BROWSER_USE_API_KEY is set
        use_cloud = bool(os.environ.get("BROWSER_USE_API_KEY"))
        from browser_use.browser.profile import BrowserProfile
        browser_profile = BrowserProfile(use_cloud=use_cloud) if use_cloud else None

        agent = BrowserUseAgent(
            task=task["prompt"],
            llm=llm,
            max_steps=max_steps,
            browser_profile=browser_profile,
        )
        result = await asyncio.wait_for(agent.run(), timeout=300)  # 5 min per task

        # Extract final answer text from AgentHistoryList
        answer = None
        if result:
            # Try .final_result() method first
            if hasattr(result, "final_result"):
                try:
                    answer = result.final_result()
                except Exception:
                    pass
            # Try iterating history for done action with text
            if not answer and hasattr(result, "all_results"):
                for action_result in reversed(result.all_results):
                    if hasattr(action_result, "extracted_content") and action_result.extracted_content:
                        answer = action_result.extracted_content
                        break
            # Last resort: stringify
            if not answer:
                answer = str(result)

        success = answer is not None and len(answer) > 0
        # Browser Use tracks history
        steps_count = len(agent.history) if hasattr(agent, "history") else 0

        if track_tokens:
            # Try to get token usage from the agent's history
            if hasattr(agent, "history"):
                for entry in agent.history:
                    if hasattr(entry, "metadata") and entry.metadata:
                        meta = entry.metadata
                        input_tokens += getattr(meta, "input_tokens", 0)
                        output_tokens += getattr(meta, "output_tokens", 0)

            # Fallback: estimate from history content if no token data
            if input_tokens == 0:
                # Estimate: each step sends page content (~2000 tokens) + receives action (~200 tokens)
                input_tokens = steps_count * 2000
                output_tokens = steps_count * 200
                if answer:
                    output_tokens += estimate_tokens(answer)
    except Exception as e:
        errors.append(str(e))

    wall_time_ms = int((time.time() - start) * 1000)

    result_dict = {
        "taskId": task["id"],
        "variant": "browser-use",
        "success": success,
        "answer": answer[:500] if answer else "",
        "stepsCount": steps_count,
        "wallTimeMs": wall_time_ms,
        "errors": errors,
        "browser": "chromium",
        "usedMaps": False,
    }

    if track_tokens:
        result_dict["inputTokens"] = input_tokens
        result_dict["outputTokens"] = output_tokens

    return result_dict


async def run_standard():
    """Original benchmark mode."""
    llm = create_llm()
    if not llm:
        return

    print("=== Running Browser Use baseline benchmark ===")
    results = []

    for task in TASKS:
        print(f"\nTask: {task['id']} - {task['prompt'][:60]}...")
        result = await run_task(task, llm)
        results.append(result)
        status = "PASS" if result["success"] else "FAIL"
        print(f"  {status} ({result['wallTimeMs']}ms, {result['stepsCount']} steps)")

    out_path = Path(__file__).parent.parent / "results-browser-use.json"
    with open(out_path, "w") as f:
        json.dump(results, f, indent=2)
    print(f"\nResults written to {out_path}")

    passed = sum(1 for r in results if r["success"])
    print(f"\n{passed}/{len(results)} tasks passed")


async def run_fair():
    """Fair benchmark mode with token tracking."""
    llm = create_llm()
    if not llm:
        return

    print("=== Running Browser Use (fair benchmark) ===")
    results = []
    out_path = Path(__file__).parent.parent / "results-fair-browser-use.json"

    for task in FAIR_TASKS:
        print(f"\nTask: {task['id']} - {task['prompt'][:60]}...")
        result = await run_task(task, llm, track_tokens=True, max_steps=15)
        results.append(result)
        status = "PASS" if result["success"] else "FAIL"
        tokens = result.get("inputTokens", 0) + result.get("outputTokens", 0)
        print(f"  {status} ({result['wallTimeMs']}ms, {result['stepsCount']} steps, ~{tokens} tokens)")

        # Write after each task so partial results survive timeouts
        with open(out_path, "w") as f:
            json.dump(results, f, indent=2)

    print(f"\nResults written to {out_path}")

    passed = sum(1 for r in results if r["success"])
    print(f"\n{passed}/{len(results)} tasks passed")


if __name__ == "__main__":
    if "--fair" in sys.argv:
        asyncio.run(run_fair())
    else:
        asyncio.run(run_standard())
