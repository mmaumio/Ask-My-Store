import type { RetrievedChunk } from "./retrieval";

const PREFIX = "CARDS:";

/**
 * The model starts its reply with a line such as "CARDS: P1, P3" naming the
 * products to show. This splits that line from the answer as it streams, so
 * shoppers never see it and the cards can still be painted before the text.
 */
export function createReplyParser() {
  let buffer = "";
  let headerDone = false;
  let textStarted = false;

  /** Drop the blank line between the header and the answer. */
  function visible(text: string): string {
    if (textStarted) return text;
    const trimmed = text.trimStart();
    if (trimmed) textStarted = true;
    return trimmed;
  }

  function readHeader(line: string): number[] {
    const indexes = (line.match(/P\d+/gi) ?? []).map((label) => Number(label.slice(1)) - 1);
    return Array.from(new Set(indexes));
  }

  return {
    /** `cards` is set once, when the line has been read. null means the model left it out. */
    push(chunk: string): { cards?: number[] | null; text: string } {
      if (headerDone) return { text: visible(chunk) };
      buffer += chunk;

      const start = buffer.trimStart();
      const head = start.slice(0, PREFIX.length).toUpperCase();
      if (!PREFIX.startsWith(head)) {
        headerDone = true;
        return { cards: null, text: visible(start) };
      }
      const newline = start.indexOf("\n");
      if (newline === -1) return { text: "" };

      headerDone = true;
      return { cards: readHeader(start.slice(0, newline)), text: visible(start.slice(newline + 1)) };
    },
    /** Call when the stream ends, in case it stopped before the line was complete. */
    end(): { cards?: number[] | null; text: string } {
      if (headerDone) return { text: "" };
      headerDone = true;
      const rest = buffer.trim();
      return rest.toUpperCase().startsWith(PREFIX)
        ? { cards: readHeader(rest), text: "" }
        : { cards: null, text: rest };
    },
  };
}

/** Fallback for a reply without the CARDS line: products the answer names in full. */
export function productsNamedIn(answer: string, products: RetrievedChunk[]): RetrievedChunk[] {
  const lower = answer.toLowerCase();
  return products.filter((p) => lower.includes(p.title.toLowerCase()));
}
